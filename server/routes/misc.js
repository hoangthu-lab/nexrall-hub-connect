import { json, err, nowSec, paging, str, hasRole, ROLE, publicUser, isAdmin } from '../lib/util.js';

const ABOUT_KEYS = ['overview', 'story', 'vision', 'mission', 'values', 'structure', 'areas', 'leadership', 'contact'];

export async function handle(ctx) {
  const { request, env, url, method } = ctx;
  const p = url.pathname;

  if (p === '/api/upload' && method === 'POST') {
    if (!ctx.user) return err('Cần đăng nhập', 401);
    const form = await request.formData().catch(() => null);
    if (!form) return err('Dữ liệu tải lên không hợp lệ.');
    const files = form.getAll('files').filter((f) => f && typeof f === 'object' && 'arrayBuffer' in f);
    if (!files.length) return err('Không có tệp nào được chọn.');
    if (files.length > 6) return err('Chỉ được tải lên tối đa 6 tệp mỗi lần.');
    const out = [];
    for (const file of files) {
      if (file.size > 25 * 1024 * 1024) return err('Tệp "' + file.name + '" vượt quá 25MB.');
      const safe = String(file.name || 'file').replace(/[^\w.\-]+/g, '_').slice(-60);
      const key = 'up/' + crypto.randomUUID() + '-' + safe;
      await env.SHARED_STORAGE.put(key, await file.arrayBuffer(), {
        httpMetadata: { contentType: file.type || 'application/octet-stream' },
      });
      out.push({ key, name: file.name, size: file.size, type: file.type, url: '/api/file?key=' + encodeURIComponent(key) });
    }
    return json({ files: out });
  }

  if (p === '/api/file' && method === 'GET') {
    if (!ctx.user) return err('Cần đăng nhập', 401);
    const key = url.searchParams.get('key') || '';
    if (!key.startsWith('up/') && !key.startsWith('doc/')) return err('Đường dẫn tệp không hợp lệ.', 400);
    const obj = await env.SHARED_STORAGE.get(key);
    if (!obj) return new Response('Không tìm thấy tệp.', { status: 404 });
    const headers = {
      'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
      'Cache-Control': 'private, max-age=86400',
    };
    if (url.searchParams.get('download')) {
      headers['Content-Disposition'] = `attachment; filename="${encodeURIComponent(url.searchParams.get('name') || 'tep-dinh-kem')}"`;
    }
    return new Response(obj.body, { headers });
  }

  if (p === '/api/about' && method === 'GET') {
    if (!ctx.user) return err('Cần đăng nhập', 401);
    const { results } = await env.DB.prepare('SELECT skey AS key, title, body, image_key, sort_order, updated_at FROM about_sections ORDER BY sort_order ASC').all();
    const sections = results || [];
    const [{ results: depts }, leads] = await Promise.all([
      env.DB.prepare(
        `SELECT d.id, d.name, d.description, d.head_name,
          (SELECT COUNT(*) FROM users u WHERE u.department_id = d.id AND u.status='active') AS member_count
         FROM departments d ORDER BY d.sort_order ASC`
      ).all(),
      env.DB.prepare(
        `SELECT full_name, title, avatar_key FROM users WHERE role IN ('super_admin','comms_admin','hr_admin') AND status='active' ORDER BY full_name`
      ).all(),
    ]);
    return json({
      sections,
      departments: depts || [],
      leadership: leads.results || [],
      canEdit: hasRole(ctx.user, ROLE.SUPER, ROLE.COMMS),
    });
  }

  const aboutMatch = p.match(/^\/api\/about\/([^/]+)$/);
  if (aboutMatch && method === 'PUT') {
    if (!ctx.user) return err('Cần đăng nhập', 401);
    if (!hasRole(ctx.user, ROLE.SUPER, ROLE.COMMS)) return err('Bạn không có quyền cập nhật nội dung giới thiệu.', 403);
    const key = aboutMatch[1];
    if (!ABOUT_KEYS.includes(key)) return err('Mục nội dung không hợp lệ.');
    const body = await request.json().catch(() => ({}));
    await env.DB.prepare(
      `INSERT INTO about_sections (skey, title, body, image_key, sort_order, updated_at) VALUES (?,?,?,?,?,?)
       ON CONFLICT (skey) DO UPDATE SET body = excluded.body, image_key = excluded.image_key, updated_at = excluded.updated_at`
    )
      .bind(key, str(body.title, 200) || key, str(body.body, 40000), body.image_key ? str(body.image_key, 300) : null, 0, nowSec())
      .run();
    return json({ ok: true });
  }

  if (!ctx.user) return null;
  const me = ctx.user.id;

  if (p === '/api/notifications' && method === 'GET') {
    const { page, size, offset } = paging(url, 20, 50);
    const [list, unread] = await Promise.all([
      env.DB.prepare(
        `SELECT * FROM notifications WHERE user_id = ? ORDER BY is_read ASC, created_at DESC LIMIT ? OFFSET ?`
      )
        .bind(me, size, offset)
        .all(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0').bind(me).first(),
    ]);
    return json({ notifications: list.results || [], unread: Number(unread?.n || 0), page, hasMore: (list.results || []).length === size });
  }

  if (p === '/api/notifications/read' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    if (body.all) {
      await env.DB.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0').bind(me).run();
    } else if (body.id) {
      await env.DB.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?')
        .bind(str(body.id, 60), me)
        .run();
    } else {
      return err('Thiếu thông tin cần cập nhật.');
    }
    return json({ ok: true });
  }

  if (p === '/api/home' && method === 'GET') {
    const now = nowSec();
    const month = String(new Date().getMonth() + 1).padStart(2, '0');
    const [posts, anns, events, members, birthdays, counts, unreadNotif] = await Promise.all([
      env.DB.prepare(
        `SELECT p.id, p.content, p.category, p.image_keys, p.created_at, p.is_pinned,
          u.full_name, u.title, u.avatar_key, d.name AS department,
          (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comment_count,
          (SELECT COUNT(*) FROM reactions r WHERE r.post_id = p.id) AS reaction_count
         FROM posts p JOIN users u ON u.id = p.author_id
         LEFT JOIN departments d ON d.id = u.department_id
         ORDER BY p.is_pinned DESC, p.created_at DESC LIMIT 4`
      ).all(),
      env.DB.prepare(
        `SELECT a.id, a.title, a.body, a.priority, a.published_at, a.is_pinned, r.read_at, r.ack_at
         FROM announcements a JOIN announcement_recipients r ON r.announcement_id = a.id
         WHERE r.user_id = ?
         ORDER BY (r.ack_at IS NOT NULL),
           CASE a.priority WHEN 'urgent' THEN 0 WHEN 'important' THEN 1 ELSE 2 END,
           a.published_at DESC
         LIMIT 5`
      )
        .bind(me)
        .all(),
      env.DB.prepare(
        `SELECT e.*, (SELECT COUNT(*) FROM event_registrations er WHERE er.event_id = e.id) AS reg_count
         FROM events e WHERE e.starts_at >= ? ORDER BY e.starts_at ASC LIMIT 4`
      )
        .bind(now)
        .all(),
      env.DB.prepare(
        `SELECT u.id, u.full_name, u.title, u.avatar_key, u.joined_at, d.name AS department
         FROM users u LEFT JOIN departments d ON d.id = u.department_id
         WHERE u.status='active' ORDER BY u.joined_at DESC LIMIT 4`
      ).all(),
      env.DB.prepare(
        `SELECT u.id, u.full_name, u.title, u.avatar_key, u.birthday, d.name AS department
         FROM users u LEFT JOIN departments d ON d.id = u.department_id
         WHERE u.status='active' AND u.birthday LIKE ? ORDER BY u.birthday ASC`
      )
        .bind(month + '-%')
        .all(),
      env.DB.prepare(
        `SELECT (SELECT COUNT(*) FROM users WHERE status='active') AS members,
          (SELECT COUNT(*) FROM posts) AS posts,
          (SELECT COUNT(*) FROM events) AS events,
          (SELECT COUNT(*) FROM announcements) AS announcements`
      ).first(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0').bind(me).first(),
    ]);
    return json({
      user: publicUser(ctx.user),
      posts: (posts.results || []).map((x) => ({
        ...x,
        image_keys: x.image_keys ? JSON.parse(x.image_keys) : [],
      })),
      announcements: anns.results || [],
      events: events.results || [],
      newMembers: members.results || [],
      birthdays: birthdays.results || [],
      counts: {
        members: Number(counts?.members || 0),
        posts: Number(counts?.posts || 0),
        events: Number(counts?.events || 0),
        announcements: Number(counts?.announcements || 0),
      },
      unreadNotifications: Number(unreadNotif?.n || 0),
      isAdmin: isAdmin(ctx.user),
    });
  }

  return null;
}
