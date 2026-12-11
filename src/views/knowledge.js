import { get, post, patch, del, uploadFiles, fileUrl } from '../api.js';
import {
  esc, emptyHtml, toast, toastError, openModal, closeModal, confirmDialog,
  btnLoading, KNOW_CATS, fmtDate, fmtNum,
} from '../ui.js';

export const title = 'HUB Knowledge';

export async function render(el) {
  const view = { q: '', category: 'all', page: 1, canManage: false };

  el.innerHTML = `
    <div class="page-head">
      <div>
        <h1>HUB Knowledge</h1>
        <p>Thư viện tri thức nội bộ — tài liệu, quy trình, biểu mẫu và hướng dẫn sử dụng</p>
      </div>
      <div id="kn-action"></div>
    </div>
    <div class="filter-bar">
      <div class="search-box" style="flex:1 1 260px"><i class="fa-solid fa-magnifying-glass"></i>
        <input id="kn-search" type="search" placeholder="Tìm theo tên hoặc từ khóa…" aria-label="Tìm tài liệu">
      </div>
      <select id="kn-cat" aria-label="Lọc danh mục">
        <option value="all">Tất cả danh mục</option>
        ${Object.entries(KNOW_CATS).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('')}
      </select>
    </div>
    <div id="kn-list" class="grid grid-2"></div>
    <div id="kn-more" class="center mt16"></div>`;

  const listEl = el.querySelector('#kn-list');
  const moreEl = el.querySelector('#kn-more');
  let timer = null;

  el.querySelector('#kn-search').addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      view.q = e.target.value.trim();
      load(true);
    }, 320);
  });
  el.querySelector('#kn-cat').addEventListener('change', (e) => {
    view.category = e.target.value;
    load(true);
  });

  listEl.addEventListener('click', (e) => {
    const card = e.target.closest('[data-doc]');
    if (!card) return;
    const id = card.getAttribute('data-doc');
    if (e.target.closest('[data-act="edit"]')) {
      e.stopPropagation();
      openEditor(card._doc || null);
      return;
    }
    if (e.target.closest('[data-act="delete"]')) {
      e.stopPropagation();
      removeDoc(id);
      return;
    }
    openDoc(id);
  });

  async function load(reset) {
    if (reset) {
      view.page = 1;
      listEl.innerHTML = '<div class="skeleton skeleton-card"></div><div class="skeleton skeleton-card"></div>';
      moreEl.innerHTML = '';
    }
    try {
      const qs = new URLSearchParams({ page: String(view.page), q: view.q, category: view.category });
      const data = await get('/knowledge?' + qs.toString());
      view.canManage = data.canManage;
      el.querySelector('#kn-action').innerHTML = data.canManage
        ? '<button class="btn btn-primary" id="kn-new"><i class="fa-solid fa-plus"></i> Tải lên tài liệu</button>'
        : '';
      const newBtn = el.querySelector('#kn-new');
      if (newBtn) newBtn.addEventListener('click', () => openEditor(null));

      const html = data.docs.map(docCard).join('');
      if (reset) listEl.innerHTML = html || `<div style="grid-column:1/-1">${emptyHtml('fa-book-open', 'Chưa có tài liệu nào', 'Tài liệu nội bộ sẽ được cập nhật tại đây.')}</div>`;
      else listEl.insertAdjacentHTML('beforeend', html);
      data.docs.forEach((d) => {
        const node = listEl.querySelector(`[data-doc="${d.id}"]`);
        if (node) node._doc = d;
      });
      moreEl.innerHTML = data.hasMore ? '<button class="btn" data-more>Tải thêm tài liệu</button>' : '';
      const more = moreEl.querySelector('[data-more]');
      if (more)
        more.addEventListener('click', () => {
          view.page += 1;
          load(false);
        });
    } catch (e) {
      toastError(e);
      listEl.innerHTML = `<div style="grid-column:1/-1">${emptyHtml('fa-triangle-exclamation', 'Không tải được thư viện', e.message)}</div>`;
    }
  }

  function docCard(d) {
    const icons = { handbook: 'fa-book', policies: 'fa-scale-balanced', workflows: 'fa-diagram-successor', forms: 'fa-file-lines', training: 'fa-graduation-cap', tools: 'fa-screwdriver-wrench', faq: 'fa-circle-question' };
    return `<div class="doc-card" data-doc="${esc(d.id)}" role="button" tabindex="0" style="cursor:pointer">
      <div class="doc-icon"><i class="fa-solid ${icons[d.category] || 'fa-file'}"></i></div>
      <div style="flex:1 1 auto;min-width:0">
        <h4>${esc(d.title)}</h4>
        <div class="muted small">${esc(d.description || 'Không có mô tả')}</div>
        <div class="row mt8" style="gap:6px">
          <span class="chip">${esc(KNOW_CATS[d.category] || d.category)}</span>
          ${d.file_key ? '<span class="chip"><i class="fa-solid fa-paperclip"></i> Tệp đính kèm</span>' : ''}
          ${d.external_url ? '<span class="chip"><i class="fa-solid fa-link"></i> Liên kết</span>' : ''}
          <span class="muted tiny">${fmtNum(d.view_count)} lượt xem · ${fmtNum(d.download_count)} lượt tải</span>
        </div>
      </div>
      <div class="row" style="gap:4px;align-items:flex-start">
        ${view.canManage ? `<button class="icon-btn" data-act="edit" title="Sửa" aria-label="Sửa"><i class="fa-solid fa-pen"></i></button>
        <button class="icon-btn" data-act="delete" title="Xóa" aria-label="Xóa"><i class="fa-solid fa-trash"></i></button>` : ''}
      </div>
    </div>`;
  }

  async function openDoc(id) {
    try {
      await post(`/knowledge/${encodeURIComponent(id)}/view`);
      const { doc, canManage } = await get('/knowledge/' + encodeURIComponent(id));
      openModal({
        title: doc.title,
        size: 'modal-lg',
        body: `
          <div class="row" style="gap:6px;margin-bottom:12px">
            <span class="chip">${esc(KNOW_CATS[doc.category] || doc.category)}</span>
            <span class="muted tiny">${esc(doc.author_name || '')} · ${fmtDate(doc.created_at)}</span>
            <span class="chip"><i class="fa-solid fa-eye"></i> ${fmtNum(doc.view_count)}</span>
            <span class="chip"><i class="fa-solid fa-download"></i> ${fmtNum(doc.download_count)}</span>
          </div>
          ${doc.description ? `<p class="muted">${esc(doc.description)}</p>` : ''}
          <div class="prose">${esc(doc.body || '')}</div>
          ${!doc.body && !doc.file_key && !doc.external_url ? '<div class="alert alert-note">Tài liệu chưa có nội dung đính kèm.</div>' : ''}
          <div class="row mt16" style="gap:8px">
            <a class="btn btn-primary btn-sm" href="/api/knowledge/${encodeURIComponent(doc.id)}/download"><i class="fa-solid fa-download"></i> Tải xuống</a>
            ${doc.file_key ? `<a class="btn btn-sm" href="${fileUrl(doc.file_key)}" target="_blank" rel="noopener"><i class="fa-solid fa-eye"></i> Xem trước tệp</a>` : ''}
            ${canManage ? `<button class="btn btn-sm" data-edit-doc><i class="fa-solid fa-pen"></i> Chỉnh sửa thông tin</button>` : ''}
          </div>`,
        footer: '<button class="btn" data-close>Đóng</button>',
      });
      const editBtn = document.querySelector('[data-edit-doc]');
      if (editBtn)
        editBtn.addEventListener('click', () => {
          closeModal();
          openEditor(doc);
        });
    } catch (e) {
      toastError(e);
    }
  }

  async function removeDoc(id) {
    const ok = await confirmDialog('Xóa tài liệu này khỏi thư viện?', { okText: 'Xóa', danger: true });
    if (!ok) return;
    try {
      await del('/knowledge/' + encodeURIComponent(id));
      toast('Đã xóa tài liệu.', 'success');
      await load(true);
    } catch (e) {
      toastError(e);
    }
  }

  async function openEditor(doc) {
    openModal({
      title: doc ? 'Chỉnh sửa tài liệu' : 'Tải lên tài liệu mới',
      size: 'modal-lg',
      body: `
        <div class="form-grid">
          <label class="field full"><span>Tên tài liệu <em>*</em></span><input type="text" data-d-title maxlength="240" value="${esc(doc?.title || '')}"></label>
          <label class="field"><span>Danh mục</span>
            <select data-d-cat>${Object.entries(KNOW_CATS).map(([k, v]) => `<option value="${k}" ${doc?.category === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
          </label>
          <label class="field"><span>Liên kết ngoài (tùy chọn)</span><input type="text" data-d-url value="${esc(doc?.external_url || '')}" placeholder="https://…"></label>
          <label class="field full"><span>Mô tả ngắn</span><input type="text" data-d-desc maxlength="1000" value="${esc(doc?.description || '')}"></label>
          <label class="field full"><span>Nội dung tài liệu (văn bản)</span><textarea data-d-body rows="6">${esc(doc?.body || '')}</textarea></label>
          <label class="field full"><span>Tệp đính kèm</span><input type="file" data-d-file></label>
        </div>
        ${doc ? '' : '<div class="alert alert-note mt16">Có thể cung cấp nội dung văn bản, tệp đính kèm hoặc liên kết ngoài.</div>'}`,
      footer: `<button class="btn" data-close>Hủy</button><button class="btn btn-primary" data-save>${doc ? 'Lưu thay đổi' : 'Đăng tài liệu'}</button>`,
    });
    const modal = document.querySelector('.modal');
    modal.querySelector('[data-save]').addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      const title2 = modal.querySelector('[data-d-title]').value.trim();
      if (!title2) {
        toast('Vui lòng nhập tên tài liệu.', 'error');
        return;
      }
      btnLoading(btn, true, 'Đang lưu…');
      try {
        const payload = {
          title: title2,
          category: modal.querySelector('[data-d-cat]').value,
          description: modal.querySelector('[data-d-desc]').value,
          body: modal.querySelector('[data-d-body]').value,
          external_url: modal.querySelector('[data-d-url]').value.trim() || null,
        };
        if (doc) {
          await patch('/knowledge/' + encodeURIComponent(doc.id), payload);
          toast('Đã cập nhật tài liệu.', 'success');
        } else {
          const file = modal.querySelector('[data-d-file]').files[0];
          if (file) {
            const up = await uploadFiles([file]);
            payload.file_key = up.files[0].key;
            payload.file_name = up.files[0].name;
            payload.file_type = up.files[0].type;
            payload.file_size = up.files[0].size;
          }
          await post('/knowledge', payload);
          toast('Đã đăng tài liệu.', 'success');
        }
        closeModal();
        await load(true);
      } catch (e) {
        toastError(e);
        btnLoading(btn, false);
      }
    });
  }

  await load(true);
}
