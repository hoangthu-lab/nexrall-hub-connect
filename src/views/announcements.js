import { get, post, patch, del, uploadFiles, fileUrl } from '../api.js';
import {
  esc, emptyHtml, toast, toastError, openModal, closeModal, confirmDialog, timeAgo, fmtDateTime,
  PRIORITY, loadingHtml, btnLoading,
} from '../ui.js';
import { hasRole } from '../state.js';

export const title = 'Announcements';

function myStatus(a) {
  if (a.ack_at) return { label: 'Đã xác nhận đọc', cls: 'badge-green' };
  if (a.read_at) return { label: 'Đã xem — chưa xác nhận', cls: 'badge-important' };
  return { label: 'Chưa xem', cls: 'badge-normal' };
}

export async function render(el, params) {
  const canPublish = hasRole('super_admin', 'comms_admin');
  const view = { priority: 'all', status: 'all', q: '', page: 1 };

  el.innerHTML = `
    <div class="page-head">
      <div>
        <h1>Announcements</h1>
        <p>Kênh thông tin chính thức của HUB — theo dõi và xác nhận đã đọc</p>
      </div>
      ${canPublish ? '<button class="btn btn-primary" id="new-ann"><i class="fa-solid fa-plus"></i> Tạo thông báo</button>' : ''}
    </div>
    ${canPublish
      ? `<div class="alert alert-info mb16"><strong>Phân biệt rõ hai trạng thái:</strong> “Đã xem” được ghi nhận tự động khi nhân viên mở thông báo. “Đã xác nhận đọc” chỉ được ghi nhận khi nhân viên chủ động nhấn nút xác nhận.</div>`
      : ''}
    <div class="filter-bar">
      <div class="search-box" style="flex:1 1 260px">
        <i class="fa-solid fa-magnifying-glass"></i>
        <input id="ann-search" type="search" placeholder="Tìm thông báo…" aria-label="Tìm kiếm thông báo">
      </div>
      <select id="ann-priority" aria-label="Lọc mức độ ưu tiên">
        <option value="all">Tất cả mức độ</option>
        <option value="urgent">Khẩn cấp</option>
        <option value="important">Quan trọng</option>
        <option value="normal">Thông thường</option>
      </select>
      <select id="ann-status" aria-label="Lọc trạng thái">
        <option value="all">Tất cả trạng thái</option>
        <option value="unread">Chưa xem</option>
        <option value="read">Đã xem, chưa xác nhận</option>
        <option value="ack">Đã xác nhận đọc</option>
      </select>
    </div>
    <div id="ann-list" class="stack"></div>
    <div id="ann-more" class="center mt16"></div>`;

  const listEl = el.querySelector('#ann-list');
  const moreEl = el.querySelector('#ann-more');

  if (canPublish) {
    el.querySelector('#new-ann').addEventListener('click', () => openEditor(null, () => load(true)));
  }

  const search = el.querySelector('#ann-search');
  let timer = null;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      view.q = search.value.trim();
      load(true);
    }, 320);
  });
  el.querySelector('#ann-priority').addEventListener('change', (e) => {
    view.priority = e.target.value;
    load(true);
  });
  el.querySelector('#ann-status').addEventListener('change', (e) => {
    view.status = e.target.value;
    load(true);
  });
  listEl.addEventListener('click', (e) => {
    const item = e.target.closest('[data-ann]');
    if (item) openDetail(item.getAttribute('data-ann'), () => load(true));
  });

  async function load(reset) {
    if (reset) {
      view.page = 1;
      listEl.innerHTML = loadingHtml('Đang tải thông báo…');
      moreEl.innerHTML = '';
    }
    try {
      const qs = new URLSearchParams({ page: String(view.page), priority: view.priority, status: view.status, q: view.q });
      const data = await get('/announcements?' + qs.toString());
      const html = data.announcements.map(cardHtml).join('');
      if (reset) listEl.innerHTML = html || emptyHtml('fa-bullhorn', 'Chưa có thông báo nào', 'Thông báo mới sẽ xuất hiện tại đây.');
      else listEl.insertAdjacentHTML('beforeend', html);
      moreEl.innerHTML = data.hasMore ? '<button class="btn" data-more>Tải thêm</button>' : '';
      const more = moreEl.querySelector('[data-more]');
      if (more)
        more.addEventListener('click', () => {
          view.page += 1;
          load(false);
        });
    } catch (e) {
      toastError(e);
      listEl.innerHTML = emptyHtml('fa-triangle-exclamation', 'Không tải được thông báo', e.message);
    }
  }

  await load(true);
  const deepId = params.get('id');
  if (deepId) openDetail(deepId, () => load(true));
}

function cardHtml(a) {
  const pr = PRIORITY[a.priority] || PRIORITY.normal;
  const st = myStatus(a);
  const rate = Number(a.total_recipients) ? Math.round((Number(a.ack_count) / Number(a.total_recipients)) * 100) : 0;
  return `<article class="card" data-ann="${esc(a.id)}" role="button" tabindex="0" style="cursor:pointer">
    <div class="row-between">
      <div style="min-width:0">
        <div class="ann-title">
          ${a.is_pinned ? '<i class="fa-solid fa-thumbtack" style="color:var(--brand-dk)" title="Đã ghim"></i>' : ''}
          <span class="badge ${pr.cls}">${pr.label}</span>
          <span>${esc(a.title)}</span>
        </div>
        <div class="ann-body">${esc(a.body)}</div>
        <div class="muted tiny mt8">${esc(a.author_name || '')} · ${timeAgo(a.published_at)} · ${Number(a.total_recipients)} người nhận</div>
      </div>
      <div class="right nowrap">
        <span class="badge ${st.cls}">${st.label}</span>
        ${rate !== null && Number(a.total_recipients) ? `<div class="muted tiny mt8">${rate}% đã xác nhận</div>` : ''}
      </div>
    </div>
  </article>`;
}

async function openDetail(id, onChanged) {
  let data;
  try {
    data = await get('/announcements/' + encodeURIComponent(id));
  } catch (e) {
    toastError(e);
    return;
  }
  const a = data.announcement;
  const my = data.my;
  const stats = data.stats;
  const pr = PRIORITY[a.priority] || PRIORITY.normal;
  const canPublish = hasRole('super_admin', 'comms_admin');

  const body = `
    <div class="row" style="gap:8px;margin-bottom:10px">
      <span class="badge ${pr.cls}">${pr.label}</span>
      ${a.is_pinned ? '<span class="pin-badge"><i class="fa-solid fa-thumbtack"></i> Ghim</span>' : ''}
      <span class="muted small">${esc(a.author_name || '')} · ${fmtDateTime(a.published_at)}</span>
    </div>
    <div class="prose">${esc(a.body)}</div>
    ${a.attachment_key ? `<p class="mt16"><a class="btn btn-sm" href="${fileUrl(a.attachment_key, a.attachment_name || 'tai-lieu')}"><i class="fa-solid fa-paperclip"></i> ${esc(a.attachment_name || 'Tệp đính kèm')}</a></p>` : ''}
    <hr style="border:0;border-top:1px solid var(--line);margin:16px 0">
    <div class="row-between">
      <div>
        ${
          my
            ? `<div class="muted small">Đã xem: <strong>${my.read_at ? fmtDateTime(my.read_at) : '—'}</strong></div>
               <div class="muted small">Đã xác nhận: <strong>${my.ack_at ? fmtDateTime(my.ack_at) : '—'}</strong></div>`
            : '<div class="muted small">Bạn không nằm trong danh sách người nhận của thông báo này.</div>'
        }
      </div>
      ${
        my && !my.ack_at
          ? `<button class="btn btn-primary" data-ack><i class="fa-solid fa-check"></i> Xác nhận đã đọc</button>`
          : my && my.ack_at
          ? '<span class="badge badge-green"><i class="fa-solid fa-check"></i> Bạn đã xác nhận đọc</span>'
          : ''
      }
    </div>
    ${
      stats && canPublish
        ? `<div class="mt16">
            <h4 style="font-size:14.5px">Thống kê xác nhận</h4>
            <div class="ann-stats mt8">
              <div class="stat"><b>${stats.total}</b><span>Tổng người nhận</span></div>
              <div class="stat"><b>${stats.unread_n}</b><span>Chưa xem</span></div>
              <div class="stat"><b>${stats.read_n}</b><span>Đã xem</span></div>
              <div class="stat"><b>${stats.ack_n}</b><span>Đã xác nhận</span></div>
              <div class="stat"><b>${stats.pending_ack_n}</b><span>Chưa xác nhận</span></div>
              <div class="stat"><b>${stats.ack_rate}%</b><span>Tỷ lệ xác nhận</span></div>
            </div>
            <div class="mt8"><div class="ack-bar"><span style="width:${stats.ack_rate}%"></span></div></div>
            <div class="row mt16" style="gap:8px">
              <button class="btn btn-sm" data-recipients><i class="fa-solid fa-list-check"></i> Danh sách người nhận</button>
              <a class="btn btn-sm" href="/api/announcements/${encodeURIComponent(a.id)}/export"><i class="fa-solid fa-file-excel"></i> Xuất Excel (CSV)</a>
              <button class="btn btn-sm" data-remind><i class="fa-solid fa-bell"></i> Gửi nhắc nhở</button>
            </div>
            <div data-recipients-box class="mt16"></div>
            <div class="mt16">
              <h4 style="font-size:14.5px">Theo phòng ban</h4>
              <div class="table-wrap mt8"><table class="data">
                <thead><tr><th>Phòng ban</th><th>Người nhận</th><th>Đã xem</th><th>Đã xác nhận</th><th>Tỷ lệ</th></tr></thead>
                <tbody>
                  ${(stats.by_department || [])
                    .map(
                      (d) =>
                        `<tr><td>${esc(d.department || '—')}</td><td>${d.total}</td><td>${d.read_n}</td><td>${d.ack_n}</td><td>${d.total ? Math.round((d.ack_n / d.total) * 100) : 0}%</td></tr>`
                    )
                    .join('')}
                </tbody>
              </table></div>
            </div>
          </div>`
        : ''
    }`;

  const { el } = openModal({ title: a.title, body, size: 'modal-lg' });

  const ackBtn = el.querySelector('[data-ack]');
  if (ackBtn)
    ackBtn.addEventListener('click', async () => {
      try {
        await post(`/announcements/${encodeURIComponent(id)}/ack`);
        toast('Đã xác nhận đọc thông báo.', 'success');
        closeModal();
        if (onChanged) onChanged();
      } catch (e) {
        toastError(e);
      }
    });

  const remindBtn = el.querySelector('[data-remind]');
  if (remindBtn)
    remindBtn.addEventListener('click', async () => {
      btnLoading(remindBtn, true, 'Đang gửi…');
      try {
        const r = await post(`/announcements/${encodeURIComponent(id)}/remind`);
        toast(`Đã gửi nhắc nhở tới ${r.reminded} người chưa xác nhận.`, 'success');
      } catch (e) {
        toastError(e);
      }
      btnLoading(remindBtn, false);
    });

  const recBtn = el.querySelector('[data-recipients]');
  if (recBtn)
    recBtn.addEventListener('click', async () => {
      const box = el.querySelector('[data-recipients-box]');
      box.innerHTML = '<p class="muted small">Đang tải…</p>';
      try {
        const { recipients } = await get(`/announcements/${encodeURIComponent(id)}/recipients`);
        box.innerHTML = `<div class="table-wrap"><table class="data">
          <thead><tr><th>Họ tên</th><th>Phòng ban</th><th>Trạng thái</th><th>Thời điểm xem</th><th>Thời điểm xác nhận</th></tr></thead>
          <tbody>${recipients
            .map(
              (r) =>
                `<tr><td>${esc(r.full_name)}<div class="muted tiny">${esc(r.email)}</div></td><td>${esc(r.department || '—')}</td>
                 <td>${r.ack_at ? '<span class="badge badge-green">Đã xác nhận</span>' : r.read_at ? '<span class="badge badge-important">Đã xem</span>' : '<span class="badge badge-normal">Chưa xem</span>'}</td>
                 <td class="small">${r.read_at ? fmtDateTime(r.read_at) : '—'}</td>
                 <td class="small">${r.ack_at ? fmtDateTime(r.ack_at) : '—'}</td></tr>`
            )
            .join('')}</tbody></table></div>`;
      } catch (e) {
        box.innerHTML = `<div class="alert alert-warn">${esc(e.message)}</div>`;
      }
    });

  if (canPublish) {
    const foot = el.querySelector('.modal-foot');
    if (!foot) {
      const div = document.createElement('div');
      div.className = 'modal-foot';
      div.innerHTML = `<button class="btn btn-danger" data-del-xoa>Xóa thông báo</button><button class="btn" data-edit-ann><i class="fa-solid fa-pen"></i> Sửa thông báo</button><button class="btn" data-close>Đóng</button>`;
      el.appendChild(div);
      div.querySelector('[data-close]').addEventListener('click', closeModal);
      div.querySelector('[data-edit-ann]').addEventListener('click', () => {
        closeModal();
        openEditor(a, onChanged);
      });
      div.querySelector('[data-del-xoa]').addEventListener('click', async () => {
        const ok = await confirmDialog('Xóa thông báo này cùng toàn bộ dữ liệu xác nhận?', { okText: 'Xóa', danger: true });
        if (!ok) return;
        try {
          await del('/announcements/' + encodeURIComponent(id));
          toast('Đã xóa thông báo.', 'success');
          closeModal();
          if (onChanged) onChanged();
        } catch (e) {
          toastError(e);
        }
      });
    }
  }
}

async function openEditor(existing, onSaved) {
  const { departments } = await get('/departments');
  const body = `
    <div class="form-grid">
      <label class="field full"><span>Tiêu đề <em>*</em></span><input type="text" data-f-title maxlength="240" value="${esc(existing?.title || '')}" placeholder="Tiêu đề thông báo"></label>
      <label class="field full"><span>Nội dung <em>*</em></span><textarea data-f-body rows="7" placeholder="Nội dung thông báo…">${esc(existing?.body || '')}</textarea></label>
      <label class="field"><span>Mức độ ưu tiên</span>
        <select data-f-priority>
          <option value="urgent">Khẩn cấp</option>
          <option value="important">Quan trọng</option>
          <option value="normal">Thông thường</option>
        </select>
      </label>
      <div class="field"><span>Đối tượng nhận</span>
        <div class="row" style="gap:14px;font-weight:400">
          <label class="row" style="gap:6px"><input type="radio" name="aud" value="all" checked> Toàn bộ nhân viên</label>
          <label class="row" style="gap:6px"><input type="radio" name="aud" value="departments"> Theo phòng ban</label>
        </div>
      </div>
      <div class="field full hidden" data-dept-box>
        <span>Chọn phòng ban</span>
        <div class="row" style="gap:10px;font-weight:400">
          ${departments.map((d) => `<label class="row" style="gap:6px"><input type="checkbox" value="${esc(d.id)}" data-dept> ${esc(d.name)}</label>`).join('')}
        </div>
      </div>
      <label class="field"><span>Tệp đính kèm (tùy chọn)</span><input type="file" data-f-file></label>
      <label class="row" style="gap:8px;font-weight:400;align-items:center"><input type="checkbox" data-f-pin> Ghim thông báo lên đầu</label>
    </div>
    <div class="alert alert-note mt16"><strong>Lưu ý:</strong> Danh sách người nhận được chốt tại thời điểm phát hành. Nhân sự gia nhập hoặc rời HUB sau đó không làm thay đổi lịch sử người nhận.</div>`;

  const { el } = openModal({
    title: existing ? 'Chỉnh sửa thông báo' : 'Tạo thông báo mới',
    body,
    footer: `<button class="btn" data-close>Hủy</button><button class="btn btn-primary" data-save>${existing ? 'Lưu thay đổi' : 'Phát hành thông báo'}</button>`,
    size: 'modal-lg',
  });

  if (existing) {
    el.querySelector('[data-f-priority]').value = existing.priority;
    el.querySelector('[data-f-pin]').checked = !!existing.is_pinned;
  }
  const deptBox = el.querySelector('[data-dept-box]');
  el.querySelectorAll('input[name="aud"]').forEach((r) =>
    r.addEventListener('change', () => {
      deptBox.classList.toggle('hidden', el.querySelector('input[name="aud"]:checked').value !== 'departments');
    })
  );

  el.querySelector('[data-save]').addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    const title = el.querySelector('[data-f-title]').value.trim();
    const content = el.querySelector('[data-f-body]').value.trim();
    if (!title || !content) {
      toast('Vui lòng nhập tiêu đề và nội dung.', 'error');
      return;
    }
    const audience = el.querySelector('input[name="aud"]:checked').value;
    const depts = Array.from(el.querySelectorAll('[data-dept]:checked')).map((c) => c.value);
    if (audience === 'departments' && !depts.length) {
      toast('Vui lòng chọn ít nhất một phòng ban.', 'error');
      return;
    }
    btnLoading(btn, true, 'Đang lưu…');
    try {
      if (existing) {
        await patch('/announcements/' + encodeURIComponent(existing.id), {
          title,
          body: content,
          priority: el.querySelector('[data-f-priority]').value,
          is_pinned: el.querySelector('[data-f-pin]').checked ? 1 : 0,
        });
        toast('Đã cập nhật thông báo.', 'success');
      } else {
        let attachment = null;
        const file = el.querySelector('[data-f-file]').files[0];
        if (file) {
          const up = await uploadFiles([file]);
          attachment = up.files[0];
        }
        const res = await post('/announcements', {
          title,
          body: content,
          priority: el.querySelector('[data-f-priority]').value,
          audience_type: audience,
          departments: depts,
          is_pinned: el.querySelector('[data-f-pin]').checked ? 1 : 0,
          attachment_key: attachment ? attachment.key : null,
          attachment_name: attachment ? attachment.name : null,
        });
        toast(`Đã phát hành thông báo tới ${res.recipients} người nhận.`, 'success');
      }
      closeModal();
      if (onSaved) onSaved();
    } catch (e) {
      toastError(e);
      btnLoading(btn, false);
    }
  });
}
