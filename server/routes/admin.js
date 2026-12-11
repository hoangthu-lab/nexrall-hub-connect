import { json, err, nowSec, paging, hasRole, ROLE, str, isAdmin , publicUser } from '../lib/util.js';
import { hashPassword } from '../lib/auth.js';

const ROLES = ['super_admin', 'comms_admin', 'hr_admin', 'employee'];
const USER_FIELDS = `u.id, u.email, u.full_name, u.title, u.department_id, u.role, u.phone, u.bio,
  u.avatar_key, u.birthday, u.joined_at, u.status, u.created_at, d.name AS department`;

export async function handle(ctx) {
  const { request, env, url, method, user } = ctx;
  const p = url.pathname;
  if (!p.startsWith('/api/admin')) return null;
  if (!user) return err('Cần đăng nhập', 401);
  if (!isAdmin(user)) return err('Bạn không có quyền truy cập khu vực quản trị.', 403);
  const superAdmin = hasRole(user, ROLE.SUPER);
  const canHR = hasRole(user, ROLE.SUPER, ROLE.HR);

  if (p === '/api/admin/stats' && method === 'GET') {
    const [members, posts, anns, events, voice] = await Promise.all([
      env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE status='active'").first(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM posts').first(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM announcements').first(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM events').first(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM voice_notes').first(),
    ]);
    const ack = await env.DB.prepare(
      `SELECT COUNT(*) AS total, SUM(CASE WHEN ack_at IS NOT NULL THEN 1 ELSE 0 END) AS ack
       FROM announcement_recipients`
    ).first();
    const total = Number(ack?.total || 0);
    return json({
      members: Number(members?.n || 0),
      posts: Number(posts?.n || 0),
      announcements: Number(anns?.n || 0),
      events: Number(events?.n || 0),
      voice_notes: Number(voice?.n || 0),
      ack_rate: total ? Math.round((Number(ack?.ack || 0) / total) * 1000) / 10 : 0,
    });
  }

  if (p === '/api/admin/users' && method === 'GET') {
    const { page, size, offset } = paging(url, 20, 60);
    const q = (url.searchParams.get('q') || '').trim();
    const dept = url.searchParams.get('department') || '';
    const role = url.searchParams.get('role') || '';
    const where = ['1=1'];
    const binds = [];
    if (q) {
      where.push('(u.full_name LIKE ? OR u.email LIKE ? OR u.title LIKE ?)');
      binds.push('%' + q + '%', '%' + q + '%', '%' + q + '%');
    }
    if (dept) {
      where.push('u.department_id = ?');
      binds.push(dept);
    }
    if (role) {
      where.push('u.role = ?');
      binds.push(role);
    }
    const { results } = await env.DB.prepare(
      `SELECT ${USER_FIELDS} FROM users u LEFT JOIN departments d ON d.id = u.department_id
       WHERE ${where.join(' AND ')} ORDER BY u.full_name ASC LIMIT ? OFFSET ?`
    )
      .bind(...binds, size + 1, offset)
      .all();
    const rows = results || [];
    return json({ users: rows.slice(0, size).map(publicUser), page, hasMore: rows.length > size });
  }

  if (p === '/api/admin/users' && method === 'POST') {
    if (!canHR) return err('Bạn không có quyền tạo tài khoản nhân viên.', 403);
    const body = await request.json().catch(() => ({}));
    const email = str(body.email, 160).trim().toLowerCase();
    const fullName = str(body.full_name, 120).trim();
    const password = String(body.password || '');
    if (!email || !email.includes('@')) return err('Email không hợp lệ.');
    if (!fullName) return err('Họ tên là bắt buộc.');
    if (password.length < 8) return err('Mật khẩu tối thiểu 8 ký tự.');
    if (!canHR) return err('Không có quyền.', 403);
    const role = ROLES.includes(body.role) ? body.role : 'employee';
    if (role !== 'employee' && !superAdmin) return err('Chỉ Super Admin được cấp vai trò quản trị.', 403);
    const dup = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
    if (dup) return err('Email này đã được sử dụng.', 409);
    const { hashB64, saltB64 } = await hashPassword(password);
    const id = crypto.randomUUID();
    const now = nowSec();
    await env.DB.prepare(
      `INSERT INTO users (id,email,password_hash,salt,full_name,title,department_id,role,phone,bio,avatar_key,birthday,joined_at,status,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    )
      .bind(
        id, email, hashB64, saltB64, fullName, str(body.title, 160), body.department_id ? str(body.department_id, 60) : null,
        role, str(body.phone, 40), str(body.bio, 600), null,
        /^\d{2}-\d{2}$/.test(String(body.birthday || '')) ? body.birthday : null, now, 'active', now
      )
      .run();
    return json({ id });
  }

  const userMatch = p.match(/^\/api\/admin\/users\/([^/]+)$/);
  if (userMatch && method === 'PATCH') {
    const id = userMatch[1];
    const target = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
    if (!target) return err('Không tìm thấy nhân viên.', 404);
    const body = await request.json().catch(() => ({}));
    if (body.role !== undefined && !superAdmin) return err('Chỉ Super Admin được thay đổi vai trò.', 403);
    if (target.role === ROLE.SUPER && !superAdmin) return err('Không thể sửa tài khoản Super Admin.', 403);
    const fields = {};
    if (body.full_name !== undefined) fields.full_name = str(body.full_name, 120).trim() || target.full_name;
    if (body.title !== undefined) fields.title = str(body.title, 160);
    if (body.department_id !== undefined) fields.department_id = body.department_id ? str(body.department_id, 60) : null;
    if (body.phone !== undefined) fields.phone = str(body.phone, 40);
    if (body.bio !== undefined) fields.bio = str(body.bio, 600);
    if (body.birthday !== undefined) fields.birthday = /^\d{2}-\d{2}$/.test(String(body.birthday)) ? body.birthday : null;
    if (body.status !== undefined && ['active', 'inactive'].includes(body.status)) fields.status = body.status;
    if (body.role !== undefined && ROLES.includes(body.role)) fields.role = body.role;
    const keys = Object.keys(fields);
    if (!keys.length) return err('Không có thông tin nào cần cập nhật.');
    await env.DB.prepare('UPDATE users SET ' + keys.map((k) => k + ' = ?').join(', ') + ' WHERE id = ?')
      .bind(...keys.map((k) => fields[k]), id)
      .run();
    if (fields.status === 'inactive') {
      await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id).run();
    }
    return json({ ok: true });
  }

  if (p === '/api/admin/departments' && method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT d.*, (SELECT COUNT(*) FROM users u WHERE u.department_id = d.id AND u.status='active') AS member_count
       FROM departments d ORDER BY d.sort_order ASC, d.name ASC`
    ).all();
    return json({ departments: results || [] });
  }

  if (p === '/api/admin/departments' && method === 'POST') {
    if (!canHR) return err('Bạn không có quyền tạo phòng ban.', 403);
    const body = await request.json().catch(() => ({}));
    const name = str(body.name, 160).trim();
    if (!name) return err('Tên phòng ban là bắt buộc.');
    const id = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO departments (id,name,description,head_name,sort_order) VALUES (?,?,?,?,?)')
      .bind(id, name, str(body.description, 500), str(body.head_name, 160), Number(body.sort_order) || 99)
      .run();
    return json({ id });
  }

  const deptMatch = p.match(/^\/api\/admin\/departments\/([^/]+)$/);
  if (deptMatch) {
    const id = deptMatch[1];
    if (method === 'PATCH') {
      if (!canHR) return err('Bạn không có quyền sửa phòng ban.', 403);
      const body = await request.json().catch(() => ({}));
      const name = str(body.name, 160).trim();
      if (!name) return err('Tên phòng ban là bắt buộc.');
      await env.DB.prepare('UPDATE departments SET name = ?, description = ?, head_name = ?, sort_order = ? WHERE id = ?')
        .bind(name, str(body.description, 500), str(body.head_name, 160), Number(body.sort_order) || 0, id)
        .run();
      return json({ ok: true });
    }
    if (method === 'DELETE') {
      if (!superAdmin) return err('Chỉ Super Admin được xóa phòng ban.', 403);
      const used = await env.DB.prepare('SELECT COUNT(*) AS n FROM users WHERE department_id = ?').bind(id).first();
      if (Number(used?.n || 0) > 0) return err('Phòng ban vẫn còn nhân sự, không thể xóa.', 400);
      await env.DB.prepare('DELETE FROM departments WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }
  }

  return null;
}
