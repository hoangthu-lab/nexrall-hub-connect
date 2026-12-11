import { get, post, del } from '../api.js';
import {
  esc, avatarHtml, timeAgo, toast, toastError, openModal, confirmDialog, emptyHtml,
  VOICE_CATS, btnLoading, fmtNum,
} from '../ui.js';
import { state, isAdmin } from '../state.js';

export const title = 'HUB Voice';

const COLORS = ['yellow', 'pink', 'blue', 'green', 'orange', 'purple'];
const REACTS = [
  { t: 'like', i: '👍', label: 'Like' },
  { t: 'love', i: '❤️', label: 'Love' },
  { t: 'celebrate', i: '🎉', label: 'Celebrate' },
  { t: 'support', i: '🤝', label: 'Support' },
];

/* Anonymous notes store NO server-side link to the author. Ownership is proven by a
   random per-note key that only the author's browser keeps (localStorage). The server
   itself can never map an anonymous note back to a person. */
const KEY_STORE = 'hub_voice_note_keys';
function keyMap() {
  try {
    return JSON.parse(localStorage.getItem(KEY_STORE) || '{}');
  } catch (e) {
    return {};
  }
}
function saveKey(id, key) {
  const map = keyMap();
  map[id] = key;
  localStorage.setItem(KEY_STORE, JSON.stringify(map));
}
function noteKey(id) {
  return keyMap()[id] || '';
}
function ownedParam() {
  return Object.entries(keyMap())
    .map(([id, k]) => id + '.' + k)
    .join(',');
}

export async function render(el) {
  const view = { category: 'all', q: '', days: 0, mine: false, interacted: false };

  el.innerHTML = `
    <div class="page-head">
      <div>
        <h1>HUB Voice</h1>
        <p>Không gian tự do chia sẻ suy nghĩ, góp ý, ý tưởng và lời cảm ơn — dán lên bảng ghi chú</p>
      </div>
      <div class="row" style="gap:8px">
        ${isAdmin() ? '<button class="btn" id="voice-report"><i class="fa-solid fa-chart-pie"></i> Báo cáo HUB Voice</button>' : ''}
      </div>
    </div>

    <section class="card mb16">
      <div class="card-head"><h3><i class="fa-solid fa-note-sticky" style="color:var(--brand)"></i> Dán một ghi chú mới</h3></div>
      <div class="split" style="grid-template-columns:minmax(0,1.4fr) minmax(0,1fr)">
        <div class="stack" style="gap:10px">
          <label class="field"><span>Nội dung ghi chú</span>
            <textarea data-v-text rows="4" maxlength="1200" placeholder="Bạn muốn chia sẻ điều gì với HUB?"></textarea>
          </label>
          <div class="row" style="gap:16px">
            <label class="field" style="flex:1 1 180px"><span>Danh mục</span>
              <select data-v-cat>
                ${Object.entries(VOICE_CATS).map(([k, v]) => `<option value="${k}">${v.label} — ${v.desc}</option>`).join('')}
              </select>
            </label>
            <div class="field"><span>Màu ghi chú</span>
              <div class="color-picker">
                ${COLORS.map((c, i) => `<button type="button" class="color-dot note-${c} ${i === 0 ? 'sel' : ''}" data-color="${c}" aria-label="Màu ${c}"></button>`).join('')}
              </div>
            </div>
          </div>
          <div class="field"><span>Chế độ hiển thị danh tính</span>
            <div class="row" style="gap:16px;font-weight:400">
              <label class="row" style="gap:6px"><input type="radio" name="v-ident" value="public" checked> Công khai danh tính</label>
              <label class="row" style="gap:6px"><input type="radio" name="v-ident" value="anon"> Đăng ẩn danh</label>
            </div>
          </div>
          <div class="row-between">
            <span class="muted tiny"><i class="fa-solid fa-shield-halved"></i> Ghi chú ẩn danh không lưu bất kỳ liên kết nào tới người đăng — kể cả Super Admin cũng không thể truy xuất danh tính.</span>
            <button class="btn btn-primary" data-post-note><i class="fa-solid fa-thumbtack"></i> DÁN LÊN BẢNG</button>
          </div>
        </div>
        <div>
          <div class="field"><span>Xem trước</span></div>
          <div class="note-preview note-yellow" data-preview>
            <div class="note-cat">Sharing</div>
            <div class="note-content" data-preview-text>Nội dung ghi chú của bạn sẽ hiển thị tại đây…</div>
            <div class="note-meta" data-preview-author>${esc(state.user.full_name)} · công khai danh tính</div>
          </div>
        </div>
      </div>
    </section>

    <div class="filter-bar">
      <button class="chip chip-btn active" data-cat="all">All Notes</button>
      ${Object.entries(VOICE_CATS).map(([k, v]) => `<button class="chip chip-btn" data-cat="${k}">${v.label}</button>`).join('')}
      <div class="search-box" style="flex:1 1 200px"><i class="fa-solid fa-magnifying-glass"></i>
        <input id="voice-search" type="search" placeholder="Tìm nội dung ghi chú…" aria-label="Tìm ghi chú">
      </div>
      <select id="voice-days" aria-label="Lọc theo thời gian">
        <option value="0">Mọi thời gian</option>
        <option value="7">7 ngày gần nhất</option>
        <option value="30">30 ngày gần nhất</option>
        <option value="90">90 ngày gần nhất</option>
      </select>
      <button class="chip chip-btn" data-mine="1">My Notes</button>
      <button class="chip chip-btn" data-interacted="1">My Interactions</button>
    </div>

    <div id="voice-board" class="voice-board"></div>`;

  const board = el.querySelector('#voice-board');
  const previewEl = el.querySelector('[data-preview]');
  const previewText = el.querySelector('[data-preview-text]');
  const previewAuthor = el.querySelector('[data-preview-author]');
  const textArea = el.querySelector('[data-v-text]');
  const catSel = el.querySelector('[data-v-cat]');
  let selectedColor = 'yellow';

  function syncPreview() {
    previewEl.className = 'note-preview note-' + selectedColor;
    previewText.textContent = textArea.value.trim() || 'Nội dung ghi chú của bạn sẽ hiển thị tại đây…';
    const anon = el.querySelector('input[name="v-ident"]:checked').value === 'anon';
    previewEl.querySelector('.note-cat').textContent = VOICE_CATS[catSel.value]?.label || catSel.value;
    previewAuthor.innerHTML = anon
      ? '<i class="fa-solid fa-user-secret"></i> Ẩn danh'
      : esc(state.user.full_name) + ' · công khai danh tính';
  }
  textArea.addEventListener('input', syncPreview);
  catSel.addEventListener('change', syncPreview);
  el.querySelectorAll('input[name="v-ident"]').forEach((r) => r.addEventListener('change', syncPreview));
  el.querySelectorAll('[data-color]').forEach((btn) =>
    btn.addEventListener('click', () => {
      selectedColor = btn.getAttribute('data-color');
      el.querySelectorAll('[data-color]').forEach((b) => b.classList.toggle('sel', b === btn));
      syncPreview();
    })
  );
  syncPreview();

  el.querySelector('[data-post-note]').addEventListener('click', async (ev) => {
    const content = textArea.value.trim();
    if (!content) {
      toast('Vui lòng nhập nội dung ghi chú.', 'error');
      return;
    }
    const btn = ev.currentTarget;
    btnLoading(btn, true, 'Đang dán…');
    try {
      const anon = el.querySelector('input[name="v-ident"]:checked').value === 'anon';
      const res = await post('/voice', { content, category: catSel.value, color: selectedColor, is_anonymous: anon });
      if (anon && res.anonKey) saveKey(res.id, res.anonKey);
      textArea.value = '';
      syncPreview();
      toast('Đã dán ghi chú lên bảng.', 'success');
      await load();
    } catch (e) {
      toastError(e);
    }
    btnLoading(btn, false);
  });

  let timer = null;
  el.querySelector('#voice-search').addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      view.q = e.target.value.trim();
      load();
    }, 320);
  });
  el.querySelector('#voice-days').addEventListener('change', (e) => {
    view.days = Number(e.target.value) || 0;
    load();
  });
  el.querySelectorAll('[data-cat]').forEach((b) =>
    b.addEventListener('click', () => {
      view.category = b.getAttribute('data-cat');
      view.mine = false;
      view.interacted = false;
      el.querySelectorAll('[data-cat]').forEach((x) => x.classList.toggle('active', x === b));
      el.querySelector('[data-mine]').classList.remove('active');
      el.querySelector('[data-interacted]').classList.remove('active');
      load();
    })
  );
  el.querySelector('[data-mine]').addEventListener('click', (ev) => {
    view.mine = !view.mine;
    view.interacted = false;
    ev.currentTarget.classList.toggle('active', view.mine);
    el.querySelector('[data-interacted]').classList.remove('active');
    load();
  });
  el.querySelector('[data-interacted]').addEventListener('click', (ev) => {
    view.interacted = !view.interacted;
    view.mine = false;
    ev.currentTarget.classList.toggle('active', view.interacted);
    el.querySelector('[data-mine]').classList.remove('active');
    load();
  });

  const reportBtn = el.querySelector('#voice-report');
  if (reportBtn) reportBtn.addEventListener('click', openReport);

  board.addEventListener('click', async (e) => {
    const noteEl = e.target.closest('[data-note]');
    const act = e.target.closest('[data-act]');
    if (!noteEl || !act) return;
    const id = noteEl.getAttribute('data-note');
    const action = act.getAttribute('data-act');
    try {
      if (action === 'react') {
        await post(`/voice/${id}/react`, { type: act.getAttribute('data-type') });
        await load();
      } else if (action === 'replies') {
        openReplies(id);
      } else if (action === 'delete') {
        const ok = await confirmDialog('Xóa ghi chú này khỏi bảng?', { okText: 'Xóa', danger: true });
        if (!ok) return;
        await del(`/voice/${id}?key=${encodeURIComponent(noteKey(id))}`);
        toast('Đã xóa ghi chú.', 'success');
        await load();
      }
    } catch (err) {
      toastError(err);
    }
  });

  async function load() {
    board.innerHTML = '<div class="skeleton skeleton-card" style="grid-column:1/-1"></div>';
    try {
      const qs = new URLSearchParams({
        category: view.category,
        q: view.q,
        days: String(view.days),
        owned: ownedParam(),
      });
      if (view.mine) qs.set('mine', '1');
      if (view.interacted) qs.set('interacted', '1');
      const data = await get('/voice?' + qs.toString());
      board.innerHTML = data.notes.length
        ? data.notes.map(noteHtml).join('')
        : `<div style="grid-column:1/-1">${emptyHtml('fa-note-sticky', 'Chưa có ghi chú nào', 'Hãy là người đầu tiên dán một ghi chú lên bảng.')}</div>`;
    } catch (e) {
      toastError(e);
      board.innerHTML = `<div style="grid-column:1/-1">${emptyHtml('fa-triangle-exclamation', 'Không tải được bảng ghi chú', e.message)}</div>`;
    }
  }

  function noteHtml(n) {
    const cat = VOICE_CATS[n.category] || { label: n.category };
    return `<div class="note note-${esc(n.color)}" data-note="${esc(n.id)}">
      <div class="note-cat">${esc(cat.label)}</div>
      <div class="note-content">${esc(n.content)}</div>
      <div class="note-meta">
        ${
          n.is_anonymous
            ? '<i class="fa-solid fa-user-secret"></i> Ẩn danh'
            : avatarHtml(n.author, 20) + ' <span>' + esc(n.author ? n.author.full_name : '') + '</span>'
        }
        · ${timeAgo(n.created_at)}
      </div>
      <div class="note-foot">
        ${REACTS.map(
          (r) =>
            `<button class="note-react ${n.my_reaction === r.t ? 'mine' : ''}" data-act="react" data-type="${r.t}" title="${r.label}" aria-label="${r.label}">${r.i} ${n.reactions[r.t] || 0}</button>`
        ).join('')}
        <button class="note-react" data-act="replies" aria-label="Phản hồi"><i class="fa-regular fa-comment"></i> ${n.reply_count || 0}</button>
        ${n.is_mine ? '<button class="note-react" data-act="delete" aria-label="Xóa ghi chú"><i class="fa-solid fa-trash"></i></button>' : ''}
      </div>
    </div>`;
  }

  async function openReplies(id) {
    const key = noteKey(id);
    const { el: modal } = openModal({
      title: 'Phản hồi ghi chú',
      body: '<p class="muted small">Đang tải…</p>',
      footer: `<button class="btn" data-close>Đóng</button>`,
      size: 'modal-lg',
    });
    const bodyEl = modal.querySelector('.modal-body');

    async function paint() {
      const data = await get(`/voice/${id}/replies?key=${encodeURIComponent(key)}`);
      bodyEl.innerHTML = `
        <div class="stack" style="gap:10px">
          ${
            data.replies.length
              ? data.replies
                  .map(
                    (r) => `<div class="comment">
                      ${avatarHtml(r.author, 34)}
                      <div style="flex:1 1 auto">
                        <div class="comment-body">
                          <div style="font-weight:700;font-size:13px">
                            ${esc(r.author.full_name)}
                            ${r.is_private ? '<span class="badge badge-blue" style="margin-left:6px">Riêng tư</span>' : '<span class="chip" style="margin-left:6px">Công khai</span>'}
                            <span class="muted tiny" style="font-weight:400">· ${timeAgo(r.created_at)}</span>
                          </div>
                          <div>${esc(r.content)}</div>
                        </div>
                      </div>
                    </div>`
                  )
                  .join('')
              : '<p class="muted small">Chưa có phản hồi nào.</p>'
          }
        </div>
        <hr style="border:0;border-top:1px solid var(--line);margin:14px 0">
        <label class="field"><span>Viết phản hồi</span><textarea data-r-text rows="3" placeholder="Nội dung phản hồi…"></textarea></label>
        <div class="row-between mt8">
          <span class="muted tiny">
            <i class="fa-solid fa-lock"></i> Phản hồi riêng tư chỉ người tạo ghi chú và bạn nhìn thấy.
            ${data.is_owner ? '' : '<br><i class="fa-solid fa-circle-info"></i> Ghi chú ẩn danh: nếu bạn không phải người tạo, phản hồi riêng tư sẽ không tới được tác giả.'}
          </span>
          <div class="row" style="gap:8px">
            <button class="btn btn-sm" data-send-private><i class="fa-solid fa-lock"></i> Gửi riêng tư</button>
            <button class="btn btn-sm btn-primary" data-send-public><i class="fa-solid fa-globe"></i> Gửi công khai</button>
          </div>
        </div>`;

      bodyEl.querySelector('[data-send-public]').addEventListener('click', (e) => send(e.currentTarget, false));
      bodyEl.querySelector('[data-send-private]').addEventListener('click', (e) => send(e.currentTarget, true));

      async function send(btn, isPrivate) {
        const text = bodyEl.querySelector('[data-r-text]').value.trim();
        if (!text) {
          toast('Vui lòng nhập nội dung phản hồi.', 'error');
          return;
        }
        btnLoading(btn, true, 'Đang gửi…');
        try {
          await post(`/voice/${id}/replies`, { content: text, is_private: isPrivate });
          toast(isPrivate ? 'Đã gửi phản hồi riêng tư.' : 'Đã gửi phản hồi công khai.', 'success');
          await paint();
          await load();
        } catch (e) {
          toastError(e);
          btnLoading(btn, false);
        }
      }
    }

    try {
      await paint();
    } catch (e) {
      bodyEl.innerHTML = `<div class="alert alert-warn">${esc(e.message)}</div>`;
    }
  }

  async function openReport() {
    try {
      const data = await get('/voice/report');
      const cats = data.by_category || [];
      openModal({
        title: 'Báo cáo HUB Voice',
        size: 'modal-lg',
        body: `
          <div class="stat-cards">
            <div class="stat-card"><b>${fmtNum(data.total_notes)}</b><span>Tổng số ghi chú</span></div>
            <div class="stat-card"><b>${fmtNum(data.reactions)}</b><span>Lượt tương tác</span></div>
            <div class="stat-card"><b>${fmtNum(data.public_replies)}</b><span>Phản hồi công khai</span></div>
            <div class="stat-card"><b>${fmtNum(data.private_replies)}</b><span>Phản hồi riêng tư</span></div>
          </div>
          <h4 class="mt16" style="font-size:14.5px">Ghi chú theo danh mục</h4>
          <div class="table-wrap mt8"><table class="data">
            <thead><tr><th>Danh mục</th><th>Số lượng</th></tr></thead>
            <tbody>${cats.map((c) => `<tr><td>${esc(VOICE_CATS[c.category]?.label || c.category)}</td><td>${fmtNum(c.n)}</td></tr>`).join('') || '<tr><td colspan="2" class="muted">Chưa có dữ liệu</td></tr>'}</tbody>
          </table></div>
          <div class="alert alert-note mt16"><i class="fa-solid fa-shield-halved"></i> Báo cáo chỉ sử dụng dữ liệu tổng hợp, tuyệt đối không hiển thị danh tính người đăng ẩn danh dưới bất kỳ hình thức nào.</div>`,
        footer: '<button class="btn" data-close>Đóng</button>',
      });
    } catch (e) {
      toastError(e);
    }
  }

  await load();
}
