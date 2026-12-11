import { json, err, nowSec, paging, inClause, isAdmin, notify, notifyStmt, notifyMentions, str, hasRole, ROLE, rateLimit } from '../lib/util.js';

const REACTION_TYPES = ['like', 'love', 'celebrate', 'support'];
const CATEGORIES = ['Chung', 'Thông tin', 'Sự kiện', 'Ghi nhận', 'Hỏi đáp', 'Bình chọn'];

async function decorate(env, rows, me) {
  if (!rows.length) return rows;
  const ids = rows.map((r) => r.id);
  const ph = inClause(ids.length);
  const [reactions, votes] = await Promise.all([
    env.DB.prepare(`SELECT post_id, type, user_id FROM reactions WHERE post_id IN (${ph})`).bind(...ids).all(),
    env.DB.prepare(`SELECT post_id, option_index, COUNT(*) AS n FROM poll_votes WHERE post_id IN (${ph}) GROUP BY post_id, option_index`)
      .bind(...ids)
      .all(),
  ]);
  const byPost = {};
  for (const r of reactions.results || []) {
    const bucket = (byPost[r.post_id] = byPost[r.post_id] || { counts: {}, mine: null });
    bucket.counts[r.type] = (bucket.counts[r.type] || 0) + 1;
    if (r.user_id === me) bucket.mine = r.type;
  }
  const pollCounts = {};
  for (const v of votes.results || []) {
    pollCounts[v.post_id] = pollCounts[v.post_id] || {};
    pollCounts[v.post_id][v.option_index] = Number(v.n);
  }
  const myVotes = {};
  const pollIds = rows.filter((r) => r.poll_json).map((r) => r.id);
  if (pollIds.length) {
    const { results } = await env.DB.prepare(
      `SELECT post_id, option_index FROM poll_votes WHERE user_id = ? AND post_id IN (${inClause(pollIds.length)})`
    )
      .bind(me, ...pollIds)
      .all();
    for (const v of results || []) myVotes[v.post_id] = v.option_index;
  }
  return rows.map((r) => {
    const bucket = byPost[r.id] || { counts: {}, mine: null };
    let poll = null;
    if (r.poll_json) {
      try {
        poll = JSON.parse(r.poll_json);
      } catch (e) {
        poll = null;
      }
      if (poll) poll = { ...poll, counts: pollCounts[r.id] || {}, myVote: myVotes[r.id] ?? null };
    }
    return {
      ...r,
      image_keys: r.image_keys ? JSON.parse(r.image_keys) : [],
      poll,
      reactions: bucket.counts,
      my_reaction: bucket.mine,
      reaction_total: Object.values(bucket.counts).reduce((a, b) => a + b, 0),
    };
  });
}

export async function handle(ctx) {
  const { request, env, url, method, user } = ctx;
  const p = url.pathname;
  const me = user ? user.id : null;

  if (p === '/api/posts' && method === 'GET') {
    if (!user) return err('Cần đăng nhập', 401);
    const { page, size, offset } = paging(url, 10, 50);
    const q = (url.searchParams.get('q') || '').trim();
    const category = url.searchParams.get('category') || '';
    const author = url.searchParams.get('author') || '';
    const where = [];
    const binds = [];
    if (q) {
      where.push('(p.content LIKE ? OR u.full_name LIKE ?)');
      binds.push('%' + q + '%', '%' + q + '%');
    }
    if (category && category !== 'all') {
      where.push('p.category = ?');
      binds.push(category);
    }
    if (author) {
      where.push('p.author_id = ?');
      binds.push(author);
    }
    const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const { results } = await env.DB.prepare(
      `SELECT p.*, u.full_name, u.title, u.avatar_key, u.department_id, d.name AS department,
        (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comment_count
       FROM posts p JOIN users u ON u.id = p.author_id
       LEFT JOIN departments d ON d.id = u.department_id
       ${whereSql}
       ORDER BY p.is_pinned DESC, p.created_at DESC
       LIMIT ? OFFSET ?`
    )
      .bind(...binds, size + 1, offset)
      .all();
    const rows = results || [];
    const hasMore = rows.length > size;
    const posts = await decorate(env, rows.slice(0, size), me);
    return json({ posts, page, hasMore });
  }

  if (p === '/api/posts' && method === 'POST') {
    if (!user) return err('Cần đăng nhập', 401);
    const allowed = await rateLimit(request, 'post:' + me, 20, 60);
    if (!allowed) return err('Bạn đang đăng bài quá nhanh, vui lòng thử lại sau.', 429);
    const body = await request.json().catch(() => ({}));
    const content = str(body.content, 8000).trim();
    const category = CATEGORIES.includes(body.category) ? body.category : 'Chung';
    const images = Array.isArray(body.images) ? body.images.slice(0, 8).map((k) => str(k, 300)) : [];
    let pollJson = null;
    if (body.poll && Array.isArray(body.poll.options)) {
      const options = body.poll.options.map((o) => str(o, 160).trim()).filter(Boolean).slice(0, 6);
      if (options.length >= 2) pollJson = JSON.stringify({ question: str(body.poll.question, 240), options });
    }
    if (!content && !images.length && !pollJson) return err('Nội dung bài viết không được để trống.');
    const id = crypto.randomUUID();
    await env.DB.prepare(
      'INSERT INTO posts (id,author_id,content,category,image_keys,poll_json,is_pinned,created_at) VALUES (?,?,?,?,?,?,0,?)'
    )
      .bind(id, me, content, pollJson ? 'Bình chọn' : category, images.length ? JSON.stringify(images) : null, pollJson, nowSec())
      .run();
    await notifyMentions(env, content, user, '#/newsfeed');
    return json({ id });
  }

  const postMatch = p.match(/^\/api\/posts\/([^/]+)(?:\/(pin|react|vote|comments))?$/);
  if (postMatch) {
    if (!user) return err('Cần đăng nhập', 401);
    const id = postMatch[1];
    const action = postMatch[2];
    const post = await env.DB.prepare('SELECT * FROM posts WHERE id = ?').bind(id).first();
    if (!post) return err('Không tìm thấy bài viết.', 404);
    const canManage = post.author_id === me || isAdmin(user);

    if (!action && method === 'PATCH') {
      if (!canManage) return err('Bạn không có quyền sửa bài viết này.', 403);
      const body = await request.json().catch(() => ({}));
      const content = str(body.content, 8000).trim();
      if (!content) return err('Nội dung bài viết không được để trống.');
      await env.DB.prepare('UPDATE posts SET content = ?, updated_at = ? WHERE id = ?').bind(content, nowSec(), id).run();
      return json({ ok: true });
    }

    if (!action && method === 'DELETE') {
      if (!canManage) return err('Bạn không có quyền xóa bài viết này.', 403);
      await env.DB.batch([
        env.DB.prepare('DELETE FROM comments WHERE post_id = ?').bind(id),
        env.DB.prepare('DELETE FROM reactions WHERE post_id = ?').bind(id),
        env.DB.prepare('DELETE FROM poll_votes WHERE post_id = ?').bind(id),
        env.DB.prepare('DELETE FROM posts WHERE id = ?').bind(id),
      ]);
      return json({ ok: true });
    }

    if (action === 'pin' && method === 'POST') {
      if (!hasRole(user, ROLE.SUPER, ROLE.COMMS)) return err('Chỉ quản trị truyền thông được ghim bài viết.', 403);
      const next = post.is_pinned ? 0 : 1;
      await env.DB.prepare('UPDATE posts SET is_pinned = ? WHERE id = ?').bind(next, id).run();
      return json({ is_pinned: next });
    }

    if (action === 'react' && method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const type = REACTION_TYPES.includes(body.type) ? body.type : 'like';
      const existing = await env.DB.prepare('SELECT id, type FROM reactions WHERE post_id = ? AND user_id = ?')
        .bind(id, me)
        .first();
      if (existing && existing.type === type) {
        await env.DB.prepare('DELETE FROM reactions WHERE id = ?').bind(existing.id).run();
        return json({ mine: null });
      }
      if (existing) {
        await env.DB.prepare('UPDATE reactions SET type = ? WHERE id = ?').bind(type, existing.id).run();
      } else {
        await env.DB.prepare('INSERT INTO reactions (id,post_id,user_id,type,created_at) VALUES (?,?,?,?,?)')
          .bind(crypto.randomUUID(), id, me, type, nowSec())
          .run();
      }
      if (post.author_id !== me) {
        const dup = await env.DB.prepare(
          "SELECT id FROM notifications WHERE user_id = ? AND actor_id = ? AND type = 'reaction' AND link = ? LIMIT 1"
        )
          .bind(post.author_id, me, '#/newsfeed')
          .first();
        if (!dup) {
          await notify(env, post.author_id, {
            actor_id: me,
            type: 'reaction',
            title: `${user.full_name} đã bày tỏ cảm xúc về bài viết của bạn`,
            body: post.content.slice(0, 100),
            link: '#/newsfeed',
          });
        }
      }
      return json({ mine: type });
    }

    if (action === 'vote' && method === 'POST') {
      const body = await request.json().catch(() => ({}));
      let poll = null;
      try {
        poll = JSON.parse(post.poll_json || 'null');
      } catch (e) {
        poll = null;
      }
      if (!poll) return err('Bài viết này không phải bình chọn.', 400);
      const idx = Number(body.optionIndex);
      if (!Number.isInteger(idx) || idx < 0 || idx >= poll.options.length) return err('Lựa chọn không hợp lệ.');
      await env.DB.prepare(
        `INSERT INTO poll_votes (id,post_id,user_id,option_index,created_at) VALUES (?,?,?,?,?)
         ON CONFLICT (post_id, user_id) DO UPDATE SET option_index = excluded.option_index`
      )
        .bind(crypto.randomUUID(), id, me, idx, nowSec())
        .run();
      return json({ ok: true });
    }

    if (action === 'comments' && method === 'GET') {
      const { results } = await env.DB.prepare(
        `SELECT c.*, u.full_name, u.title, u.avatar_key, d.name AS department
         FROM comments c JOIN users u ON u.id = c.author_id
         LEFT JOIN departments d ON d.id = u.department_id
         WHERE c.post_id = ? ORDER BY c.created_at ASC LIMIT 300`
      )
        .bind(id)
        .all();
      return json({ comments: results || [] });
    }

    if (action === 'comments' && method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const content = str(body.content, 2000).trim();
      if (!content) return err('Nội dung bình luận không được để trống.');
      let parentId = body.parentId ? str(body.parentId, 60) : null;
      let parentAuthor = null;
      if (parentId) {
        const parent = await env.DB.prepare('SELECT author_id FROM comments WHERE id = ? AND post_id = ?')
          .bind(parentId, id)
          .first();
        if (!parent) parentId = null;
        else parentAuthor = parent.author_id;
      }
      const cid = crypto.randomUUID();
      await env.DB.prepare('INSERT INTO comments (id,post_id,author_id,parent_id,content,created_at) VALUES (?,?,?,?,?,?)')
        .bind(cid, id, me, parentId, content, nowSec())
        .run();
      const targets = new Set();
      if (post.author_id !== me) targets.add(post.author_id);
      if (parentAuthor && parentAuthor !== me && parentAuthor !== post.author_id) targets.add(parentAuthor);
      if (targets.size) {
        await env.DB.batch(
          [...targets].map((uid) =>
            notifyStmt(env, uid, {
              actor_id: me,
              type: 'comment',
              title: `${user.full_name} đã bình luận về bài viết của bạn`,
              body: content.slice(0, 120),
              link: '#/newsfeed',
            })
          )
        );
      }
      await notifyMentions(env, content, user, '#/newsfeed');
      return json({ id: cid });
    }
  }

  return null;
}
