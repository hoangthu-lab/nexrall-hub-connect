import { json, err, nowSec, isAdmin, hasRole, ROLE, str, notify } from '../lib/util.js';

function decorate(ev, regCount, myReg, now) {
  const past = Number(ev.starts_at) < now;
  const deadline = ev.registration_deadline ? Number(ev.registration_deadline) : Number(ev.starts_at);
  const full = ev.capacity && regCount >= ev.capacity;
  const expired = now > deadline;
  return {
    ...ev,
    past,
    reg_count: regCount,
    is_full: !!full,
    registration_open: !past && !expired && !full,
    deadline_passed: expired,
    my_registered: !!myReg,
    my_registered_at: myReg || null,
  };
}

export async function handle(ctx) {
  const { request, env, url, method, user } = ctx;
  const p = url.pathname;
  if (!p.startsWith('/api/events')) return null;
  if (!user) return err('Cần đăng nhập', 401);
  const me = user.id;
  const admin = isAdmin(user);
  const canManage = hasRole(user, ROLE.SUPER, ROLE.HR);
  const now = nowSec();

  if (p === '/api/events' && method === 'GET') {
    const [evs, regs, mine] = await Promise.all([
      env.DB.prepare('SELECT * FROM events ORDER BY starts_at ASC LIMIT 200').all(),
      env.DB.prepare('SELECT event_id, COUNT(*) AS n FROM event_registrations GROUP BY event_id').all(),
      env.DB.prepare('SELECT event_id, created_at FROM event_registrations WHERE user_id = ?').bind(me).all(),
    ]);
    const counts = {};
    for (const r of regs.results || []) counts[r.event_id] = Number(r.n);
    const myMap = {};
    for (const r of mine.results || []) myMap[r.event_id] = r.created_at;
    const decorated = (evs.results || []).map((e) => decorate(e, counts[e.id] || 0, myMap[e.id], now));
    return json({
      upcoming: decorated.filter((e) => !e.past).sort((a, b) => a.starts_at - b.starts_at),
      past: decorated.filter((e) => e.past).sort((a, b) => b.starts_at - a.starts_at),
      canManage,
    });
  }

  if (p === '/api/events' && method === 'POST') {
    if (!canManage) return err('Chỉ quản trị viên nhân sự được tạo sự kiện.', 403);
    const body = await request.json().catch(() => ({}));
    const title = str(body.title, 240).trim();
    const startsAt = Number(body.starts_at);
    if (!title) return err('Tên sự kiện là bắt buộc.');
    if (!startsAt || Number.isNaN(startsAt)) return err('Thời gian tổ chức không hợp lệ.');
    const deadline = body.registration_deadline ? Number(body.registration_deadline) : null;
    const capacity = body.capacity ? Math.max(0, parseInt(body.capacity, 10) || 0) : null;
    const id = crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO events (id,title,description,image_key,starts_at,ends_at,location,organizer,registration_deadline,capacity,created_by,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
    )
      .bind(
        id, title, str(body.description, 20000), body.image_key ? str(body.image_key, 300) : null,
        startsAt, body.ends_at ? Number(body.ends_at) : null, str(body.location, 240), str(body.organizer, 240),
        deadline, capacity, me, now
      )
      .run();
    return json({ id });
  }

  const m = p.match(/^\/api\/events\/([^/]+)(?:\/(register|registrations))?$/);
  if (!m) return null;
  const id = m[1];
  const action = m[2];
  const ev = await env.DB.prepare('SELECT * FROM events WHERE id = ?').bind(id).first();
  if (!ev) return err('Không tìm thấy sự kiện.', 404);

  if (!action && method === 'GET') {
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM event_registrations WHERE event_id = ?').bind(id).first();
    const myReg = await env.DB.prepare('SELECT created_at FROM event_registrations WHERE event_id = ? AND user_id = ?')
      .bind(id, me)
      .first();
    let registrations = null;
    if (admin) {
      const { results } = await env.DB.prepare(
        `SELECT u.full_name, u.email, u.title, d.name AS department, er.created_at
         FROM event_registrations er JOIN users u ON u.id = er.user_id
         LEFT JOIN departments d ON d.id = u.department_id
         WHERE er.event_id = ? ORDER BY er.created_at ASC`
      )
        .bind(id)
        .all();
      registrations = results || [];
    }
    return json({
      event: decorate(ev, Number(count?.n || 0), myReg?.created_at, now),
      registrations,
      canManage,
    });
  }

  if (!action && method === 'PATCH') {
    if (!canManage) return err('Bạn không có quyền sửa sự kiện.', 403);
    const body = await request.json().catch(() => ({}));
    const title = str(body.title, 240).trim();
    if (!title) return err('Tên sự kiện là bắt buộc.');
    await env.DB.prepare(
      `UPDATE events SET title = ?, description = ?, image_key = ?, starts_at = ?, ends_at = ?, location = ?,
        organizer = ?, registration_deadline = ?, capacity = ? WHERE id = ?`
    )
      .bind(
        title, str(body.description, 20000), body.image_key ? str(body.image_key, 300) : null,
        Number(body.starts_at) || ev.starts_at, body.ends_at ? Number(body.ends_at) : null,
        str(body.location, 240), str(body.organizer, 240),
        body.registration_deadline ? Number(body.registration_deadline) : null,
        body.capacity ? Math.max(0, parseInt(body.capacity, 10) || 0) : null, id
      )
      .run();
    return json({ ok: true });
  }

  if (!action && method === 'DELETE') {
    if (!canManage) return err('Bạn không có quyền xóa sự kiện.', 403);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM event_registrations WHERE event_id = ?').bind(id),
      env.DB.prepare('DELETE FROM events WHERE id = ?').bind(id),
    ]);
    return json({ ok: true });
  }

  if (action === 'register' && method === 'POST') {
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM event_registrations WHERE event_id = ?').bind(id).first();
    const regCount = Number(count?.n || 0);
    const existing = await env.DB.prepare('SELECT id FROM event_registrations WHERE event_id = ? AND user_id = ?')
      .bind(id, me)
      .first();
    if (existing) return err('Bạn đã đăng ký sự kiện này rồi.', 409);
    if (Number(ev.starts_at) < now) return err('Sự kiện đã kết thúc, không thể đăng ký.', 400);
    const deadline = ev.registration_deadline ? Number(ev.registration_deadline) : Number(ev.starts_at);
    if (now > deadline) return err('Đã hết hạn đăng ký sự kiện này.', 400);
    if (ev.capacity && regCount >= ev.capacity) return err('Sự kiện đã đủ số lượng người tham gia.', 400);
    try {
      await env.DB.prepare('INSERT INTO event_registrations (id,event_id,user_id,created_at) VALUES (?,?,?,?)')
        .bind(crypto.randomUUID(), id, me, now)
        .run();
    } catch (e) {
      if (/UNIQUE/i.test(String(e?.message))) return err('Bạn đã đăng ký sự kiện này rồi.', 409);
      throw e;
    }
    await notify(env, me, {
      type: 'event',
      title: `Đăng ký thành công: ${ev.title}`,
      body: 'Hệ thống đã ghi nhận đăng ký của bạn. Hẹn gặp bạn tại sự kiện!',
      link: '#/activities',
    });
    if (ev.created_by && ev.created_by !== me) {
      await notify(env, ev.created_by, {
        actor_id: me,
        type: 'event',
        title: `${user.full_name} đã đăng ký sự kiện ${ev.title}`,
        link: '#/activities',
      });
    }
    return json({ ok: true, reg_count: regCount + 1 });
  }

  if (action === 'registrations' && method === 'GET') {
    if (!admin) return err('Bạn không có quyền xem danh sách đăng ký.', 403);
    const { results } = await env.DB.prepare(
      `SELECT u.full_name, u.email, u.title, d.name AS department, er.created_at
       FROM event_registrations er JOIN users u ON u.id = er.user_id
       LEFT JOIN departments d ON d.id = u.department_id
       WHERE er.event_id = ? ORDER BY er.created_at ASC`
    )
      .bind(id)
      .all();
    return json({ registrations: results || [] });
  }

  return null;
}
