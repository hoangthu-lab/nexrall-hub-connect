import { json, err, nowSec, hasRole, ROLE, isAdmin, csvResponse } from '../lib/util.js';

const TYPES = ['overview', 'newsfeed', 'announcements', 'people', 'voice', 'knowledge'];
const ACCESS = {
  overview: [ROLE.SUPER, ROLE.COMMS, ROLE.HR],
  newsfeed: [ROLE.SUPER, ROLE.COMMS],
  announcements: [ROLE.SUPER, ROLE.COMMS],
  people: [ROLE.SUPER, ROLE.HR],
  voice: [ROLE.SUPER, ROLE.COMMS],
  knowledge: [ROLE.SUPER, ROLE.COMMS, ROLE.HR],
};

function range(url) {
  const now = nowSec();
  const to = Number(url.searchParams.get('to')) || now;
  const from = Number(url.searchParams.get('from')) || now - 30 * 86400;
  return { from: Math.min(from, to), to: Math.max(from, to) };
}

async function trend(env, table, from, to, column = 'created_at') {
  const { results } = await env.DB.prepare(
    `SELECT CAST(${column} / 86400 AS INTEGER) * 86400 AS day, COUNT(*) AS n
     FROM ${table} WHERE ${column} BETWEEN ? AND ? GROUP BY day ORDER BY day ASC`
  )
    .bind(from, to)
    .all();
  return (results || []).map((r) => ({ day: Number(r.day), n: Number(r.n) }));
}

async function buildOverview(env, from, to) {
  const [members, joined, posts, comments, reactions] = await Promise.all([
    env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE status='active'").first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM users WHERE joined_at BETWEEN ? AND ?').bind(from, to).first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM posts WHERE created_at BETWEEN ? AND ?').bind(from, to).first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM comments WHERE created_at BETWEEN ? AND ?').bind(from, to).first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM reactions WHERE created_at BETWEEN ? AND ?').bind(from, to).first(),
  ]);
  const [anns, events, notes, ack] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS n FROM announcements WHERE published_at BETWEEN ? AND ?').bind(from, to).first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM events WHERE starts_at BETWEEN ? AND ?').bind(from, to).first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM voice_notes WHERE created_at BETWEEN ? AND ?').bind(from, to).first(),
    env.DB.prepare(
      `SELECT COUNT(*) AS total, SUM(CASE WHEN ack_at IS NOT NULL THEN 1 ELSE 0 END) AS ack
       FROM announcement_recipients WHERE COALESCE(read_at, 0) BETWEEN ? AND ? OR ack_at IS NOT NULL`
    )
      .bind(from, to)
      .first(),
  ]);
  const totalR = Number(ack?.total || 0);
  return {
    cards: [
      { key: 'members', label: 'Nhân sự đang hoạt động', value: Number(members?.n || 0) },
      { key: 'new_members', label: 'Nhân sự mới trong kỳ', value: Number(joined?.n || 0) },
      { key: 'posts', label: 'Bài đăng', value: Number(posts?.n || 0) },
      { key: 'comments', label: 'Bình luận', value: Number(comments?.n || 0) },
      { key: 'reactions', label: 'Lượt tương tác', value: Number(reactions?.n || 0) },
      { key: 'announcements', label: 'Thông báo phát hành', value: Number(anns?.n || 0) },
      { key: 'events', label: 'Sự kiện diễn ra', value: Number(events?.n || 0) },
      { key: 'voice', label: 'Ghi chú HUB Voice', value: Number(notes?.n || 0) },
      { key: 'ack_rate', label: 'Tỷ lệ xác nhận thông báo', value: totalR ? Math.round((Number(ack?.ack || 0) / totalR) * 1000) / 10 : 0, unit: '%' },
    ],
    trend: await trend(env, 'posts', from, to),
    trend_label: 'Số bài đăng theo ngày',
  };
}

async function buildNewsfeed(env, from, to) {
  const [posts, comments, reactions] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS n FROM posts WHERE created_at BETWEEN ? AND ?').bind(from, to).first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM comments WHERE created_at BETWEEN ? AND ?').bind(from, to).first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM reactions WHERE created_at BETWEEN ? AND ?').bind(from, to).first(),
  ]);
  const { results: top } = await env.DB.prepare(
    `SELECT p.id, p.content, p.created_at, u.full_name,
      (SELECT COUNT(*) FROM reactions r WHERE r.post_id = p.id) AS reactions,
      (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comments
     FROM posts p JOIN users u ON u.id = p.author_id
     WHERE p.created_at BETWEEN ? AND ?
     ORDER BY reactions + comments DESC LIMIT 8`
  )
    .bind(from, to)
    .all();
  const pCount = Number(posts?.n || 0);
  const totalInteractions = Number(comments?.n || 0) + Number(reactions?.n || 0);
  return {
    cards: [
      { key: 'posts', label: 'Bài đăng', value: pCount },
      { key: 'comments', label: 'Bình luận', value: Number(comments?.n || 0) },
      { key: 'reactions', label: 'Lượt tương tác', value: Number(reactions?.n || 0) },
      { key: 'avg', label: 'Tương tác trung bình / bài', value: pCount ? Math.round((totalInteractions / pCount) * 10) / 10 : 0 },
    ],
    trend: await trend(env, 'posts', from, to),
    trend_label: 'Số bài đăng theo ngày',
    table: {
      title: 'Bài viết có tương tác cao nhất',
      headers: ['Người đăng', 'Nội dung', 'Tương tác', 'Bình luận', 'Thời gian'],
      rows: (top || []).map((r) => [
        r.full_name,
        String(r.content || '').slice(0, 90),
        Number(r.reactions),
        Number(r.comments),
        new Date(r.created_at * 1000).toLocaleString('vi-VN'),
      ]),
    },
  };
}

async function buildAnnouncements(env, from, to) {
  const { results } = await env.DB.prepare(
    `SELECT a.id, a.title, a.priority, a.published_at,
      (SELECT COUNT(*) FROM announcement_recipients r WHERE r.announcement_id = a.id) AS total,
      (SELECT COUNT(*) FROM announcement_recipients r WHERE r.announcement_id = a.id AND r.read_at IS NOT NULL) AS read_n,
      (SELECT COUNT(*) FROM announcement_recipients r WHERE r.announcement_id = a.id AND r.ack_at IS NOT NULL) AS ack_n
     FROM announcements a WHERE a.published_at BETWEEN ? AND ?
     ORDER BY a.published_at DESC LIMIT 30`
  )
    .bind(from, to)
    .all();
  const rows = results || [];
  const total = rows.reduce((a, b) => a + Number(b.total), 0);
  const readN = rows.reduce((a, b) => a + Number(b.read_n), 0);
  const ackN = rows.reduce((a, b) => a + Number(b.ack_n), 0);
  const avg = await env.DB.prepare(
    `SELECT AVG(ack_at - COALESCE(read_at, ack_at)) AS s FROM announcement_recipients
     WHERE ack_at IS NOT NULL AND ack_at BETWEEN ? AND ?`
  )
    .bind(from, to)
    .first();
  return {
    cards: [
      { key: 'count', label: 'Thông báo phát hành', value: rows.length },
      { key: 'recipients', label: 'Lượt người nhận', value: total },
      { key: 'read', label: 'Đã xem', value: readN },
      { key: 'ack', label: 'Đã xác nhận', value: ackN },
      { key: 'pending', label: 'Chưa xác nhận', value: total - ackN },
      { key: 'rate', label: 'Tỷ lệ xác nhận', value: total ? Math.round((ackN / total) * 1000) / 10 : 0, unit: '%' },
      { key: 'avg_ack', label: 'Thời gian xác nhận TB', value: avg?.s ? Math.round(Number(avg.s) / 60) : 0, unit: ' phút' },
    ],
    trend: await trend(env, 'announcements', from, to, 'published_at'),
    trend_label: 'Số thông báo theo ngày',
    table: {
      title: 'Chi tiết theo thông báo',
      headers: ['Tiêu đề', 'Mức độ', 'Người nhận', 'Đã xem', 'Đã xác nhận', 'Tỷ lệ'],
      rows: rows.map((r) => [
        r.title,
        r.priority === 'urgent' ? 'Khẩn cấp' : r.priority === 'important' ? 'Quan trọng' : 'Thông thường',
        Number(r.total),
        Number(r.read_n),
        Number(r.ack_n),
        Number(r.total) ? Math.round((Number(r.ack_n) / Number(r.total)) * 1000) / 10 + '%' : '0%',
      ]),
    },
  };
}

async function buildPeople(env, from, to) {
  const { results: byDept } = await env.DB.prepare(
    `SELECT d.name, COUNT(u.id) AS n FROM departments d
     LEFT JOIN users u ON u.department_id = d.id AND u.status = 'active'
     GROUP BY d.id ORDER BY n DESC`
  ).all();
  const [joined, events, regs, active] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS n FROM users WHERE joined_at BETWEEN ? AND ?').bind(from, to).first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM events WHERE starts_at BETWEEN ? AND ?').bind(from, to).first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM event_registrations WHERE created_at BETWEEN ? AND ?').bind(from, to).first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE status='active'").first(),
  ]);
  const evCount = Number(events?.n || 0);
  const possible = evCount * Number(active?.n || 0);
  return {
    cards: [
      { key: 'active', label: 'Nhân sự đang hoạt động', value: Number(active?.n || 0) },
      { key: 'joined', label: 'Nhân sự mới trong kỳ', value: Number(joined?.n || 0) },
      { key: 'events', label: 'Sự kiện trong kỳ', value: evCount },
      { key: 'regs', label: 'Lượt đăng ký sự kiện', value: Number(regs?.n || 0) },
      { key: 'rate', label: 'Tỷ lệ tham gia / sự kiện', value: possible ? Math.round((Number(regs?.n || 0) / possible) * 1000) / 10 : 0, unit: '%' },
    ],
    chart: { title: 'Số nhân sự theo phòng ban', labels: (byDept || []).map((d) => d.name), values: (byDept || []).map((d) => Number(d.n)) },
    trend: await trend(env, 'event_registrations', from, to),
    trend_label: 'Lượt đăng ký sự kiện theo ngày',
  };
}

async function buildVoice(env, from, to) {
  const [notes, reactions, pub, priv, anon] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS n FROM voice_notes WHERE hidden = 0 AND created_at BETWEEN ? AND ?').bind(from, to).first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM voice_reactions WHERE created_at BETWEEN ? AND ?').bind(from, to).first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM voice_replies WHERE is_private = 0 AND created_at BETWEEN ? AND ?').bind(from, to).first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM voice_replies WHERE is_private = 1 AND created_at BETWEEN ? AND ?').bind(from, to).first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM voice_notes WHERE is_anonymous = 1 AND created_at BETWEEN ? AND ?').bind(from, to).first(),
  ]);
  const { results: byCat } = await env.DB.prepare(
    `SELECT category, COUNT(*) AS n FROM voice_notes WHERE hidden = 0 AND created_at BETWEEN ? AND ?
     GROUP BY category ORDER BY n DESC`
  )
    .bind(from, to)
    .all();
  const labels = { appreciation: 'Appreciation', feedback: 'Feedback', ideas: 'Ideas', sharing: 'Sharing' };
  return {
    cards: [
      { key: 'notes', label: 'Ghi chú', value: Number(notes?.n || 0) },
      { key: 'anon', label: 'Ghi chú ẩn danh', value: Number(anon?.n || 0) },
      { key: 'reactions', label: 'Lượt tương tác', value: Number(reactions?.n || 0) },
      { key: 'pub', label: 'Phản hồi công khai', value: Number(pub?.n || 0) },
      { key: 'priv', label: 'Phản hồi riêng tư', value: Number(priv?.n || 0) },
    ],
    chart: {
      title: 'Ghi chú theo danh mục',
      labels: (byCat || []).map((c) => labels[c.category] || c.category),
      values: (byCat || []).map((c) => Number(c.n)),
    },
    trend: await trend(env, 'voice_notes', from, to),
    trend_label: 'Ghi chú theo ngày',
    note: 'Báo cáo HUB Voice chỉ hiển thị số liệu tổng hợp, không có bất kỳ thông tin nhận diện người đăng ẩn danh.',
  };
}

async function buildKnowledge(env, from, to) {
  const [docs, views, downloads] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS n FROM knowledge_docs WHERE created_at BETWEEN ? AND ?').bind(from, to).first(),
    env.DB.prepare('SELECT SUM(view_count) AS n FROM knowledge_docs').first(),
    env.DB.prepare('SELECT SUM(download_count) AS n FROM knowledge_docs').first(),
  ]);
  const { results: byCat } = await env.DB.prepare(
    'SELECT category, COUNT(*) AS n, SUM(view_count) AS views, SUM(download_count) AS downloads FROM knowledge_docs GROUP BY category'
  ).all();
  const { results: top } = await env.DB.prepare(
    `SELECT title, category, view_count, download_count FROM knowledge_docs
     ORDER BY download_count DESC, view_count DESC LIMIT 8`
  ).all();
  const labels = {
    handbook: 'Employee Handbook', policies: 'Policies', workflows: 'Workflows', forms: 'Forms',
    training: 'Training', tools: 'Tool Guides', faq: 'FAQ',
  };
  return {
    cards: [
      { key: 'docs', label: 'Tài liệu trong kỳ', value: Number(docs?.n || 0) },
      { key: 'views', label: 'Tổng lượt xem', value: Number(views?.n || 0) },
      { key: 'downloads', label: 'Tổng lượt tải', value: Number(downloads?.n || 0) },
    ],
    chart: {
      title: 'Tài liệu theo danh mục',
      labels: (byCat || []).map((c) => labels[c.category] || c.category),
      values: (byCat || []).map((c) => Number(c.n)),
    },
    table: {
      title: 'Tài liệu được truy cập nhiều nhất',
      headers: ['Tài liệu', 'Danh mục', 'Lượt xem', 'Lượt tải'],
      rows: (top || []).map((r) => [r.title, labels[r.category] || r.category, Number(r.view_count), Number(r.download_count)]),
    },
  };
}

export async function handle(ctx) {
  const { env, url, method, user } = ctx;
  const p = url.pathname;
  if (!p.startsWith('/api/reports')) return null;
  if (!user) return err('Cần đăng nhập', 401);
  if (!isAdmin(user)) return err('Bạn không có quyền xem báo cáo.', 403);

  const type = url.searchParams.get('type') || 'overview';
  if (!TYPES.includes(type)) return err('Loại báo cáo không hợp lệ.');
  const allowed = ACCESS[type] || [];
  if (!hasRole(user, ...allowed)) return err('Vai trò của bạn không có quyền xem báo cáo này.', 403);
  const { from, to } = range(url);

  const builders = {
    overview: buildOverview,
    newsfeed: buildNewsfeed,
    announcements: buildAnnouncements,
    people: buildPeople,
    voice: buildVoice,
    knowledge: buildKnowledge,
  };

  if (p === '/api/reports' && method === 'GET') {
    const data = await builders[type](env, from, to);
    return json({ type, from, to, ...data });
  }

  if (p === '/api/reports/export' && method === 'GET') {
    const data = await builders[type](env, from, to);
    const headerRow = ['Chỉ số', 'Giá trị'];
    const rows = (data.cards || []).map((c) => [c.label, String(c.value) + (c.unit || '')]);
    const extra = data.table ? [[''], [...data.table.headers], ...data.table.rows.map((r) => r.map(String))] : [];
    const period = [
      ['Kỳ báo cáo', new Date(from * 1000).toLocaleDateString('vi-VN') + ' - ' + new Date(to * 1000).toLocaleDateString('vi-VN')],
      ['Loại báo cáo', type],
      [''],
    ];
    const csvRows = [...period, headerRow, ...rows, ...extra];
    return csvResponse(`bao-cao-${type}.csv`, ['Nội dung', 'Giá trị'], csvRows);
  }

  return null;
}
