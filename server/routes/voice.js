import { json, err, nowSec, isAdmin, hasRole, ROLE, str, notify, rateLimit } from '../lib/util.js';

const CATS = ['appreciation', 'feedback', 'ideas', 'sharing'];
const COLORS = ['yellow', 'pink', 'blue', 'green', 'orange', 'purple'];
const REACTIONS = ['like', 'love', 'celebrate', 'support'];

function parseOwned(raw) {
  const out = {};
  for (const pair of String(raw || '').split(',')) {
    const i = pair.lastIndexOf('.');
    if (i > 0) out[pair.slice(0, i)] = pair.slice(i + 1);
  }
  return out;
}

async function loadReplies(env, noteId, me, note, ownedKey) {
  const noteOwner = note.author_id === me;
  const anonOwner = !!(note.anon_key && ownedKey === note.anon_key);
  const { results } = await env.DB.prepare(
    `SELECT r.*, u.full_name AS author_name, u.title AS author_title, u.avatar_key
     FROM voice_replies r JOIN users u ON u.id = r.author_id
     WHERE r.note_id = ? ORDER BY r.created_at ASC LIMIT 200`
  )
    .bind(noteId)
    .all();
  const visible = (results || []).filter(
    (r) => !r.is_private || r.author_id === me || noteOwner || anonOwner
  );
  return visible;
}

export async function handle(ctx) {
  const { request, env, url, method, user } = ctx;
  const p = url.pathname;
  if (!p.startsWith('/api/voice')) return null;
  if (!user) return err('Cần đăng nhập', 401);
  const me = user.id;
  const admin = isAdmin(user);

  if (p === '/api/voice' && method === 'GET') {
    const category = url.searchParams.get('category') || '';
    const q = (url.searchParams.get('q') || '').trim();
    const days = parseInt(url.searchParams.get('days') || '0', 10) || 0;
    const mineOnly = url.searchParams.get('mine') === '1';
    const owned = parseOwned(url.searchParams.get('owned'));
    const where = ['n.hidden = 0'];
    const binds = [];
    if (category && category !== 'all') {
      where.push('n.category = ?');
      binds.push(category);
    }
    if (q) {
      where.push('n.content LIKE ?');
      binds.push('%' + q + '%');
    }
    if (days > 0) {
      where.push('n.created_at >= ?');
      binds.push(nowSec() - days * 86400);
    }
    if (url.searchParams.get('interacted') === '1') {
      where.push(
        '(n.id IN (SELECT note_id FROM voice_reactions WHERE user_id = ?) OR n.id IN (SELECT note_id FROM voice_replies WHERE author_id = ?))'
      );
      binds.push(me, me);
    }
    const { results } = await env.DB.prepare(
      `SELECT n.id, n.author_id, n.anon_key, n.is_anonymous, n.content, n.category, n.color, n.created_at,
        u.full_name AS author_name, u.title AS author_title, u.avatar_key, d.name AS department
       FROM voice_notes n
       LEFT JOIN users u ON u.id = n.author_id
       LEFT JOIN departments d ON d.id = u.department_id
       WHERE ${where.join(' AND ')}
       ORDER BY n.created_at DESC LIMIT 200`
    )
      .bind(...binds)
      .all();
    let rows = results || [];
    if (mineOnly) {
      rows = rows.filter(
        (n) => n.author_id === me || (n.is_anonymous && n.anon_key && owned[n.id] === n.anon_key)
      );
    }
    const ids = rows.map((n) => n.id);
    let reactMap = {};
    let replyMap = {};
    let myReact = {};
    if (ids.length) {
      const ph = ids.map(() => '?').join(',');
      const [rx, rp] = await Promise.all([
        env.DB.prepare(`SELECT note_id, type, user_id FROM voice_reactions WHERE note_id IN (${ph})`)
          .bind(...ids)
          .all(),
        env.DB.prepare(
          `SELECT note_id, COUNT(*) AS n FROM voice_replies WHERE note_id IN (${ph}) AND is_private = 0 GROUP BY note_id`
        )
          .bind(...ids)
          .all(),
      ]);
      for (const r of rx.results || []) {
        reactMap[r.note_id] = reactMap[r.note_id] || {};
        reactMap[r.note_id][r.type] = (reactMap[r.note_id][r.type] || 0) + 1;
        if (r.user_id === me) myReact[r.note_id] = r.type;
      }
      for (const r of rp.results || []) replyMap[r.note_id] = Number(r.n);
    }
    const notes = rows.map((n) => ({
      id: n.id,
      content: n.content,
      category: n.category,
      color: n.color,
      created_at: n.created_at,
      is_anonymous: !!n.is_anonymous,
      author: n.is_anonymous
        ? null
        : { id: n.author_id, full_name: n.author_name, title: n.author_title, avatar_key: n.avatar_key, department: n.department },
      reactions: reactMap[n.id] || {},
      my_reaction: myReact[n.id] || null,
      reply_count: replyMap[n.id] || 0,
      is_mine: n.author_id === me || (!!n.anon_key && owned[n.id] === n.anon_key),
    }));
    return json({ notes, categories: CATS, isAdmin: admin });
  }

  if (p === '/api/voice' && method === 'POST') {
    const allowed = await rateLimit(request, 'voice:' + me, 15, 300);
    if (!allowed) return err('Bạn đang dán ghi chú quá nhanh, vui lòng thử lại sau.', 429);
    const body = await request.json().catch(() => ({}));
    const content = str(body.content, 1200).trim();
    if (!content) return err('Nội dung ghi chú không được để trống.');
    const category = CATS.includes(body.category) ? body.category : 'sharing';
    const color = COLORS.includes(body.color) ? body.color : 'yellow';
    const anon = !!body.is_anonymous;
    const id = crypto.randomUUID();
    // Anonymous notes deliberately store NO link to the author (author_id = NULL).
    const anonKey = anon ? crypto.randomUUID() : null;
    await env.DB.prepare(
      'INSERT INTO voice_notes (id,author_id,anon_key,is_anonymous,content,category,color,created_at) VALUES (?,?,?,?,?,?,?,?)'
    )
      .bind(id, anon ? null : me, anonKey, anon ? 1 : 0, content, category, color, nowSec())
      .run();
    return json({ id, anonKey, is_anonymous: anon });
  }

  if (p === '/api/voice/report' && method === 'GET') {
    if (!admin) return err('Bạn không có quyền xem báo cáo HUB Voice.', 403);
    const [{ results: byCat }, totals, reactions, pubReplies, privReplies, trend] = await Promise.all([
      env.DB.prepare('SELECT category, COUNT(*) AS n FROM voice_notes WHERE hidden = 0 GROUP BY category').all(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM voice_notes WHERE hidden = 0').first(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM voice_reactions').first(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM voice_replies WHERE is_private = 0').first(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM voice_replies WHERE is_private = 1').first(),
      env.DB.prepare(
        `SELECT date(created_at, 'unixepoch') AS day, COUNT(*) AS n FROM voice_notes
         WHERE created_at >= ? GROUP BY day ORDER BY day ASC`
      )
        .bind(nowSec() - 30 * 86400)
        .all(),
    ]);
    return json({
      total_notes: Number(totals?.n || 0),
      by_category: byCat || [],
      reactions: Number(reactions?.n || 0),
      public_replies: Number(pubReplies?.n || 0),
      private_replies: Number(privReplies?.n || 0),
      trend: trend.results || [],
    });
  }

  const m = p.match(/^\/api\/voice\/([^/]+)(?:\/(react|replies))?$/);
  if (!m) return null;
  const id = m[1];
  const action = m[2];
  const note = await env.DB.prepare('SELECT * FROM voice_notes WHERE id = ?').bind(id).first();
  if (!note) return err('Không tìm thấy ghi chú.', 404);

  if (!action && method === 'DELETE') {
    const key = url.searchParams.get('key') || '';
    const isOwner = note.author_id === me || (note.anon_key && key === note.anon_key);
    if (!isOwner && !hasRole(user, ROLE.SUPER)) return err('Bạn không có quyền xóa ghi chú này.', 403);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM voice_reactions WHERE note_id = ?').bind(id),
      env.DB.prepare('DELETE FROM voice_replies WHERE note_id = ?').bind(id),
      env.DB.prepare('DELETE FROM voice_notes WHERE id = ?').bind(id),
    ]);
    return json({ ok: true });
  }

  if (action === 'react' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const type = REACTIONS.includes(body.type) ? body.type : 'like';
    const existing = await env.DB.prepare('SELECT id, type FROM voice_reactions WHERE note_id = ? AND user_id = ?')
      .bind(id, me)
      .first();
    if (existing && existing.type === type) {
      await env.DB.prepare('DELETE FROM voice_reactions WHERE id = ?').bind(existing.id).run();
      return json({ mine: null });
    }
    if (existing) {
      await env.DB.prepare('UPDATE voice_reactions SET type = ? WHERE id = ?').bind(type, existing.id).run();
    } else {
      await env.DB.prepare('INSERT INTO voice_reactions (id,note_id,user_id,type,created_at) VALUES (?,?,?,?,?)')
        .bind(crypto.randomUUID(), id, me, type, nowSec())
        .run();
    }
    return json({ mine: type });
  }

  if (action === 'replies' && method === 'GET') {
    const key = url.searchParams.get('key') || '';
    const replies = await loadReplies(env, id, me, note, key);
    return json({
      replies: replies.map((r) => ({
        id: r.id,
        content: r.content,
        created_at: r.created_at,
        parent_id: r.parent_id,
        is_private: !!r.is_private,
        author: { id: r.author_id, full_name: r.author_name, title: r.author_title, avatar_key: r.avatar_key },
      })),
      is_owner: note.author_id === me || (note.anon_key && key === note.anon_key),
    });
  }

  if (action === 'replies' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const content = str(body.content, 1200).trim();
    if (!content) return err('Nội dung phản hồi không được để trống.');
    const isPrivate = body.is_private ? 1 : 0;
    const rid = crypto.randomUUID();
    await env.DB.prepare(
      'INSERT INTO voice_replies (id,note_id,author_id,parent_id,content,is_private,created_at) VALUES (?,?,?,?,?,?,?)'
    )
      .bind(rid, id, me, body.parent_id ? str(body.parent_id, 60) : null, content, isPrivate, nowSec())
      .run();
    // Notifications only reach an identified author — anonymous notes have no author to notify.
    if (note.author_id && note.author_id !== me) {
      await notify(env, note.author_id, {
        actor_id: me,
        type: isPrivate ? 'voice_private_reply' : 'voice_reply',
        title: isPrivate
          ? `${user.full_name} đã phản hồi riêng về ghi chú của bạn`
          : `${user.full_name} đã phản hồi ghi chú của bạn`,
        body: content.slice(0, 120),
        link: '#/voice',
      });
    }
    return json({ id: rid });
  }

  return null;
}
