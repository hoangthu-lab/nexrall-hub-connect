export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });

export const err = (message, status = 400) => json({ error: message }, status);

export const nowSec = () => Math.floor(Date.now() / 1000);

export const ROLE = { SUPER: 'super_admin', COMMS: 'comms_admin', HR: 'hr_admin', EMPLOYEE: 'employee' };

export const isAdmin = (u) => !!u && u.role !== ROLE.EMPLOYEE;
export const hasRole = (u, ...roles) => !!u && roles.includes(u.role);

export function paging(url, def = 20, max = 100) {
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const size = Math.min(max, Math.max(1, parseInt(url.searchParams.get('pageSize') || String(def), 10) || def));
  return { page, size, offset: (page - 1) * size };
}

export const inClause = (n) => Array(n).fill('?').join(',');

export const str = (v, max = 20000) => (v == null ? '' : String(v).slice(0, max));

export function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    full_name: u.full_name,
    email: u.email,
    title: u.title || '',
    role: u.role,
    department_id: u.department_id || null,
    department: u.department || '',
    avatar_key: u.avatar_key || null,
    phone: u.phone || '',
    bio: u.bio || '',
    birthday: u.birthday || '',
    joined_at: u.joined_at || null,
    status: u.status,
  };
}

const notifSql =
  'INSERT INTO notifications (id, user_id, actor_id, type, title, body, link, is_read, created_at) VALUES (?,?,?,?,?,?,?,0,?)';

export async function notify(env, userId, n) {
  if (!userId) return null;
  return env.DB.prepare(notifSql)
    .bind(crypto.randomUUID(), userId, n.actor_id || null, n.type || 'info', n.title, n.body || '', n.link || null, nowSec())
    .run();
}

export function notifyStmt(env, userId, n) {
  return env.DB.prepare(notifSql).bind(
    crypto.randomUUID(),
    userId,
    n.actor_id || null,
    n.type || 'info',
    n.title,
    n.body || '',
    n.link || null,
    nowSec()
  );
}

// Notify every user whose full name is @mentioned in the text.
export async function notifyMentions(env, text, actor, link) {
  if (!text || text.indexOf('@') === -1) return [];
  const { results } = await env.DB.prepare(
    "SELECT id, full_name FROM users WHERE status='active' AND id<>?"
  )
    .bind(actor.id)
    .all();
  const hits = (results || []).filter(
    (u) => u.full_name && text.toLowerCase().includes('@' + String(u.full_name).toLowerCase())
  );
  if (!hits.length) return [];
  const stmts = hits.map((u) =>
    notifyStmt(env, u.id, {
      actor_id: actor.id,
      type: 'mention',
      title: `${actor.full_name} đã gắn thẻ bạn`,
      body: text.slice(0, 120),
      link,
    })
  );
  await env.DB.batch(stmts);
  return hits.map((h) => h.id);
}

export async function rateLimit(request, key, limit, windowSeconds) {
  try {
    const host = request.headers.get('host');
    const r = await fetch('https://' + host + '/__nexrall/ratelimit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, limit, windowSeconds }),
    });
    const j = await r.json();
    return j.allowed !== false;
  } catch (e) {
    return true;
  }
}

export function csvEscape(v) {
  const s = v == null ? '' : String(v);
  return '"' + s.replace(/"/g, '""') + '"';
}

export function toCsv(headers, rows) {
  const lines = [headers.map(csvEscape).join(',')];
  for (const r of rows) lines.push(r.map(csvEscape).join(','));
  return '\ufeff' + lines.join('\r\n');
}

export function csvResponse(filename, headers, rows) {
  return new Response(toCsv(headers, rows), {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}
