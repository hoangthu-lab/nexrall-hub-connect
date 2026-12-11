import { json, err, paging, isAdmin, publicUser } from '../lib/util.js';

const PEOPLE_SELECT = `u.id, u.email, u.full_name, u.title, u.department_id, u.role, u.phone, u.bio,
  u.avatar_key, u.birthday, u.joined_at, u.status, d.name AS department`;

export async function handle(ctx) {
  const { env, url, method, user } = ctx;
  const p = url.pathname;
  if (!p.startsWith('/api/people') && !p.startsWith('/api/departments') && !p.startsWith('/api/org-chart')) return null;
  if (!user) return err('Cần đăng nhập', 401);

  if (p === '/api/departments' && method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT d.*, (SELECT COUNT(*) FROM users u WHERE u.department_id = d.id AND u.status = 'active') AS member_count
       FROM departments d ORDER BY d.sort_order ASC, d.name ASC`
    ).all();
    return json({ departments: results || [] });
  }

  if (p === '/api/org-chart' && method === 'GET') {
    const [{ results: depts }, { results: people }] = await Promise.all([
      env.DB.prepare('SELECT * FROM departments ORDER BY sort_order ASC, name ASC').all(),
      env.DB.prepare(
        `SELECT id, full_name, title, department_id, avatar_key FROM users WHERE status = 'active' ORDER BY full_name ASC`
      ).all(),
    ]);
    const chart = (depts || []).map((d) => ({
      ...d,
      members: (people || []).filter((x) => x.department_id === d.id),
    }));
    return json({ departments: chart });
  }

  if (p === '/api/people/new' && method === 'GET') {
    const limit = Math.min(20, parseInt(url.searchParams.get('limit') || '8', 10) || 8);
    const { results } = await env.DB.prepare(
      `SELECT ${PEOPLE_SELECT} FROM users u LEFT JOIN departments d ON d.id = u.department_id
       WHERE u.status = 'active' ORDER BY u.joined_at DESC, u.created_at DESC LIMIT ?`
    )
      .bind(limit)
      .all();
    return json({ people: (results || []).map(publicUser) });
  }

  if (p === '/api/people/birthdays' && method === 'GET') {
    const month = (url.searchParams.get('month') || String(new Date().getMonth() + 1)).padStart(2, '0');
    const { results } = await env.DB.prepare(
      `SELECT ${PEOPLE_SELECT} FROM users u LEFT JOIN departments d ON d.id = u.department_id
       WHERE u.status = 'active' AND u.birthday LIKE ? ORDER BY u.birthday ASC`
    )
      .bind(month + '-%')
      .all();
    return json({ month, people: (results || []).map(publicUser) });
  }

  if (p === '/api/people' && method === 'GET') {
    const { page, size, offset } = paging(url, 24, 60);
    const q = (url.searchParams.get('q') || '').trim();
    const dept = url.searchParams.get('department') || '';
    const where = ["u.status = 'active'"];
    const binds = [];
    if (q) {
      where.push('(u.full_name LIKE ? OR u.title LIKE ? OR d.name LIKE ? OR u.email LIKE ?)');
      const like = '%' + q + '%';
      binds.push(like, like, like, like);
    }
    if (dept) {
      where.push('u.department_id = ?');
      binds.push(dept);
    }
    const { results } = await env.DB.prepare(
      `SELECT ${PEOPLE_SELECT} FROM users u LEFT JOIN departments d ON d.id = u.department_id
       WHERE ${where.join(' AND ')}
       ORDER BY u.full_name ASC LIMIT ? OFFSET ?`
    )
      .bind(...binds, size + 1, offset)
      .all();
    const rows = results || [];
    return json({ people: rows.slice(0, size).map(publicUser), page, hasMore: rows.length > size });
  }

  const m = p.match(/^\/api\/people\/([^/]+)$/);
  if (m && method === 'GET') {
    const id = m[1];
    const row = await env.DB.prepare(
      `SELECT ${PEOPLE_SELECT} FROM users u LEFT JOIN departments d ON d.id = u.department_id WHERE u.id = ?`
    )
      .bind(id)
      .first();
    if (!row) return err('Không tìm thấy nhân viên.', 404);
    const { results: posts } = await env.DB.prepare(
      `SELECT p.id, p.content, p.category, p.image_keys, p.created_at,
        (SELECT COUNT(*) FROM reactions r WHERE r.post_id = p.id) AS reaction_count,
        (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comment_count
       FROM posts p WHERE p.author_id = ? ORDER BY p.created_at DESC LIMIT 10`
    )
      .bind(id)
      .all();
    const { results: events } = await env.DB.prepare(
      `SELECT e.id, e.title, e.starts_at, e.location FROM event_registrations er
       JOIN events e ON e.id = er.event_id WHERE er.user_id = ? ORDER BY e.starts_at DESC LIMIT 10`
    )
      .bind(id)
      .all();
    return json({
      person: publicUser(row),
      posts: (posts || []).map((x) => ({ ...x, image_keys: x.image_keys ? JSON.parse(x.image_keys) : [] })),
      events: events || [],
      canEdit: isAdmin(user) || id === user.id,
    });
  }

  return null;
}
