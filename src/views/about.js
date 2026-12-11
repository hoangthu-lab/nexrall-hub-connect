import { get, put } from '../api.js';
import { esc, emptyHtml, toast, toastError, openModal, closeModal, btnLoading } from '../ui.js';

export const title = 'About V-HUB';

export async function render(el) {
  const data = await get('/about');
  const canEdit = data.canEdit;
  const sectionMap = {};
  data.sections.forEach((s) => {
    sectionMap[s.key] = s;
  });
  const order = ['overview', 'story', 'vision', 'mission', 'values', 'structure', 'areas', 'leadership', 'contact'];

  const sectionHtml = (key) => {
    const s = sectionMap[key] || { key, title: key, body: '' };
    const hasBody = s.body && s.body.trim();
    let extra = '';
    if (key === 'structure') {
      extra = `<div class="grid grid-2 mt16">
        ${data.departments
          .map(
            (d) => `<div class="org-dept">
              <h4>${esc(d.name)}</h4>
              <div class="muted small">${esc(d.description || 'Chưa cập nhật mô tả')}</div>
              <div class="row mt8" style="gap:6px">
                <span class="chip"><i class="fa-solid fa-user-tie"></i> ${esc(d.head_name || 'Chưa cập nhật')}</span>
                <span class="chip"><i class="fa-solid fa-user-group"></i> ${d.member_count} nhân sự</span>
              </div>
            </div>`
          )
          .join('')}
      </div>`;
    }
    if (key === 'areas') {
      extra = `<div class="grid grid-2 mt16">
        ${data.departments
          .map(
            (d) => `<div class="card card-tight">
              <strong style="font-size:14px">${esc(d.name)}</strong>
              <div class="muted small">${esc(d.description || 'Chưa cập nhật mô tả lĩnh vực hoạt động')}</div>
            </div>`
          )
          .join('')}
      </div>`;
    }
    if (key === 'leadership') {
      extra = `<div class="grid grid-3 mt16">
        ${
          data.leadership.length
            ? data.leadership
                .map(
                  (p) => `<div class="card card-tight">
                    <strong style="font-size:14px">${esc(p.full_name)}</strong>
                    <div class="muted small">${esc(p.title || '')}</div>
                  </div>`
                )
                .join('')
            : '<p class="muted small">Chưa cập nhật thông tin ban lãnh đạo.</p>'
        }
      </div>`;
    }
    return `<section class="card" id="about-${esc(key)}">
      <div class="card-head">
        <h3>${esc(s.title || key)}</h3>
        ${canEdit ? `<button class="btn btn-sm" data-edit="${esc(key)}"><i class="fa-solid fa-pen"></i> Cập nhật</button>` : ''}
      </div>
      ${
        hasBody
          ? `<div class="prose">${esc(s.body)}</div>`
          : `<div class="alert alert-note"><i class="fa-regular fa-circle-dot"></i> Nội dung mục này chưa được cung cấp. ${canEdit ? 'Quản trị viên có thể cập nhật nội dung chính thức.' : 'Vui lòng chờ quản trị viên cập nhật thông tin chính thức.'}</div>`
      }
      ${extra}
    </section>`;
  };

  el.innerHTML = `
    <div class="page-head">
      <div>
        <h1>About V-HUB</h1>
        <p>Thông tin chính thức về tổ chức HUB — lịch sử, định hướng, cơ cấu và hoạt động</p>
      </div>
      ${canEdit ? '<span class="chip"><i class="fa-solid fa-pen-to-square"></i> Bạn có quyền cập nhật nội dung</span>' : ''}
    </div>
    <div class="stack">
      ${order.map(sectionHtml).join('')}
    </div>`;

  el.querySelectorAll('[data-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-edit');
      const s = sectionMap[key] || { key, title: key, body: '' };
      const { el: modal } = openModal({
        title: 'Cập nhật nội dung: ' + (s.title || key),
        body: `<label class="field"><span>Nội dung chính thức</span><textarea data-body rows="10" placeholder="Nhập nội dung chính thức do tổ chức cung cấp…">${esc(s.body || '')}</textarea></label>
               <p class="muted tiny mt8">Không tự tạo thông tin chính thức khi chưa được cung cấp. Nội dung để trống sẽ hiển thị dạng placeholder.</p>`,
        footer: `<button class="btn" data-close>Hủy</button><button class="btn btn-primary" data-save>Lưu nội dung</button>`,
        size: 'modal-lg',
      });
      modal.querySelector('[data-save]').addEventListener('click', async (ev) => {
        const value = modal.querySelector('[data-body]').value.trim();
        btnLoading(ev.currentTarget, true, 'Đang lưu…');
        try {
          await put('/about/' + encodeURIComponent(key), { title: s.title || key, body: value });
          toast('Đã cập nhật nội dung giới thiệu.', 'success');
          closeModal();
          render(el);
        } catch (e) {
          toastError(e);
          btnLoading(ev.currentTarget, false);
        }
      });
    });
  });

  if (!data.sections.length) {
    el.querySelector('.stack').innerHTML = emptyHtml('fa-circle-info', 'Chưa có nội dung', 'Quản trị viên chưa cập nhật nội dung giới thiệu.');
  }
}
