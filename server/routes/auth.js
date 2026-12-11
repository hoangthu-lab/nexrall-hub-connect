import { json, err, publicUser, str, rateLimit } from '../lib/util.js';
import {
  hashPassword,
  verifyPassword,
  createSession,
  destroySession,
  sessionCookie,
  getSessionUser,
} from '../lib/auth.js';

export async function handle(ctx) {
  const { request, env, url, method } = ctx;
  const p = url.pathname;

  if (p === '/api/health') return json({ ok: true });

  if (p === '/api/auth/login' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!email || !password) return err('Vui lòng nhập email và mật khẩu.');
    const ip = request.headers.get('CF-Connecting-IP') || 'na';
    const allowed = await rateLimit(request, 'login:' + email + ':' + ip, 10, 60);
    if (!allowed) return err('Bạn đã thử quá nhiều lần. Vui lòng thử lại sau 1 phút.', 429);

    const user = await env.DB.prepare(
      `SELECT u.*, d.name AS department FROM users u
       LEFT JOIN departments d ON d.id = u.department_id WHERE u.email = ?`
    )
      .bind(email)
      .first();
    if (!user || user.status !== 'active') return err('Email hoặc mật khẩu không đúng.', 401);
    const okPass = await verifyPassword(password, user.salt, user.password_hash);
    if (!okPass) return err('Email hoặc mật khẩu không đúng.', 401);

    const token = await createSession(env, user.id);
    return json({ user: publicUser(user), token }, 200, { 'Set-Cookie': sessionCookie(token) });
  }

  if (p === '/api/auth/me' && method === 'GET') {
    const user = ctx.user || (await getSessionUser(request, env));
    return json({ user: user ? publicUser(user) : null });
  }

  if (p === '/api/auth/logout' && method === 'POST') {
    await destroySession(env, request);
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie('', 0) });
  }

  if (!ctx.user) return null; // caller answers 401

  if (p === '/api/profile' && method === 'PATCH') {
    const body = await request.json().catch(() => ({}));
    const fields = {};
    if (body.phone !== undefined) fields.phone = str(body.phone, 40);
    if (body.bio !== undefined) fields.bio = str(body.bio, 600);
    if (body.birthday !== undefined) fields.birthday = /^\d{2}-\d{2}$/.test(String(body.birthday)) ? String(body.birthday) : null;
    if (body.avatar_key !== undefined) fields.avatar_key = body.avatar_key ? str(body.avatar_key, 300) : null;
    if (body.full_name !== undefined && str(body.full_name, 120).trim()) fields.full_name = str(body.full_name, 120).trim();
    const keys = Object.keys(fields);
    if (!keys.length) return err('Không có thông tin nào cần cập nhật.');
    const sql = 'UPDATE users SET ' + keys.map((k) => k + ' = ?').join(', ') + ' WHERE id = ?';
    await env.DB.prepare(sql)
      .bind(...keys.map((k) => fields[k]), ctx.user.id)
      .run();
    const fresh = await env.DB.prepare(
      `SELECT u.*, d.name AS department FROM users u LEFT JOIN departments d ON d.id = u.department_id WHERE u.id = ?`
    )
      .bind(ctx.user.id)
      .first();
    return json({ user: publicUser(fresh) });
  }

  if (p === '/api/profile/password' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const current = String(body.current || '');
    const next = String(body.next || '');
    if (next.length < 8) return err('Mật khẩu mới cần tối thiểu 8 ký tự.');
    const row = await env.DB.prepare('SELECT salt, password_hash FROM users WHERE id = ?').bind(ctx.user.id).first();
    const okPass = await verifyPassword(current, row.salt, row.password_hash);
    if (!okPass) return err('Mật khẩu hiện tại không đúng.', 401);
    const { hashB64, saltB64 } = await hashPassword(next);
    await env.DB.prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?')
      .bind(hashB64, saltB64, ctx.user.id)
      .run();
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(ctx.user.id).run();
    const token = await createSession(env, ctx.user.id);
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(token) });
  }

  return null;
}
