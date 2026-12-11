import { get, post, patch } from '../api.js';
import {
  esc, emptyHtml, loadingHtml, toast, toastError, openModal, closeModal,
  btnLoading, fmtDate, fmtNum, addChart,
} from '../ui.js';
import { state, isAdmin, hasRole, roleLabel } from '../state.js';

export const title = 'Admin Dashboard';

const TABS = [
  { key: 'overview', label: 'Tổng quan', icon: 'fa-gauge-high' },
  { key: 'users', label: 'Nhân sự & phân quyền', icon: 'fa-users-gear' },
  { key: 'departments', label: 'Phòng ban', icon: 'fa-sitemap' },
  { key: 'reports', label: 'Reports & Analytics', icon: 'fa-chart-line' },
];

const ROLES = [
  { key: 'super_admin', label: 'Super Admin' },
  { key: 'comms_admin', label: 'Internal Communications Admin' },
  { key: 'hr_admin', label: 'HR Admin' },
  { key: 'employee', label: 'Employee' },
];

const REPORT_ACCESS = {
  overview: ['super_admin', 'comms_admin', 'hr_admin'],
  newsfeed: ['super_admin', 'comms_admin'],
  announcements: ['super_admin', 'comms_admin'],
  people: ['super_admin', 'hr_admin'],
  voice: ['super_admin', 'comms_admin'],
  knowledge: ['super_admin', 'comms_admin', 'hr_admin'],
};

const REPORT_LABEL = {
  overview: 'Overview Report',
  newsfeed: 'Newsfeed Report',
  announcements: 'Announcement Report',
  people: 'People & Activities Report',
  voice: 'HUB Voice Report',
  knowledge: 'Knowledge Report',
};

export async function render(el, params) {
  if (!isAdmin()) {
    el.innerHTML = `<div class="card">${emptyHtml('fa-lock', 'Không có quyền truy cập', 'Khu vực này chỉ dành cho quản trị viên được phân quyền.')}</div>`;
    return;
  }
  const view = { tab: params.get('tab') || 'overview' };

  el.innerHTML = `
    <div class="page-head">
      <div><h1>Admin Dashboard</h1><p>Quản trị hệ thống, phân quyền và báo cáo hoạt động của HUB Connect</p></div>
      <span class="chip"><i class="fa-solid fa-shield-halved"></i> ${esc(roleLabel(state.user.role))}</span>
    </div>
    <div class="filter-bar" id="admin-tabs">
      ${TABS.map((t) => `<button class="chip chip-btn ${view.tab === t.key ? 'active' : ''}" data-tab="${t.key}"><i class="fa-solid ${t.icon}"></i> ${t.label}</button>`).join('')}
    </div>
    <div id="admin-body"></div>`;

  const body = el.querySelector('#admin-body');
  el.querySelectorAll('[data-tab]').forEach((btn) =>
    btn.addEventListener('click', () => {
      view.tab = btn.getAttribute('data-tab');
      el.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b === btn));
      paint();
    })
  );

  async function paint() {
    body.innerHTML = loadingHtml();
    try {
      if (view.tab === 'overview') return await paintOverview();
      if (view.tab === 'users') return await paintUsers();
      if (view.tab === 'departments') return await paintDepartments();
      if (view.tab === 'reports') return await paintReports();
    } catch (e) {
      toastError(e);
      body.innerHTML = `<div class="card">${emptyHtml('fa-triangle-exclamation', 'Không tải được dữ liệu', e.message)}</div>`;
    }
  }

  async function paintOverview() {
    const s = await get('/admin/stats');
    body.innerHTML = `
      <div class="stat-cards">
        <div class="stat-card"><b>${fmtNum(s.members)}</b><span>Nhân sự đang hoạt động</span></div>
        <div class="stat-card"><b>${fmtNum(s.posts)}</b><span>Bài đăng Newsfeed</span></div>
        <div class="stat-card"><b>${fmtNum(s.announcements)}</b><span>Thông báo đã phát hành</span></div>
        <div class="stat-card"><b>${fmtNum(s.events)}</b><span>Sự kiện nội bộ</span></div>
        <div class="stat-card"><b>${fmtNum(s.voice_notes)}</b><span>Ghi chú HUB Voice</span></div>
        <div class="stat-card"><b>${s.ack_rate}%</b><span>Tỷ lệ xác nhận thông báo</span></div>
      </div>
      <div class="grid grid-2 mt16">
        <div class="card">
          <div class="card-head"><h3>Quản lý nội dung</h3></div>
          <div class="stack" style="gap:8px">
            <a class="btn" href="#/announcements" style="justify-content:flex-start"><i class="fa-solid fa-bullhorn"></i> Thông báo &amp; theo dõi Read Receipt</a>
            <a class="btn" href="#/newsfeed" style="justify-content:flex-start"><i class="fa-solid fa-newspaper"></i> Quản lý bài đăng Newsfeed</a>
            <a class="btn" href="#/activities" style="justify-content:flex-start"><i class="fa-solid fa-calendar-days"></i> Quản lý HUB Activities</a>
            <a class="btn" href="#/knowledge" style="justify-content:flex-start"><i class="fa-solid fa-book-open"></i> Quản lý HUB Knowledge</a>
            <a class="btn" href="#/about" style="justify-content:flex-start"><i class="fa-solid fa-circle-info"></i> Quản lý nội dung About V-HUB</a>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h3>Phân quyền hệ thống</h3></div>
          <div class="stack" style="gap:10px">
            ${ROLES.map(
              (r) => `<div class="row-between" style="border-bottom:1px solid var(--line);padding-bottom:8px">
                <div><strong style="font-size:14px">${esc(r.label)}</strong>
                  <div class="muted tiny">${
                    r.key === 'super_admin'
                      ? 'Toàn quyền hệ thống, người dùng và phân quyền.'
                      : r.key === 'comms_admin'
                      ? 'Newsfeed, Announcements và truyền thông nội bộ.'
                      : r.key === 'hr_admin'
                      ? 'Hồ sơ nhân sự, HUB People và HUB Activities.'
                      : 'Sử dụng các chức năng dành cho nhân viên.'
                  }</div></div>
              </div>`
            ).join('')}
            <div class="alert alert-note">Mọi quyền truy cập đều được xác thực ở backend, không chỉ ẩn trên giao diện.</div>
          </div>
        </div>
      </div>`;
  }

  async function paintUsers() {
    const { departments } = await get('/departments');
    body.innerHTML = `
      <div class="filter-bar">
        <div class="search-box" style="flex:1 1 240px"><i class="fa-solid fa-magnifying-glass"></i>
          <input id="u-search" type="search" placeholder="Tìm theo tên, email, chức vụ…" aria-label="Tìm nhân sự">
        </div>
        <select id="u-dept" aria-label="Lọc phòng ban"><option value="">Tất cả phòng ban</option>
          ${departments.map((d) => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')}</select>
        <select id="u-role" aria-label="Lọc vai trò"><option value="">Tất cả vai trò</option>
          ${ROLES.map((r) => `<option value="${r.key}">${esc(r.label)}</option>`).join('')}</select>
        <button class="btn btn-primary" id="u-new"><i class="fa-solid fa-user-plus"></i> Thêm tài khoản</button>
      </div>
      <div id="u-table"></div>`;

    const tableEl = body.querySelector('#u-table');
    let timer = null;

    async function loadUsers() {
      tableEl.innerHTML = '<div class="skeleton skeleton-card"></div>';
      const qs = new URLSearchParams({
        q: body.querySelector('#u-search').value.trim(),
        department: body.querySelector('#u-dept').value,
        role: body.querySelector('#u-role').value,
      });
      const data = await get('/admin/users?' + qs.toString());
      tableEl.innerHTML = `<div class="table-wrap"><table class="data">
        <thead><tr><th>Họ tên</th><th>Email</th><th>Chức vụ</th><th>Phòng ban</th><th>Vai trò</th><th>Trạng thái</th><th></th></tr></thead>
        <tbody>${data.users
          .map(
            (u) => `<tr>
              <td><strong>${esc(u.full_name)}</strong></td>
              <td class="small">${esc(u.email)}</td>
              <td class="small">${esc(u.title || '—')}</td>
              <td class="small">${esc(u.department || '—')}</td>
              <td><span class="chip">${esc(roleLabel(u.role))}</span></td>
              <td>${u.status === 'active' ? '<span class="badge badge-green">Hoạt động</span>' : '<span class="badge badge-red">Đã khóa</span>'}</td>
              <td><button class="btn btn-sm" data-edit-user="${esc(u.id)}">Sửa</button></td>
            </tr>`
          )
          .join('')}</tbody></table></div>`;
      tableEl.querySelectorAll('[data-edit-user]').forEach((btn) =>
        btn.addEventListener('click', () => {
          const user = data.users.find((u) => u.id === btn.getAttribute('data-edit-user'));
          if (user) openUserEditor(user, departments, loadUsers);
        })
      );
    }

    body.querySelector('#u-search').addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(loadUsers, 320);
    });
    body.querySelector('#u-dept').addEventListener('change', loadUsers);
    body.querySelector('#u-role').addEventListener('change', loadUsers);
    body.querySelector('#u-new').addEventListener('click', () =>
      openUserEditor(null, departments, () => loadUsers())
    );
    await loadUsers();
  }

  function openUserEditor(user, departments, onSaved) {
    const isSuper = hasRole('super_admin');
    openModal({
      title: user ? 'Cập nhật tài khoản nhân sự' : 'Thêm tài khoản nhân viên',
      size: 'modal-lg',
      body: `<div class="form-grid">
        <label class="field"><span>Họ và tên <em>*</em></span><input type="text" data-u-name value="${esc(user?.full_name || '')}"></label>
        <label class="field"><span>Email công việc <em>*</em></span><input type="email" data-u-email value="${esc(user?.email || '')}" ${user ? 'disabled' : ''}></label>
        <label class="field"><span>Chức vụ</span><input type="text" data-u-title value="${esc(user?.title || '')}"></label>
        <label class="field"><span>Phòng ban</span><select data-u-dept><option value="">— Chưa phân bổ —</option>
          ${departments.map((d) => `<option value="${esc(d.id)}" ${user?.department_id === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}
        </select></label>
        <label class="field"><span>Vai trò</span><select data-u-role ${isSuper ? '' : 'disabled'}>
          ${ROLES.map((r) => `<option value="${r.key}" ${user?.role === r.key ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}
        </select></label>
        <label class="field"><span>Trạng thái</span><select data-u-status>
          <option value="active" ${!user || user.status === 'active' ? 'selected' : ''}>Hoạt động</option>
          <option value="inactive" ${user?.status === 'inactive' ? 'selected' : ''}>Khóa truy cập</option>
        </select></label>
        <label class="field"><span>Điện thoại</span><input type="text" data-u-phone value="${esc(user?.phone || '')}"></label>
        <label class="field"><span>Ngày sinh (MM-DD)</span><input type="text" data-u-birthday value="${esc(user?.birthday || '')}" placeholder="08-15"></label>
        ${user ? '' : '<label class="field full"><span>Mật khẩu khởi tạo (≥ 8 ký tự) <em>*</em></span><input type="text" data-u-pass value="Hub@2024"></label>'}
      </div>
      ${isSuper ? '' : '<div class="alert alert-warn mt16">Chỉ Super Admin được thay đổi vai trò người dùng.</div>'}`,
      footer: `<button class="btn" data-close>Hủy</button><button class="btn btn-primary" data-save>Lưu</button>`,
    });
    const modal = document.querySelector('.modal');
    modal.querySelector('[data-save]').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const payload = {
        full_name: modal.querySelector('[data-u-name]').value.trim(),
        title: modal.querySelector('[data-u-title]').value.trim(),
        department_id: modal.querySelector('[data-u-dept]').value || null,
        phone: modal.querySelector('[data-u-phone]').value.trim(),
        birthday: modal.querySelector('[data-u-birthday]').value.trim(),
        status: modal.querySelector('[data-u-status]').value,
      };
      if (isSuper) payload.role = modal.querySelector('[data-u-role]').value;
      if (!payload.full_name) {
        toast('Vui lòng nhập họ tên.', 'error');
        return;
      }
      btnLoading(btn, true, 'Đang lưu…');
      try {
        if (user) {
          await patch('/admin/users/' + encodeURIComponent(user.id), payload);
          toast('Đã cập nhật tài khoản.', 'success');
        } else {
          payload.email = modal.querySelector('[data-u-email]').value.trim();
          payload.password = modal.querySelector('[data-u-pass]').value;
          await post('/admin/users', payload);
          toast('Đã tạo tài khoản nhân viên.', 'success');
        }
        closeModal();
        onSaved();
      } catch (err) {
        toastError(err);
        btnLoading(btn, false);
      }
    });
  }

  async function paintDepartments() {
    const { departments } = await get('/admin/departments');
    body.innerHTML = `
      <div class="filter-bar"><button class="btn btn-primary" id="d-new"><i class="fa-solid fa-plus"></i> Thêm phòng ban</button></div>
      <div class="grid grid-2">${departments
        .map(
          (d) => `<div class="org-dept">
            <div class="row-between"><h4>${esc(d.name)}</h4><span class="chip">${d.member_count} nhân sự</span></div>
            <div class="muted small">${esc(d.description || 'Chưa cập nhật mô tả')}</div>
            <div class="row mt8" style="gap:6px">
              <span class="chip"><i class="fa-solid fa-user-tie"></i> ${esc(d.head_name || 'Chưa cập nhật')}</span>
              <button class="btn btn-sm" data-edit-dept="${esc(d.id)}">Sửa</button>
            </div>
          </div>`
        )
        .join('')}</div>`;
    const openDept = (dept) => {
      openModal({
        title: dept ? 'Cập nhật phòng ban' : 'Thêm phòng ban',
        body: `<div class="form-grid">
          <label class="field full"><span>Tên phòng ban <em>*</em></span><input type="text" data-d-name value="${esc(dept?.name || '')}"></label>
          <label class="field full"><span>Mô tả</span><textarea data-d-desc rows="3">${esc(dept?.description || '')}</textarea></label>
          <label class="field"><span>Trưởng đơn vị</span><input type="text" data-d-head value="${esc(dept?.head_name || '')}"></label>
          <label class="field"><span>Thứ tự hiển thị</span><input type="number" data-d-order value="${dept?.sort_order ?? 99}"></label>
        </div>`,
        footer: `<button class="btn" data-close>Hủy</button><button class="btn btn-primary" data-save>Lưu</button>`,
      });
      const modal = document.querySelector('.modal');
      modal.querySelector('[data-save]').addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const payload = {
          name: modal.querySelector('[data-d-name]').value.trim(),
          description: modal.querySelector('[data-d-desc]').value.trim(),
          head_name: modal.querySelector('[data-d-head]').value.trim(),
          sort_order: Number(modal.querySelector('[data-d-order]').value) || 0,
        };
        if (!payload.name) {
          toast('Vui lòng nhập tên phòng ban.', 'error');
          return;
        }
        btnLoading(btn, true, 'Đang lưu…');
        try {
          if (dept) await patch('/admin/departments/' + encodeURIComponent(dept.id), payload);
          else await post('/admin/departments', payload);
          toast('Đã lưu phòng ban.', 'success');
          closeModal();
          paint();
        } catch (err) {
          toastError(err);
          btnLoading(btn, false);
        }
      });
    };
    body.querySelector('#d-new').addEventListener('click', () => openDept(null));
    body.querySelectorAll('[data-edit-dept]').forEach((btn) =>
      btn.addEventListener('click', () => openDept(departments.find((d) => d.id === btn.getAttribute('data-edit-dept'))))
    );
  }

  async function paintReports() {
    const allowed = Object.keys(REPORT_ACCESS).filter((t) => REPORT_ACCESS[t].includes(state.user.role));
    const now = Math.floor(Date.now() / 1000);
    const state2 = { type: allowed[0], from: now - 30 * 86400, to: now };
    let chart = null;

    body.innerHTML = `
      <div class="filter-bar">
        <select id="r-type" aria-label="Loại báo cáo">
          ${allowed.map((t) => `<option value="${t}">${esc(REPORT_LABEL[t])}</option>`).join('')}
        </select>
        <select id="r-preset" aria-label="Khoảng thời gian">
          <option value="7">7 ngày gần nhất</option>
          <option value="30" selected>30 ngày gần nhất</option>
          <option value="90">Quý (90 ngày)</option>
          <option value="180">6 tháng</option>
          <option value="365">12 tháng</option>
          <option value="custom">Tùy chỉnh…</option>
        </select>
        <div id="r-custom" class="row hidden" style="gap:8px">
          <input type="date" id="r-from" aria-label="Từ ngày">
          <input type="date" id="r-to" aria-label="Đến ngày">
          <button class="btn btn-sm" id="r-apply">Áp dụng</button>
        </div>
        <a class="btn" id="r-export" href="#"><i class="fa-solid fa-file-excel"></i> Xuất báo cáo</a>
      </div>
      <div id="r-body"></div>`;

    const bodyEl = body.querySelector('#r-body');

    body.querySelector('#r-preset').addEventListener('change', (e) => {
      const v = e.target.value;
      if (v === 'custom') {
        body.querySelector('#r-custom').classList.remove('hidden');
        return;
      }
      body.querySelector('#r-custom').classList.add('hidden');
      state2.to = Math.floor(Date.now() / 1000);
      state2.from = state2.to - Number(v) * 86400;
      loadReport();
    });
    body.querySelector('#r-apply').addEventListener('click', () => {
      const f = body.querySelector('#r-from').value;
      const t = body.querySelector('#r-to').value;
      state2.from = f ? Math.floor(new Date(f + 'T00:00:00').getTime() / 1000) : state2.from;
      state2.to = t ? Math.floor(new Date(t + 'T23:59:59').getTime() / 1000) : state2.to;
      loadReport();
    });
    body.querySelector('#r-type').addEventListener('change', (e) => {
      state2.type = e.target.value;
      loadReport();
    });

    async function loadReport() {
      bodyEl.innerHTML = loadingHtml('Đang tổng hợp báo cáo…');
      if (chart) {
        try {
          chart.destroy();
        } catch (e) {
          /* ignore */
        }
        chart = null;
      }
      const qs = new URLSearchParams({ type: state2.type, from: String(state2.from), to: String(state2.to) });
      const data = await get('/reports?' + qs.toString());
      body.querySelector('#r-export').setAttribute('href', '/api/reports/export?' + qs.toString());
      const hasChart = (data.trend && data.trend.length) || data.chart;
      bodyEl.innerHTML = `
        <div class="muted small mb16">Kỳ báo cáo: ${fmtDate(state2.from)} — ${fmtDate(state2.to)}${data.note ? ' · ' + esc(data.note) : ''}</div>
        <div class="stat-cards mb16">
          ${(data.cards || []).map((c) => `<div class="stat-card"><b>${fmtNum(c.value)}${esc(c.unit || '')}</b><span>${esc(c.label)}</span></div>`).join('')}
        </div>
        ${hasChart ? `<div class="card mb16"><div class="card-head"><h3>${esc(data.trend_label || data.chart?.title || 'Biểu đồ')}</h3></div><div class="chart-wrap"><canvas id="r-chart"></canvas></div></div>` : ''}
        ${data.table
          ? `<div class="card"><div class="card-head"><h3>${esc(data.table.title)}</h3></div>
              <div class="table-wrap"><table class="data">
                <thead><tr>${data.table.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
                <tbody>${data.table.rows.length
                  ? data.table.rows.map((r) => `<tr>${r.map((c) => `<td class="small">${esc(c)}</td>`).join('')}</tr>`).join('')
                  : `<tr><td colspan="${data.table.headers.length}" class="muted">Chưa có dữ liệu trong kỳ.</td></tr>`}</tbody>
              </table></div></div>`
          : ''}`;

      const canvas = bodyEl.querySelector('#r-chart');
      if (canvas && typeof Chart !== 'undefined') {
        if (data.trend && data.trend.length) {
          const labels = data.trend.map((t) => new Date(t.day * 1000).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' }));
          chart = addChart(
            new Chart(canvas, {
              type: 'line',
              data: {
                labels,
                datasets: [
                  {
                    label: data.trend_label || 'Số lượng',
                    data: data.trend.map((t) => t.n),
                    borderColor: '#e04a26',
                    backgroundColor: 'rgba(224,74,38,.12)',
                    fill: true,
                    tension: 0.35,
                    pointRadius: 3,
                  },
                ],
              },
              options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } },
            })
          );
        } else if (data.chart) {
          chart = addChart(
            new Chart(canvas, {
              type: 'bar',
              data: {
                labels: data.chart.labels,
                datasets: [{ label: data.chart.title, data: data.chart.values, backgroundColor: ['#e04a26', '#1d5aa8', '#17864a', '#b8770a', '#8e44ad', '#0e7c86', '#c2410c'] }],
              },
              options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } },
            })
          );
        }
      }
    }

    await loadReport();
  }

  await paint();
}
