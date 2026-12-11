import { json, err, nowSec, isAdmin, str, paging } from '../lib/util.js';

const CATS = ['handbook', 'policies', 'workflows', 'forms', 'training', 'tools', 'faq'];

export async function handle(ctx) {
  const { request, env, url, method, user } = ctx;
  const p = url.pathname;
  if (!p.startsWith('/api/knowledge')) return null;
  if (!user) return err('Cần đăng nhập', 401);
  const me = user.id;
  const canManage = isAdmin(user);

  if (p === '/api/knowledge' && method === 'GET') {
    const { page, size, offset } = paging(url, 12, 60);
    const q = (url.searchParams.get('q') || '').trim();
    const category = url.searchParams.get('category') || '';
    const where = [];
    const binds = [];
    if (q) {
      where.push('(title LIKE ? OR description LIKE ?)');
      binds.push('%' + q + '%', '%' + q + '%');
    }
    if (category && category !== 'all') {
      where.push('category = ?');
      binds.push(category);
    }
    const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const { results } = await env.DB.prepare(
      `SELECT k.*, u.full_name AS author_name FROM knowledge_docs k
       LEFT JOIN users u ON u.id = k.created_by
       ${whereSql} ORDER BY k.created_at DESC LIMIT ? OFFSET ?`
    )
      .bind(...binds, size + 1, offset)
      .all();
    const rows = results || [];
    return json({
      docs: rows.slice(0, size),
      page,
      hasMore: rows.length > size,
      categories: CATS,
      canManage,
    });
  }

  if (p === '/api/knowledge' && method === 'POST') {
    if (!canManage) return err('Bạn không có quyền đăng tài liệu.', 403);
    const body = await request.json().catch(() => ({}));
    const title = str(body.title, 240).trim();
    const category = CATS.includes(body.category) ? body.category : 'handbook';
    if (!title) return err('Tên tài liệu là bắt buộc.');
    const id = crypto.randomUUID();
    const now = nowSec();
    await env.DB.prepare(
      `INSERT INTO knowledge_docs (id,title,description,category,body,file_key,file_name,file_type,file_size,external_url,created_by,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`
    )
      .bind(
        id, title, str(body.description, 1000), category, str(body.body, 40000),
        body.file_key ? str(body.file_key, 300) : null,
        body.file_name ? str(body.file_name, 200) : null,
        body.file_type ? str(body.file_type, 120) : null,
        body.file_size ? Number(body.file_size) : null,
        body.external_url ? str(body.external_url, 500) : null,
        me, now, now
      )
      .run();
    return json({ id });
  }

  const m = p.match(/^\/api\/knowledge\/([^/]+)(?:\/(view|download))?$/);
  if (!m) return null;
  const id = m[1];
  const action = m[2];
  const doc = await env.DB.prepare('SELECT * FROM knowledge_docs WHERE id = ?').bind(id).first();
  if (!doc) return err('Không tìm thấy tài liệu.', 404);

  if (!action && method === 'GET') {
    const author = await env.DB.prepare('SELECT full_name, title FROM users WHERE id = ?').bind(doc.created_by).first();
    return json({ doc: { ...doc, author_name: author?.full_name || '' }, canManage });
  }

  if (!action && method === 'PATCH') {
    if (!canManage) return err('Bạn không có quyền sửa tài liệu.', 403);
    const body = await request.json().catch(() => ({}));
    const title = str(body.title, 240).trim();
    if (!title) return err('Tên tài liệu là bắt buộc.');
    await env.DB.prepare(
      `UPDATE knowledge_docs SET title = ?, description = ?, category = ?, body = ?, external_url = ?, updated_at = ? WHERE id = ?`
    )
      .bind(
        title, str(body.description, 1000), CATS.includes(body.category) ? body.category : doc.category,
        str(body.body, 40000), body.external_url ? str(body.external_url, 500) : null, nowSec(), id
      )
      .run();
    return json({ ok: true });
  }

  if (!action && method === 'DELETE') {
    if (!canManage) return err('Bạn không có quyền xóa tài liệu.', 403);
    if (doc.file_key) await env.SHARED_STORAGE.delete(doc.file_key).catch(() => null);
    await env.DB.prepare('DELETE FROM knowledge_docs WHERE id = ?').bind(id).run();
    return json({ ok: true });
  }

  if (action === 'view' && method === 'POST') {
    await env.DB.prepare('UPDATE knowledge_docs SET view_count = view_count + 1 WHERE id = ?').bind(id).run();
    return json({ ok: true, view_count: Number(doc.view_count || 0) + 1 });
  }

  if (action === 'download' && method === 'GET') {
    await env.DB.prepare('UPDATE knowledge_docs SET download_count = download_count + 1 WHERE id = ?').bind(id).run();
    if (doc.external_url) return Response.redirect(doc.external_url, 302);
    if (doc.file_key) {
      const obj = await env.SHARED_STORAGE.get(doc.file_key);
      if (!obj) return new Response('Tệp không còn tồn tại.', { status: 404 });
      return new Response(obj.body, {
        headers: {
          'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
          'Content-Disposition': `attachment; filename="${encodeURIComponent(doc.file_name || 'tai-lieu')}"`,
        },
      });
    }
    if (doc.body) {
      const text = `${doc.title}\n\n${doc.description || ''}\n\n${doc.body}`;
      return new Response('\ufeff' + text, {
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': `attachment; filename="${encodeURIComponent(doc.title)}.txt"`,
        },
      });
    }
    return err('Tài liệu này chưa có nội dung đính kèm.', 404);
  }

  return null;
}
