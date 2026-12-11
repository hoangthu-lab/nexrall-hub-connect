import { get, post as apiPost, patch, del, uploadFiles } from '../api.js';
import { esc, avatarHtml, timeAgo, toast, toastError, confirmDialog, openModal, btnLoading } from '../ui.js';
import { state, isAdmin, hasRole } from '../state.js';

const REACTIONS = [
  { type: 'like', icon: '👍', label: 'Like' },
  { type: 'love', icon: '❤️', label: 'Love' },
  { type: 'celebrate', icon: '🎉', label: 'Celebrate' },
  { type: 'support', icon: '🤝', label: 'Support' },
];

const CATEGORIES = ['Chung', 'Thông tin', 'Sự kiện', 'Ghi nhận', 'Hỏi đáp'];

function imagesHtml(keys) {
  if (!keys || !keys.length) return '';
  return `<div class="post-images">${keys
    .map(
      (k) =>
        `<img src="/api/file?key=${encodeURIComponent(k)}" alt="Hình ảnh bài viết" loading="lazy" data-act="zoom" data-src="/api/file?key=${encodeURIComponent(k)}">`
    )
    .join('')}</div>`;
}

function pollHtml(p) {
  const poll = p.poll;
  if (!poll) return '';
  const counts = poll.counts || {};
  const total = Object.values(counts).reduce((a, b) => a + Number(b || 0), 0);
  const voted = poll.myVote !== null && poll.myVote !== undefined;
  const options = (poll.options || [])
    .map((o, i) => {
      const n = Number(counts[i] || 0);
      const pct = total ? Math.round((n / total) * 100) : 0;
      const attrs = voted ? '' : `data-act="vote" data-opt="${i}" role="button" tabindex="0"`;
      return `<div class="poll-option ${poll.myVote === i ? 'chosen' : ''}" ${attrs}>
        ${voted ? `<span class="poll-bar" style="width:${pct}%"></span>` : ''}
        <span class="poll-label">${esc(o)}</span>
        ${voted ? `<span class="poll-pct">${pct}% · ${n}</span>` : ''}
      </div>`;
    })
    .join('');
  return `<div class="poll">
      <strong>${esc(poll.question || 'Bình chọn')}</strong>
      <div class="mt8">${options}</div>
      <div class="muted small mt8">${total} lượt bình chọn${voted ? ' · Bạn đã bình chọn' : ''}</div>
    </div>`;
}

export function postCardHtml(p) {
  const canManage = state.user && (p.author_id === state.user.id || isAdmin());
  const canPin = hasRole('super_admin', 'comms_admin');
  const counts = p.reactions || {};
  const reactButtons = REACTIONS.map(
    (r) =>
      `<button class="react-btn ${p.my_reaction === r.type ? 'mine' : ''}" data-act="react" data-type="${r.type}" aria-pressed="${p.my_reaction === r.type}">${r.icon} <span>${r.label}</span>${counts[r.type] ? ` <b>${counts[r.type]}</b>` : ''}</button>`
  ).join('');
  return `<article class="card post-card" data-post="${esc(p.id)}">
    <header class="post-head">
      ${avatarHtml({ full_name: p.full_name, avatar_key: p.avatar_key }, 44)}
      <div class="post-meta">
        <div class="post-author">
          <span>${esc(p.full_name || 'Thành viên')}</span>
          ${p.is_pinned ? '<span class="pin-badge"><i class="fa-solid fa-thumbtack"></i> Ghim</span>' : ''}
          ${p.category ? `<span class="chip">${esc(p.category)}</span>` : ''}
        </div>
        <div class="post-sub">${esc(p.title || '')}${p.department ? ' · ' + esc(p.department) : ''}</div>
        <div class="post-sub">${timeAgo(p.created_at)}${p.updated_at ? ' · đã chỉnh sửa' : ''}</div>
      </div>
      <div class="row" style="gap:4px">
        ${canPin ? `<button class="icon-btn" data-act="pin" title="${p.is_pinned ? 'Bỏ ghim' : 'Ghim bài viết'}" aria-label="Ghim"><i class="fa-solid fa-thumbtack"></i></button>` : ''}
        ${canManage
          ? `<button class="icon-btn" data-act="edit" title="Sửa bài viết" aria-label="Sửa"><i class="fa-solid fa-pen"></i></button>
             <button class="icon-btn" data-act="delete" title="Xóa bài viết" aria-label="Xóa"><i class="fa-solid fa-trash"></i></button>`
          : ''}
      </div>
    </header>
    ${p.content ? `<div class="post-body">${esc(p.content)}</div>` : ''}
    ${imagesHtml(p.image_keys)}
    ${pollHtml(p)}
    <footer class="post-foot">
      ${reactButtons}
      <button class="react-btn" data-act="toggle-comments"><i class="fa-regular fa-comment"></i> Bình luận${p.comment_count ? ` <b>${p.comment_count}</b>` : ''}</button>
    </footer>
    <div class="comments hidden" data-comments-box></div>
  </article>`;
}

export function bindFeed(container, opts = {}) {
  const reload = opts.reload || (() => {});
  container.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn || !container.contains(btn)) return;
    const card = btn.closest('[data-post]');
    if (!card) return;
    const id = card.getAttribute('data-post');
    const act = btn.getAttribute('data-act');
    try {
      if (act === 'zoom') {
        openModal({ title: 'Hình ảnh', body: `<img src="${esc(btn.getAttribute('data-src'))}" alt="Hình ảnh bài viết" style="width:100%;border-radius:10px">` });
        return;
      }
      if (act === 'react') {
        const res = await apiPost(`/posts/${id}/react`, { type: btn.getAttribute('data-type') });
        const mine = res.mine;
        card.querySelectorAll('[data-act="react"]').forEach((b) => {
          b.classList.toggle('mine', b.getAttribute('data-type') === mine);
        });
        if (opts.onChanged) opts.onChanged();
        return;
      }
      if (act === 'vote') {
        await apiPost(`/posts/${id}/vote`, { optionIndex: Number(btn.getAttribute('data-opt')) });
        reload();
        return;
      }
      if (act === 'pin') {
        await apiPost(`/posts/${id}/pin`);
        toast('Đã cập nhật trạng thái ghim.');
        reload();
        return;
      }
      if (act === 'delete') {
        const ok = await confirmDialog('Xóa bài viết này? Hành động không thể hoàn tác.', { okText: 'Xóa', danger: true });
        if (!ok) return;
        await del(`/posts/${id}`);
        toast('Đã xóa bài viết.', 'success');
        reload();
        return;
      }
      if (act === 'edit') {
        const current = card.querySelector('.post-body');
        openModal({
          title: 'Chỉnh sửa bài viết',
          body: `<label class="field"><span>Nội dung</span><textarea data-edit-text rows="6">${esc(current ? current.textContent : '')}</textarea></label>`,
          footer: `<button class="btn" data-close>Hủy</button><button class="btn btn-primary" data-save>Lưu thay đổi</button>`,
        });
        document.querySelector('[data-save]').addEventListener('click', async (ev) => {
          const text = document.querySelector('[data-edit-text]').value.trim();
          if (!text) {
            toast('Nội dung không được để trống.', 'error');
            return;
          }
          btnLoading(ev.currentTarget, true);
          try {
            await patch(`/posts/${id}`, { content: text });
            toast('Đã lưu thay đổi.', 'success');
            document.getElementById('modal-root').innerHTML = '';
            document.body.classList.remove('modal-open');
            reload();
          } catch (err) {
            btnLoading(ev.currentTarget, false);
            toastError(err);
          }
        });
        return;
      }
      if (act === 'toggle-comments') {
        const box = card.querySelector('[data-comments-box]');
        if (!box.classList.contains('hidden')) {
          box.classList.add('hidden');
          return;
        }
        box.innerHTML = '<p class="muted small">Đang tải bình luận…</p>';
        box.classList.remove('hidden');
        await loadComments(id, box);
        return;
      }
      if (act === 'reply') {
        const box = card.querySelector('[data-comments-box]');
        const parentInput = box.querySelector('[data-parent-id]');
        const form = box.querySelector('[data-comment-form]');
        parentInput.value = btn.getAttribute('data-comment');
        const note = box.querySelector('[data-reply-note]');
        note.textContent = 'Đang trả lời ' + btn.getAttribute('data-author') + ' — hủy';
        note.classList.remove('hidden');
        form.querySelector('textarea').focus();
        return;
      }
      if (act === 'cancel-reply') {
        const box = card.querySelector('[data-comments-box]');
        box.querySelector('[data-parent-id]').value = '';
        box.querySelector('[data-reply-note]').classList.add('hidden');
        return;
      }
      if (act === 'send-comment') {
        const box = card.querySelector('[data-comments-box]');
        const form = box.querySelector('[data-comment-form]');
        const textarea = form.querySelector('textarea');
        const content = textarea.value.trim();
        if (!content) return;
        const parentId = box.querySelector('[data-parent-id]').value || null;
        btnLoading(btn, true, 'Đang gửi…');
        await apiPost(`/posts/${id}/comments`, { content, parentId });
        textarea.value = '';
        box.querySelector('[data-parent-id]').value = '';
        const replyNote = box.querySelector('[data-reply-note]');
        replyNote.classList.add('hidden');
        replyNote.textContent = '';
        await loadComments(id, box);
        if (opts.onChanged) opts.onChanged();
        return;
      }
    } catch (err) {
      toastError(err);
    }
  });

  container.addEventListener('keydown', (e) => {
    const btn = e.target.closest('[data-act="vote"]');
    if (btn && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      btn.click();
    }
  });
}

function commentTree(comments) {
  const byParent = {};
  const roots = [];
  comments.forEach((c) => {
    if (c.parent_id) (byParent[c.parent_id] = byParent[c.parent_id] || []).push(c);
    else roots.push(c);
  });
  const render = (c, depth) => {
    const kids = (byParent[c.id] || []).map((k) => render(k, depth + 1)).join('');
    return `<div class="comment ${depth ? 'comment-reply' : ''}">
      ${avatarHtml({ full_name: c.full_name, avatar_key: c.avatar_key }, 32)}
      <div style="flex:1 1 auto;min-width:0">
        <div class="comment-body">
          <div style="font-weight:700;font-size:13px">${esc(c.full_name)} <span class="muted tiny" style="font-weight:400">· ${esc(c.title || '')} · ${timeAgo(c.created_at)}</span></div>
          <div>${esc(c.content)}</div>
        </div>
        <div class="comment-actions">
          <button class="btn-link" data-act="reply" data-comment="${esc(c.id)}" data-author="${esc(c.full_name)}">Trả lời</button>
        </div>
        ${kids}
      </div>
    </div>`;
  };
  return roots.map((c) => render(c, 0)).join('');
}

async function loadComments(postId, box) {
  const { comments } = await get(`/posts/${postId}/comments`);
  box.innerHTML = `
    <div>${comments.length ? commentTree(comments) : '<p class="muted small">Chưa có bình luận nào.</p>'}</div>
    <input type="hidden" data-parent-id value="">
    <div class="comment-form" data-comment-form>
      ${avatarHtml(state.user, 32)}
      <div style="flex:1 1 auto">
        <div class="muted small hidden" data-reply-note style="margin-bottom:4px;cursor:pointer"></div>
        <textarea rows="2" placeholder="Viết bình luận…" aria-label="Nội dung bình luận"></textarea>
        <div class="right mt8"><button class="btn btn-primary btn-sm" data-act="send-comment">Gửi bình luận</button></div>
      </div>
    </div>`;
  const note = box.querySelector('[data-reply-note]');
  note.setAttribute('role', 'button');
  note.setAttribute('tabindex', '0');
  const cancelReply = () => {
    box.querySelector('[data-parent-id]').value = '';
    note.classList.add('hidden');
    note.textContent = '';
  };
  note.addEventListener('click', cancelReply);
  note.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      cancelReply();
    }
  });
}

export function composerHtml() {
  return `<div class="card post-card">
    <div class="composer">
      ${avatarHtml(state.user, 44)}
      <div style="flex:1 1 auto;min-width:0">
        <textarea data-composer-text rows="3" placeholder="Bạn muốn chia sẻ điều gì với đồng nghiệp HUB? Dùng @Tên đồng nghiệp để gắn thẻ." aria-label="Nội dung bài viết"></textarea>
        <div data-image-preview class="post-images hidden"></div>
        <div data-poll-box class="hidden mt8 card card-tight" style="background:#f8f9fb">
          <label class="field"><span>Câu hỏi bình chọn</span><input type="text" data-poll-question placeholder="Ví dụ: Chủ đề sinh hoạt tháng tới?"></label>
          <label class="field mt8"><span>Các lựa chọn (mỗi dòng một lựa chọn)</span><textarea data-poll-options rows="3" placeholder="Lựa chọn 1&#10;Lựa chọn 2"></textarea></label>
        </div>
        <div class="composer-actions">
          <div class="composer-tools">
            <button class="btn btn-sm" data-act="pick-images" type="button"><i class="fa-regular fa-image"></i> Hình ảnh</button>
            <button class="btn btn-sm" data-act="toggle-poll" type="button"><i class="fa-solid fa-square-poll-vertical"></i> Bình chọn</button>
            <select data-composer-category aria-label="Chủ đề bài viết" style="max-width:170px">
              ${CATEGORIES.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
            </select>
            <input type="file" data-composer-files accept="image/*,video/*" multiple class="hidden">
          </div>
          <button class="btn btn-primary" data-act="submit-post" type="button"><i class="fa-solid fa-paper-plane"></i> Đăng bài</button>
        </div>
      </div>
    </div>
  </div>`;
}

export function bindComposer(root, onCreated) {
  const text = root.querySelector('[data-composer-text]');
  const filesInput = root.querySelector('[data-composer-files]');
  const preview = root.querySelector('[data-image-preview]');
  const pollBox = root.querySelector('[data-poll-box]');
  if (!text) return;

  root.querySelector('[data-act="pick-images"]').addEventListener('click', () => filesInput.click());
  root.querySelector('[data-act="toggle-poll"]').addEventListener('click', () => pollBox.classList.toggle('hidden'));
  filesInput.addEventListener('change', () => {
    const files = Array.from(filesInput.files || []);
    preview.innerHTML = files.length
      ? `<p class="muted small">${files.length} tệp sẽ được tải lên khi đăng bài.</p>`
      : '';
    preview.classList.toggle('hidden', !files.length);
  });

  root.querySelector('[data-act="submit-post"]').addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    const content = text.value.trim();
    const files = Array.from(filesInput.files || []);
    const pollOpen = !pollBox.classList.contains('hidden');
    if (!content && !files.length && !pollOpen) {
      toast('Vui lòng nhập nội dung bài viết.', 'error');
      return;
    }
    btnLoading(btn, true, 'Đang đăng…');
    try {
      let images = [];
      if (files.length) {
        const up = await uploadFiles(files);
        images = up.files.map((f) => f.key);
      }
      let poll = null;
      if (pollOpen) {
        const q = pollBox.querySelector('[data-poll-question]').value.trim();
        const options = pollBox
          .querySelector('[data-poll-options]')
          .value.split('\n')
          .map((s) => s.trim())
          .filter(Boolean);
        if (q && options.length >= 2) poll = { question: q, options };
        else if (q || options.length) {
          toast('Bình chọn cần câu hỏi và ít nhất 2 lựa chọn.', 'error');
          btnLoading(btn, false);
          return;
        }
      }
      await apiPost('/posts', { content, category: root.querySelector('[data-composer-category]').value, images, poll });
      text.value = '';
      filesInput.value = '';
      preview.innerHTML = '';
      preview.classList.add('hidden');
      pollBox.classList.add('hidden');
      toast('Đã đăng bài viết.', 'success');
      onCreated();
    } catch (err) {
      toastError(err);
      btnLoading(btn, false);
    }
  });
}

export { REACTIONS, CATEGORIES };
