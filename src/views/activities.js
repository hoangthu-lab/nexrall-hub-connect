import { get, post, patch, del, uploadFiles } from '../api.js';
import {
  esc, emptyHtml, toast, toastError, openModal, closeModal, confirmDialog,
  fmtDateTime, fmtTime, btnLoading, toLocalInput, fromLocalInput,
} from '../ui.js';
import { eventCardHtml, bindEventCards, eventStatus } from '../components/event.js';

export const title = 'HUB Activities';

export async function render(el, params) {
  let data = await get('/events');

  function paint() {
    el.innerHTML = `
      <div class="page-head">
        <div>
          <h1>HUB Activities</h1>
          <p>Theo dõi sự kiện sắp diễn ra, xem lại sự kiện đã tổ chức và đăng ký tham gia trực tiếp</p>
        </div>
        ${data.canManage ? '<button class="btn btn-primary" id="new-event"><i class="fa-solid fa-plus"></i> Tạo sự kiện</button>' : ''}
      </div>

      <section class="mb16">
        <div class="section-title">
          <h2><i class="fa-solid fa-calendar-days" style="color:var(--brand)"></i> Sự kiện sắp diễn ra</h2>
          <span class="muted small">${data.upcoming.length} sự kiện</span>
        </div>
        ${
          data.upcoming.length
            ? `<div class="event-grid" id="upcoming-grid">${data.upcoming.map(eventCardHtml).join('')}</div>`
            : emptyHtml('fa-calendar-xmark', 'Chưa có sự kiện sắp diễn ra', 'Sự kiện mới sẽ được cập nhật tại đây.')
        }
      </section>

      <section>
        <div class="section-title">
          <h2><i class="fa-solid fa-clock-rotate-left" style="color:var(--muted)"></i> Sự kiện cũ</h2>
          <span class="muted small">${data.past.length} sự kiện</span>
        </div>
        ${
          data.past.length
            ? `<div class="event-grid" id="past-grid">${data.past.map(eventCardHtml).join('')}</div>`
            : emptyHtml('fa-box-archive', 'Chưa có sự kiện nào đã diễn ra', '')
        }
      </section>`;

    if (data.canManage) el.querySelector('#new-event').addEventListener('click', () => openEditor(null));

    ['#upcoming-grid', '#past-grid'].forEach((sel) => {
      const grid = el.querySelector(sel);
      if (!grid) return;
      bindEventCards(grid, {
        onOpen: (id) => openDetail(id),
        onRegister: (id, btn) => register(id, btn),
      });
    });

    const deepId = params.get('id');
    if (deepId && !el.dataset.deepOpened) {
      el.dataset.deepOpened = '1';
      openDetail(deepId);
    }
  }

  async function refresh() {
    data = await get('/events');
    paint();
  }

  async function register(id, btn) {
    btnLoading(btn, true, 'Đang đăng ký…');
    try {
      await post(`/events/${encodeURIComponent(id)}/register`);
      toast('Đăng ký tham gia thành công!', 'success');
      closeModal();
      await refresh();
    } catch (e) {
      toastError(e);
      btnLoading(btn, false);
    }
  }

  async function openDetail(id) {
    let detail;
    try {
      detail = await get('/events/' + encodeURIComponent(id));
    } catch (e) {
      toastError(e);
      return;
    }
    const ev = detail.event;
    const st = eventStatus(ev);
    let action = '';
    if (!ev.past) {
      if (ev.my_registered) action = '<span class="badge badge-green"><i class="fa-solid fa-check"></i> Bạn đã đăng ký</span>';
      else if (ev.registration_open)
        action = `<button class="btn btn-primary" data-register><i class="fa-solid fa-check-to-slot"></i> ĐĂNG KÝ</button>`;
      else action = `<button class="btn" disabled>${ev.is_full ? 'Đã đủ số lượng' : 'HẾT HẠN ĐĂNG KÝ'}</button>`;
    }

    const body = `
      <div class="detail-cover mb16">
        ${ev.image_key ? `<img src="/api/file?key=${encodeURIComponent(ev.image_key)}" alt="Ảnh sự kiện">` : `<div class="cover-fallback">${esc(ev.title)}</div>`}
      </div>
      <div class="row" style="gap:8px;margin-bottom:10px">
        <span class="badge ${st.cls}">${esc(st.label)}</span>
        ${ev.past ? '<span class="badge badge-normal">Sự kiện đã kết thúc</span>' : ''}
      </div>
      <h3 style="margin-top:0">${esc(ev.title)}</h3>
      <div class="prose">${esc(ev.description || 'Chưa có mô tả chi tiết.')}</div>
      <div class="grid grid-2 mt16">
        <div class="card card-tight"><span class="muted tiny">Thời gian tổ chức</span><div>${fmtDateTime(ev.starts_at)}${ev.ends_at ? ' — ' + fmtTime(ev.ends_at) : ''}</div></div>
        <div class="card card-tight"><span class="muted tiny">Địa điểm</span><div>${esc(ev.location || '—')}</div></div>
        <div class="card card-tight"><span class="muted tiny">Đơn vị tổ chức</span><div>${esc(ev.organizer || '—')}</div></div>
        <div class="card card-tight"><span class="muted tiny">Hạn đăng ký</span><div>${ev.registration_deadline ? fmtDateTime(ev.registration_deadline) : 'Theo thời gian tổ chức'}</div></div>
        <div class="card card-tight"><span class="muted tiny">Số lượng tối đa</span><div>${ev.capacity ? esc(String(ev.capacity)) : 'Không giới hạn'}</div></div>
        <div class="card card-tight"><span class="muted tiny">Đã đăng ký</span><div>${ev.reg_count} người</div></div>
      </div>
      <div class="row-between mt16">${action}
        ${detail.canManage ? `<div class="row" style="gap:8px"><button class="btn btn-sm" data-edit><i class="fa-solid fa-pen"></i> Sửa</button><button class="btn btn-sm btn-danger" data-del><i class="fa-solid fa-trash"></i> Xóa</button></div>` : ''}
      </div>
      ${
        detail.registrations
          ? `<div class="mt16"><h4 style="font-size:14.5px">Danh sách người đã đăng ký (${detail.registrations.length})</h4>
              <div class="table-wrap mt8"><table class="data">
                <thead><tr><th>Họ tên</th><th>Phòng ban</th><th>Thời điểm đăng ký</th></tr></thead>
                <tbody>${detail.registrations
                  .map((r) => `<tr><td>${esc(r.full_name)}<div class="muted tiny">${esc(r.email)}</div></td><td>${esc(r.department || '—')}</td><td class="small">${fmtDateTime(r.created_at)}</td></tr>`)
                  .join('')}</tbody>
              </table></div>
            </div>`
          : ''
      }`;

    const { el: modal } = openModal({
      title: 'Chi tiết sự kiện',
      body,
      size: 'modal-lg',
      footer: '<button class="btn" data-close>Đóng</button>',
    });

    const reg = modal.querySelector('[data-register]');
    if (reg) reg.addEventListener('click', () => register(ev.id, reg));

    const editBtn = modal.querySelector('[data-edit]');
    if (editBtn)
      editBtn.addEventListener('click', () => {
        closeModal();
        openEditor(ev);
      });

    const delBtn = modal.querySelector('[data-del]');
    if (delBtn)
      delBtn.addEventListener('click', async () => {
        const ok = await confirmDialog('Xóa sự kiện này cùng toàn bộ đăng ký?', { okText: 'Xóa', danger: true });
        if (!ok) return;
        try {
          await del('/events/' + encodeURIComponent(ev.id));
          toast('Đã xóa sự kiện.', 'success');
          closeModal();
          await refresh();
        } catch (e) {
          toastError(e);
        }
      });
  }

  async function openEditor(ev) {
    const body = `
      <div class="form-grid">
        <label class="field full"><span>Tên sự kiện <em>*</em></span><input type="text" data-e-title maxlength="240" value="${esc(ev?.title || '')}" placeholder="Tên chương trình / hoạt động"></label>
        <label class="field full"><span>Nội dung giới thiệu &amp; mô tả</span><textarea data-e-desc rows="5">${esc(ev?.description || '')}</textarea></label>
        <label class="field"><span>Bắt đầu <em>*</em></span><input type="datetime-local" data-e-start value="${ev ? toLocalInput(ev.starts_at) : ''}"></label>
        <label class="field"><span>Kết thúc</span><input type="datetime-local" data-e-end value="${ev && ev.ends_at ? toLocalInput(ev.ends_at) : ''}"></label>
        <label class="field"><span>Địa điểm</span><input type="text" data-e-loc maxlength="240" value="${esc(ev?.location || '')}"></label>
        <label class="field"><span>Đơn vị / người tổ chức</span><input type="text" data-e-org maxlength="240" value="${esc(ev?.organizer || '')}"></label>
        <label class="field"><span>Hạn đăng ký</span><input type="datetime-local" data-e-deadline value="${ev && ev.registration_deadline ? toLocalInput(ev.registration_deadline) : ''}"></label>
        <label class="field"><span>Số lượng tối đa (để trống = không giới hạn)</span><input type="number" min="0" data-e-cap value="${ev?.capacity || ''}"></label>
        <label class="field full"><span>Hình ảnh đại diện sự kiện</span><input type="file" accept="image/*" data-e-file></label>
      </div>
      <div class="alert alert-note mt16">Trạng thái đăng ký được xác định theo <strong>hạn đăng ký</strong>, không dựa vào ngày tổ chức. Hệ thống tự phân loại sự kiện sắp diễn ra / sự kiện cũ theo thời gian tổ chức.</div>`;

    const { el: modal } = openModal({
      title: ev ? 'Chỉnh sửa sự kiện' : 'Tạo sự kiện mới',
      body,
      size: 'modal-lg',
      footer: `<button class="btn" data-close>Hủy</button><button class="btn btn-primary" data-save>${ev ? 'Lưu thay đổi' : 'Tạo sự kiện'}</button>`,
    });

    modal.querySelector('[data-save]').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const title2 = modal.querySelector('[data-e-title]').value.trim();
      const startsAt = fromLocalInput(modal.querySelector('[data-e-start]').value);
      if (!title2) {
        toast('Vui lòng nhập tên sự kiện.', 'error');
        return;
      }
      if (!startsAt) {
        toast('Vui lòng chọn thời gian tổ chức.', 'error');
        return;
      }
      btnLoading(btn, true, 'Đang lưu…');
      try {
        let imageKey = ev?.image_key || null;
        const file = modal.querySelector('[data-e-file]').files[0];
        if (file) {
          const up = await uploadFiles([file]);
          imageKey = up.files[0].key;
        }
        const payload = {
          title: title2,
          description: modal.querySelector('[data-e-desc]').value,
          image_key: imageKey,
          starts_at: startsAt,
          ends_at: fromLocalInput(modal.querySelector('[data-e-end]').value),
          location: modal.querySelector('[data-e-loc]').value,
          organizer: modal.querySelector('[data-e-org]').value,
          registration_deadline: fromLocalInput(modal.querySelector('[data-e-deadline]').value),
          capacity: modal.querySelector('[data-e-cap]').value || null,
        };
        if (ev) await patch('/events/' + encodeURIComponent(ev.id), payload);
        else await post('/events', payload);
        toast(ev ? 'Đã cập nhật sự kiện.' : 'Đã tạo sự kiện.', 'success');
        closeModal();
        await refresh();
      } catch (err) {
        toastError(err);
        btnLoading(btn, false);
      }
    });
  }

  paint();
}
