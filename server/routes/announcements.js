import {
  json, err, nowSec, paging, isAdmin, hasRole, ROLE, str, notifyStmt, csvResponse, inClause,
} from '../lib/util.js';

const PRIORITIES = ['urgent', 'important', 'normal'];

async function recipientRows(env, audienceType, deptIds) {
  if (audienceType === 'departments' && deptIds.length) {
    const { results } = await env.DB.prepare(
      `SELECT id, department_id FROM users WHERE status = 'active' AND department_id IN (${inClause(deptIds.length)})`
    )
      .bind(...deptIds)
      .all();
    return results || [];
  }
  const { results } = await env.DB.prepare("SELECT id, department_id FROM users WHERE status = 'active'").all();
  return results || [];
}

async function snapshotRecipients(env, announcementId, users) {
  const stmts = users.map((u) =>
    env.DB.prepare(
      'INSERT INTO announcement_recipients (id, announcement_id, user_id, department_id) VALUES (?,?,?,?) ON CONFLICT (announcement_id, user_id) DO NOTHING'
    ).bind(crypto.randomUUID(), announcementId, u.id, u.department_id || null)
  );
  for (let i = 0; i < stmts.length; i += 100) {
    await env.DB.batch(stmts.slice(i, i + 100));
  }
}

async function statsFor(env, id) {
  const totals = await env.DB.prepare(
    `SELECT COUNT(*) AS total,
      SUM(CASE WHEN read_at IS NOT NULL THEN 1 ELSE 0 END) AS read_n,
      SUM(CASE WHEN ack_at IS NOT NULL THEN 1 ELSE 0 END) AS ack_n,
      AVG(CASE WHEN ack_at IS NOT NULL THEN ack_at - COALESCE(read_at, ack_at) END) AS avg_ack_seconds
     FROM announcement_recipients WHERE announcement_id = ?`
  )
    .bind(id)
    .first();
  const { results } = await env.DB.prepare(
    `SELECT r.department_id, d.name AS department, COUNT(*) AS total,
      SUM(CASE WHEN r.read_at IS NOT NULL THEN 1 ELSE 0 END) AS read_n,
      SUM(CASE WHEN r.ack_at IS NOT NULL THEN 1 ELSE 0 END) AS ack_n
     FROM announcement_recipients r LEFT JOIN departments d ON d.id = r.department_id
     WHERE r.announcement_id = ? GROUP BY r.department_id ORDER BY total DESC`
  )
    .bind(id)
    .all();
  const total = Number(totals?.total || 0);
  const readN = Number(totals?.read_n || 0);
  const ackN = Number(totals?.ack_n || 0);
  return {
    total,
    read_n: readN,
    unread_n: total - readN,
    ack_n: ackN,
    pending_ack_n: total - ackN,
    ack_rate: total ? Math.round((ackN / total) * 1000) / 10 : 0,
    avg_ack_seconds: totals?.avg_ack_seconds ? Math.round(Number(totals.avg_ack_seconds)) : null,
    by_department: results || [],
  };
}

export async function handle(ctx) {
  const { request, env, url, method, user } = ctx;
  const p = url.pathname;
  if (!p.startsWith('/api/announcements')) return null;
  if (!user) return err('Cần đăng nhập', 401);
  const me = user.id;
  const admin = isAdmin(user);
  const canPublish = hasRole(user, ROLE.SUPER, ROLE.COMMS);

  if (p === '/api/announcements' && method === 'GET') {
    const { page, size, offset } = paging(url, 10, 50);
    const priority = url.searchParams.get('priority') || '';
    const status = url.searchParams.get('status') || '';
    const q = (url.searchParams.get('q') || '').trim();
    const where = ['r.user_id = ?'];
    const binds = [me];
    if (priority && priority !== 'all') {
      where.push('a.priority = ?');
      binds.push(priority);
    }
    if (status === 'unread') where.push('r.read_at IS NULL');
    if (status === 'read') where.push('r.read_at IS NOT NULL AND r.ack_at IS NULL');
    if (status === 'ack') where.push('r.ack_at IS NOT NULL');
    if (q) {
      where.push('(a.title LIKE ? OR a.body LIKE ?)');
      binds.push('%' + q + '%', '%' + q + '%');
    }
    const { results } = await env.DB.prepare(
      `SELECT a.*, u.full_name AS author_name, r.read_at, r.ack_at,
        (SELECT COUNT(*) FROM announcement_recipients x WHERE x.announcement_id = a.id) AS total_recipients,
        (SELECT COUNT(*) FROM announcement_recipients x WHERE x.announcement_id = a.id AND x.ack_at IS NOT NULL) AS ack_count
       FROM announcements a
       JOIN announcement_recipients r ON r.announcement_id = a.id
       JOIN users u ON u.id = a.created_by
       WHERE ${where.join(' AND ')}
       ORDER BY a.is_pinned DESC, a.published_at DESC
       LIMIT ? OFFSET ?`
    )
      .bind(...binds, size + 1, offset)
      .all();
    const rows = results || [];
    return json({ announcements: rows.slice(0, size), page, hasMore: rows.length > size });
  }

  if (p === '/api/announcements' && method === 'POST') {
    if (!canPublish) return err('Chỉ quản trị truyền thông được phát hành thông báo.', 403);
    const body = await request.json().catch(() => ({}));
    const title = str(body.title, 240).trim();
    const content = str(body.body, 20000).trim();
    if (!title || !content) return err('Tiêu đề và nội dung thông báo là bắt buộc.');
    const priority = PRIORITIES.includes(body.priority) ? body.priority : 'normal';
    const audienceType = body.audience_type === 'departments' ? 'departments' : 'all';
    const deptIds = Array.isArray(body.departments) ? body.departments.map((d) => str(d, 60)).filter(Boolean) : [];
    if (audienceType === 'departments' && !deptIds.length) return err('Vui lòng chọn ít nhất một phòng ban nhận thông báo.');
    const id = crypto.randomUUID();
    const now = nowSec();
    await env.DB.prepare(
      `INSERT INTO announcements (id,title,body,priority,audience_type,audience_json,attachment_key,attachment_name,is_pinned,created_by,published_at,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
    )
      .bind(
        id, title, content, priority, audienceType,
        audienceType === 'departments' ? JSON.stringify(deptIds) : null,
        body.attachment_key ? str(body.attachment_key, 300) : null,
        body.attachment_name ? str(body.attachment_name, 200) : null,
        body.is_pinned ? 1 : 0, me, now, now
      )
      .run();
    const users = await recipientRows(env, audienceType, deptIds);
    await snapshotRecipients(env, id, users);
    await env.DB.batch(
      users.slice(0, 200).map((u) =>
        notifyStmt(env, u.id, {
          actor_id: me,
          type: 'announcement',
          title: priority === 'urgent' ? `Thông báo khẩn: ${title}` : `Thông báo mới: ${title}`,
          body: content.slice(0, 120),
          link: '#/announcements',
        })
      )
    );
    return json({ id, recipients: users.length });
  }

  const m = p.match(/^\/api\/announcements\/([^/]+)(?:\/(ack|remind|stats|recipients|export))?$/);
  if (!m) return null;
  const id = m[1];
  const action = m[2];
  const ann = await env.DB.prepare('SELECT * FROM announcements WHERE id = ?').bind(id).first();
  if (!ann) return err('Không tìm thấy thông báo.', 404);
  const mine = await env.DB.prepare(
    'SELECT * FROM announcement_recipients WHERE announcement_id = ? AND user_id = ?'
  )
    .bind(id, me)
    .first();

  if (!action && method === 'GET') {
    if (!mine && !admin) return err('Bạn không có quyền xem thông báo này.', 403);
    // Opening the announcement marks it READ (never auto-acknowledged).
    if (mine && !mine.read_at) {
      await env.DB.prepare('UPDATE announcement_recipients SET read_at = ? WHERE id = ? AND read_at IS NULL')
        .bind(nowSec(), mine.id)
        .run();
      mine.read_at = nowSec();
    }
    const author = await env.DB.prepare('SELECT full_name, title FROM users WHERE id = ?').bind(ann.created_by).first();
    const stats = admin ? await statsFor(env, id) : null;
    return json({
      announcement: { ...ann, author_name: author?.full_name || '', author_title: author?.title || '' },
      my: mine ? { read_at: mine.read_at, ack_at: mine.ack_at } : null,
      stats,
    });
  }

  if (!action && method === 'PATCH') {
    if (!canPublish) return err('Bạn không có quyền sửa thông báo.', 403);
    const body = await request.json().catch(() => ({}));
    const title = str(body.title, 240).trim();
    const content = str(body.body, 20000).trim();
    if (!title || !content) return err('Tiêu đề và nội dung là bắt buộc.');
    const priority = PRIORITIES.includes(body.priority) ? body.priority : 'normal';
    await env.DB.prepare('UPDATE announcements SET title = ?, body = ?, priority = ?, is_pinned = ? WHERE id = ?')
      .bind(title, content, priority, body.is_pinned ? 1 : 0, id)
      .run();
    return json({ ok: true });
  }

  if (!action && method === 'DELETE') {
    if (!canPublish) return err('Bạn không có quyền xóa thông báo.', 403);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM announcement_recipients WHERE announcement_id = ?').bind(id),
      env.DB.prepare('DELETE FROM announcements WHERE id = ?').bind(id),
    ]);
    return json({ ok: true });
  }

  if (action === 'ack' && method === 'POST') {
    if (!mine) return err('Bạn không nằm trong danh sách người nhận thông báo này.', 403);
    const now = nowSec();
    await env.DB.prepare(
      'UPDATE announcement_recipients SET ack_at = COALESCE(ack_at, ?), read_at = COALESCE(read_at, ?) WHERE id = ?'
    )
      .bind(now, now, mine.id)
      .run();
    const fresh = await env.DB.prepare('SELECT read_at, ack_at FROM announcement_recipients WHERE id = ?')
      .bind(mine.id)
      .first();
    return json({ my: fresh });
  }

  if (action === 'remind' && method === 'POST') {
    if (!canPublish) return err('Bạn không có quyền gửi nhắc nhở.', 403);
    const { results } = await env.DB.prepare(
      'SELECT user_id FROM announcement_recipients WHERE announcement_id = ? AND ack_at IS NULL'
    )
      .bind(id)
      .all();
    const targets = results || [];
    if (targets.length) {
      await env.DB.batch(
        targets.slice(0, 400).map((r) =>
          notifyStmt(env, r.user_id, {
            actor_id: me,
            type: 'reminder',
            title: `Nhắc nhở: ${ann.title}`,
            body: 'Bạn chưa xác nhận đã đọc thông báo này.',
            link: '#/announcements',
          })
        )
      );
      await env.DB.prepare('UPDATE announcement_recipients SET reminded_at = ? WHERE announcement_id = ? AND ack_at IS NULL')
        .bind(nowSec(), id)
        .run();
    }
    return json({ reminded: targets.length });
  }

  if (action === 'stats' && method === 'GET') {
    if (!canPublish) return err('Bạn không có quyền xem thống kê.', 403);
    return json({ stats: await statsFor(env, id) });
  }

  if (action === 'recipients' && method === 'GET') {
    if (!canPublish) return err('Bạn không có quyền xem danh sách người nhận.', 403);
    const status = url.searchParams.get('status') || 'all';
    const dept = url.searchParams.get('department') || '';
    const where = ['r.announcement_id = ?'];
    const binds = [id];
    if (status === 'unread') where.push('r.read_at IS NULL');
    if (status === 'read') where.push('r.read_at IS NOT NULL AND r.ack_at IS NULL');
    if (status === 'ack') where.push('r.ack_at IS NOT NULL');
    if (status === 'pending') where.push('r.ack_at IS NULL');
    if (dept) {
      where.push('r.department_id = ?');
      binds.push(dept);
    }
    const { results } = await env.DB.prepare(
      `SELECT r.user_id, r.read_at, r.ack_at, u.full_name, u.title, u.email, d.name AS department
       FROM announcement_recipients r JOIN users u ON u.id = r.user_id
       LEFT JOIN departments d ON d.id = r.department_id
       WHERE ${where.join(' AND ')}
       ORDER BY r.ack_at IS NULL DESC, u.full_name ASC LIMIT 500`
    )
      .bind(...binds)
      .all();
    return json({ recipients: results || [] });
  }

  if (action === 'export' && method === 'GET') {
    if (!canPublish) return err('Bạn không có quyền xuất dữ liệu.', 403);
    const { results } = await env.DB.prepare(
      `SELECT u.full_name, u.email, d.name AS department, r.read_at, r.ack_at
       FROM announcement_recipients r JOIN users u ON u.id = r.user_id
       LEFT JOIN departments d ON d.id = r.department_id
       WHERE r.announcement_id = ? ORDER BY u.full_name ASC`
    )
      .bind(id)
      .all();
    const fmt = (ts) => (ts ? new Date(ts * 1000).toLocaleString('vi-VN') : '');
    const rows = (results || []).map((r) => [
      r.full_name,
      r.email,
      r.department || '',
      r.read_at ? 'Đã xem' : 'Chưa xem',
      fmt(r.read_at),
      r.ack_at ? 'Đã xác nhận' : 'Chưa xác nhận',
      fmt(r.ack_at),
    ]);
    return csvResponse(
      'xac-nhan-thong-bao.csv',
      ['Họ tên', 'Email', 'Phòng ban', 'Trạng thái đọc', 'Thời điểm xem', 'Trạng thái xác nhận', 'Thời điểm xác nhận'],
      rows
    );
  }

  return null;
}
