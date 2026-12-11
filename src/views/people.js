import { get } from '../api.js';
import { esc, avatarHtml, emptyHtml, loadingHtml, toastError, openModal, fmtDate, timeAgo, fmtNum } from '../ui.js';

export const title = 'HUB People';

const TABS = [
  { key: 'directory', label: 'Employee Directory', icon: 'fa-address-book' },
  { key: 'departments', label: 'Departments', icon: 'fa-sitemap' },
  { key: 'org', label: 'Organization Chart', icon: 'fa-diagram-project' },
  { key: 'new', label: 'New Members', icon: 'fa-user-plus' },
  { key: 'birthdays', label: 'Birthdays', icon: 'fa-cake-candles' },
];

export async function render(el, params) {
  const view = { tab: params.get('tab') || 'directory', q: '', dept: '', page: 1, hasMore: false };

  el.innerHTML = `
    <div class="page-head">
      <div>
        <h1>HUB People</h1>
        <p>Danh bạ nhân sự nội bộ — tìm kiếm và kết nối với đồng nghiệp trong tổ chức</p>
      </div>
    </div>
    <div class="filter-bar">
      ${TABS.map((t) => `<button class="chip chip-btn ${view.tab === t.key ? 'active' : ''}" data-tab="${t.key}"><i class="fa-solid ${t.icon}"></i> ${t.label}</button>`).join('')}
    </div>
    <div id="people-body"></div>`;

  const bodyEl = el.querySelector('#people-body');

  el.querySelectorAll('[data-tab]').forEach((btn) =>
    btn.addEventListener('click', () => {
      view.tab = btn.getAttribute('data-tab');
      el.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b === btn));
      renderTab();
    })
  );

  const { departments } = await get('/departments');

  async function renderTab() {
    bodyEl.innerHTML = loadingHtml();
    try {
      if (view.tab === 'directory') {
        bodyEl.innerHTML = `
          <div class="filter-bar">
            <div class="search-box" style="flex:1 1 260px"><i class="fa-solid fa-magnifying-glass"></i>
              <input id="ppl-search" type="search" placeholder="Tìm theo tên, chức vụ hoặc phòng ban…" value="${esc(view.q)}" aria-label="Tìm nhân viên">
            </div>
            <select id="ppl-dept" aria-label="Lọc phòng ban">
              <option value="">Tất cả phòng ban</option>
              ${departments.map((d) => `<option value="${esc(d.id)}" ${view.dept === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}
            </select>
          </div>
          <div id="ppl-grid" class="grid grid-3"></div>
          <div id="ppl-more" class="center mt16"></div>`;
        const grid = bodyEl.querySelector('#ppl-grid');
        const moreEl = bodyEl.querySelector('#ppl-more');
        const search = bodyEl.querySelector('#ppl-search');
        let timer = null;
        search.addEventListener('input', () => {
          clearTimeout(timer);
          timer = setTimeout(() => {
            view.q = search.value.trim();
            loadPeople(true);
          }, 320);
        });
        bodyEl.querySelector('#ppl-dept').addEventListener('change', (e) => {
          view.dept = e.target.value;
          loadPeople(true);
        });
        grid.addEventListener('click', (e) => {
          const card = e.target.closest('[data-person]');
          if (card) openPerson(card.getAttribute('data-person'));
        });

        async function loadPeople(reset) {
          if (reset) {
            view.page = 1;
            grid.innerHTML = '<div class="skeleton skeleton-card"></div><div class="skeleton skeleton-card"></div><div class="skeleton skeleton-card"></div>';
            moreEl.innerHTML = '';
          }
          const qs = new URLSearchParams({ page: String(view.page), q: view.q, department: view.dept });
          const data = await get('/people?' + qs.toString());
          const html = data.people
            .map(
              (p) => `<div class="person-card" data-person="${esc(p.id)}" role="button" tabindex="0" style="cursor:pointer">
                ${avatarHtml(p, 46)}
                <div style="min-width:0">
                  <div class="nm">${esc(p.full_name)}</div>
                  <div class="ti">${esc(p.title || 'Chưa cập nhật chức vụ')}</div>
                  <div class="ti">${esc(p.department || '')}</div>
                </div>
              </div>`
            )
            .join('');
          if (reset) grid.innerHTML = html || emptyHtml('fa-user-slash', 'Không tìm thấy nhân viên', 'Thử từ khóa khác.');
          else grid.insertAdjacentHTML('beforeend', html);
          moreEl.innerHTML = data.hasMore ? '<button class="btn" data-more>Tải thêm</button>' : '';
          const more = moreEl.querySelector('[data-more]');
          if (more)
            more.addEventListener('click', () => {
              view.page += 1;
              loadPeople(false);
            });
        }
        await loadPeople(true);
        return;
      }

      if (view.tab === 'departments') {
        bodyEl.innerHTML = `<div class="grid grid-2">${departments
          .map(
            (d) => `<div class="org-dept">
              <div class="row-between"><h4>${esc(d.name)}</h4><span class="chip">${d.member_count} nhân sự</span></div>
              <div class="muted small">${esc(d.description || 'Chưa cập nhật mô tả')}</div>
              <div class="row mt8"><span class="chip"><i class="fa-solid fa-user-tie"></i> Trưởng đơn vị: ${esc(d.head_name || 'Chưa cập nhật')}</span></div>
            </div>`
          )
          .join('')}</div>`;
        return;
      }

      if (view.tab === 'org') {
        const data = await get('/org-chart');
        bodyEl.innerHTML = `<div class="alert alert-note mb16">Sơ đồ cơ cấu tổ chức và mối quan hệ giữa các đơn vị trong HUB.</div>
          <div class="stack">${data.departments
            .map(
              (d) => `<div class="org-dept">
                <div class="row-between"><h4>${esc(d.name)}</h4><span class="chip">${d.members.length} nhân sự</span></div>
                <div class="muted small">Trưởng đơn vị: ${esc(d.head_name || 'Chưa cập nhật')}</div>
                <div class="org-members">
                  ${d.members.map((m) => `<span class="chip" data-person-chip="${esc(m.id)}">${esc(m.full_name)}${m.title ? ' · ' + esc(m.title) : ''}</span>`).join('') || '<span class="muted small">Chưa có nhân sự</span>'}
                </div>
              </div>`
            )
            .join('')}</div>`;
        bodyEl.querySelectorAll('[data-person-chip]').forEach((chip) =>
          chip.addEventListener('click', () => openPerson(chip.getAttribute('data-person-chip')))
        );
        return;
      }

      if (view.tab === 'new') {
        const data = await get('/people/new?limit=12');
        bodyEl.innerHTML = `<div class="grid grid-3">${data.people
          .map(
            (p) => `<div class="person-card" data-person="${esc(p.id)}" role="button" tabindex="0" style="cursor:pointer">
              ${avatarHtml(p, 46)}
              <div><div class="nm">${esc(p.full_name)}</div>
              <div class="ti">${esc(p.title || '')}</div>
              <div class="ti">${esc(p.department || '')} · ${p.joined_at ? 'từ ' + fmtDate(p.joined_at) : ''}</div></div>
            </div>`
          )
          .join('') || emptyHtml('fa-user-plus', 'Chưa có nhân sự mới', '')}</div>`;
        bodyEl.querySelectorAll('[data-person]').forEach((c) =>
          c.addEventListener('click', () => openPerson(c.getAttribute('data-person')))
        );
        return;
      }

      if (view.tab === 'birthdays') {
        const month = new Date().getMonth() + 1;
        const data = await get('/people/birthdays?month=' + month);
        bodyEl.innerHTML = `
          <div class="alert alert-note mb16">Sinh nhật trong tháng ${month} — gửi lời chúc tới đồng nghiệp của bạn.</div>
          <div class="grid grid-3">${data.people
            .map(
              (p) => `<div class="person-card" data-person="${esc(p.id)}" role="button" tabindex="0" style="cursor:pointer">
                ${avatarHtml(p, 46)}
                <div><div class="nm">${esc(p.full_name)}</div>
                <div class="ti">${esc(p.department || '')}</div>
                <div class="ti"><i class="fa-solid fa-cake-candles"></i> ${esc((p.birthday || '').replace('-', '/'))}</div></div>
              </div>`
            )
            .join('') || emptyHtml('fa-cake-candles', 'Không có sinh nhật trong tháng này', '')}</div>`;
        bodyEl.querySelectorAll('[data-person]').forEach((c) =>
          c.addEventListener('click', () => openPerson(c.getAttribute('data-person')))
        );
        return;
      }
    } catch (e) {
      toastError(e);
      bodyEl.innerHTML = emptyHtml('fa-triangle-exclamation', 'Không tải được dữ liệu', e.message);
    }
  }

  async function openPerson(id) {
    try {
      const data = await get('/people/' + encodeURIComponent(id));
      const p = data.person;
      const body = `
        <div class="row" style="gap:14px;align-items:flex-start">
          ${avatarHtml(p, 66)}
          <div>
            <h3 style="margin:0">${esc(p.full_name)}</h3>
            <div class="muted small">${esc(p.title || 'Chưa cập nhật chức vụ')}</div>
            <div class="muted small">${esc(p.department || '')}</div>
          </div>
        </div>
        <div class="grid grid-2 mt16">
          <div class="card card-tight"><span class="muted tiny">Email công việc</span><div>${esc(p.email || '—')}</div></div>
          <div class="card card-tight"><span class="muted tiny">Điện thoại</span><div>${esc(p.phone || '—')}</div></div>
        </div>
        ${p.bio ? `<p class="mt16">${esc(p.bio)}</p>` : '<p class="muted small mt16">Chưa cập nhật giới thiệu.</p>'}
        <div class="mt16">
          <h4 style="font-size:14.5px">Bài đăng gần đây (${data.posts.length})</h4>
          ${data.posts.length
            ? `<div class="stack" style="gap:8px">${data.posts
                .map(
                  (post) => `<div class="card card-tight">
                    <div class="small">${esc(String(post.content || '').slice(0, 180))}</div>
                    <div class="muted tiny mt8">${timeAgo(post.created_at)} · ${fmtNum(post.reaction_count)} tương tác · ${fmtNum(post.comment_count)} bình luận</div>
                  </div>`
                )
                .join('')}</div>`
            : '<p class="muted small">Chưa có bài đăng.</p>'}
        </div>
        ${data.events.length ? `<div class="mt16"><h4 style="font-size:14.5px">Sự kiện đã tham gia</h4>
          <div class="stack" style="gap:6px">${data.events
            .map((e) => `<div class="small muted"><i class="fa-solid fa-calendar-check"></i> ${esc(e.title)} · ${fmtDate(e.starts_at)}</div>`)
            .join('')}</div></div>` : ''}`;
      openModal({ title: 'Hồ sơ nhân viên', body, size: 'modal-lg', footer: '<button class="btn" data-close>Đóng</button>' });
    } catch (e) {
      toastError(e);
    }
  }

  renderTab();
}
