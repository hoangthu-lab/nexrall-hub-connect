/* Shared UI helpers: escaping, formatting, avatars, toasts, modals. */

export const esc = (s) =>
  String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const AV_COLORS = ['#e04a26', '#1d5aa8', '#17864a', '#8e44ad', '#b8770a', '#0e7c86', '#c2410c', '#4338ca'];

export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const picked = parts.length === 1 ? parts[0].slice(0, 2) : parts[parts.length - 2][0] + parts[parts.length - 1][0];
  return picked.toUpperCase();
}

function colorFor(seed) {
  let h = 0;
  for (const ch of String(seed || 'x')) h = (h * 31 + ch.charCodeAt(0)) % 9973;
  return AV_COLORS[h % AV_COLORS.length];
}

export function avatarHtml(user, size = 40) {
  const name = (user && (user.full_name || user.author_name)) || '';
  const key = user && (user.avatar_key || '');
  const style = `width:${size}px;height:${size}px;font-size:${Math.max(10, Math.round(size / 2.9))}px`;
  if (key) {
    return `<img class="avatar" src="/api/file?key=${encodeURIComponent(key)}" alt="${esc(name)}" width="${size}" height="${size}" style="${style}">`;
  }
  return `<span class="avatar" style="${style};background:${colorFor(name || 'x')}" aria-hidden="true">${esc(initials(name))}</span>`;
}

export function fmtNum(n) {
  return new Intl.NumberFormat('vi-VN').format(Number(n || 0));
}

const d = (sec) => new Date(Number(sec || 0) * 1000);

export function fmtDate(sec) {
  if (!sec) return '—';
  return d(sec).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function fmtDateTime(sec) {
  if (!sec) return '—';
  return d(sec).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function fmtTime(sec) {
  if (!sec) return '—';
  return d(sec).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

export function fmtDayMonth(sec) {
  if (!sec) return '—';
  return d(sec).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
}

export function weekday(sec) {
  return d(sec).toLocaleDateString('vi-VN', { weekday: 'long' });
}

export function timeAgo(sec) {
  if (!sec) return '';
  const diff = Math.floor(Date.now() / 1000) - Number(sec);
  if (diff < 60) return 'vừa xong';
  if (diff < 3600) return Math.floor(diff / 60) + ' phút trước';
  if (diff < 86400) return Math.floor(diff / 3600) + ' giờ trước';
  if (diff < 604800) return Math.floor(diff / 86400) + ' ngày trước';
  return fmtDate(sec);
}

export function toLocalInput(sec) {
  if (!sec) return '';
  const dt = d(sec);
  const p = (n) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}T${p(dt.getHours())}:${p(dt.getMinutes())}`;
}

export function fromLocalInput(value) {
  if (!value) return null;
  const t = new Date(value).getTime();
  return Number.isFinite(t) ? Math.floor(t / 1000) : null;
}

export function longDate(sec) {
  if (!sec) return '—';
  return d(sec).toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
}

/* ---------------- toasts ---------------- */
export function toast(message, type = '') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity .25s, transform .25s';
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    setTimeout(() => el.remove(), 260);
  }, 3200);
}

export const toastError = (e) => toast((e && e.message) || 'Đã có lỗi xảy ra.', 'error');

/* ---------------- modals ---------------- */
let escListener = null;

export function closeModal() {
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
  document.body.classList.remove('modal-open');
  if (escListener) {
    document.removeEventListener('keydown', escListener);
    escListener = null;
  }
}

export function openModal({ title, body, footer = '', size = '' }) {
  const root = document.getElementById('modal-root');
  closeModal();
  root.innerHTML = `
    <div class="modal-backdrop" data-role="backdrop">
      <div class="modal ${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="modal-head">
          <h3>${esc(title)}</h3>
          <button class="icon-btn" data-role="close" aria-label="Đóng"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="modal-body">${body}</div>
        ${footer ? `<div class="modal-foot">${footer}</div>` : ''}
      </div>
    </div>`;
  escListener = (e) => {
    if (e.key === 'Escape') closeModal();
  };
  document.addEventListener('keydown', escListener);
  document.body.classList.add('modal-open');
  root.querySelector('[data-role="close"]').addEventListener('click', closeModal);
  root.querySelector('[data-role="backdrop"]').addEventListener('click', (e) => {
    if (e.target.getAttribute('data-role') === 'backdrop') closeModal();
  });
  root.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeModal));
  return { el: root.querySelector('.modal'), close: closeModal };
}

export function confirmDialog(message, { title = 'Xác nhận', okText = 'Đồng ý', danger = false } = {}) {
  return new Promise((resolve) => {
    const { el, close } = openModal({
      title,
      body: `<p style="margin:0">${esc(message)}</p>`,
      footer: `<button class="btn" data-cancel>Hủy</button>
               <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok>${esc(okText)}</button>`,
    });
    el.querySelector('[data-cancel]').addEventListener('click', () => {
      close();
      resolve(false);
    });
    el.querySelector('[data-ok]').addEventListener('click', () => {
      close();
      resolve(true);
    });
  });
}

/* ---------------- small html blocks ---------------- */
export function emptyHtml(icon, title, desc) {
  return `<div class="empty"><i class="fa-solid ${icon}"></i><strong>${esc(title)}</strong><p>${esc(desc || '')}</p></div>`;
}

export function loadingHtml(text = 'Đang tải dữ liệu…') {
  return `<div class="skeleton-block">
    <div class="skeleton skeleton-line w40"></div>
    <div class="skeleton skeleton-card"></div>
    <div class="skeleton skeleton-card"></div>
  </div><p class="muted small center">${esc(text)}</p>`;
}

export function btnLoading(btn, on, text) {
  if (!btn) return;
  if (on) {
    btn.dataset.original = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner" style="width:14px;height:14px;border-width:2px"></span> ${esc(text || 'Đang xử lý…')}`;
  } else {
    btn.disabled = false;
    if (btn.dataset.original) btn.innerHTML = btn.dataset.original;
  }
}

export const PRIORITY = {
  urgent: { label: 'Khẩn cấp', cls: 'badge-urgent' },
  important: { label: 'Quan trọng', cls: 'badge-important' },
  normal: { label: 'Thông thường', cls: 'badge-normal' },
};

export const VOICE_CATS = {
  appreciation: { label: 'Appreciation', desc: 'Ghi nhận, cảm ơn và khen ngợi' },
  feedback: { label: 'Feedback', desc: 'Góp ý và phản hồi' },
  ideas: { label: 'Ideas', desc: 'Ý tưởng và đề xuất' },
  sharing: { label: 'Sharing', desc: 'Chia sẻ suy nghĩ và câu chuyện' },
};

export const KNOW_CATS = {
  handbook: 'Employee Handbook',
  policies: 'Policies & Regulations',
  workflows: 'Internal Workflows',
  forms: 'Internal Forms',
  training: 'Training Materials',
  tools: 'Tool Guides',
  faq: 'FAQ',
};

/* charts registry so a route change can destroy stale instances */
export const charts = [];
export function addChart(c) {
  charts.push(c);
  return c;
}
export function destroyCharts() {
  while (charts.length) {
    const c = charts.pop();
    try {
      c.destroy();
    } catch (e) {
      /* ignore */
    }
  }
}
