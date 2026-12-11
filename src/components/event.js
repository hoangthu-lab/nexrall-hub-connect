import { esc, fmtDate, fmtTime, timeAgo } from '../ui.js';

export const EVENT_CATS = '';

export function eventStatus(ev) {
  if (ev.past) return { label: 'Đã kết thúc', cls: 'badge-normal' };
  if (ev.registration_open) return { label: 'Còn hạn đăng ký', cls: 'badge-green' };
  if (ev.is_full) return { label: 'Đã đủ số lượng', cls: 'badge-red' };
  return { label: 'Hết hạn đăng ký', cls: 'badge-red' };
}

function coverHtml(ev) {
  if (ev.image_key) {
    return `<img src="/api/file?key=${encodeURIComponent(ev.image_key)}" alt="Ảnh sự kiện ${esc(ev.title)}" loading="lazy">`;
  }
  return `<span class="cover-fallback">${esc(ev.title)}</span>`;
}

export function eventCardHtml(ev) {
  const st = eventStatus(ev);
  let action = '';
  if (!ev.past) {
    if (ev.my_registered) {
      action = `<span class="badge badge-green"><i class="fa-solid fa-check"></i> Đã đăng ký</span>`;
    } else if (ev.registration_open) {
      action = `<button class="btn btn-primary btn-sm" data-act="register" data-id="${esc(ev.id)}">Đăng ký</button>`;
    } else {
      action = `<button class="btn btn-sm" disabled>${ev.is_full ? 'Đã đủ chỗ' : 'Hết hạn'}</button>`;
    }
  } else {
    action = `<span class="muted small">Sự kiện cũ</span>`;
  }
  return `<article class="event-card ${ev.past ? 'event-past' : ''}" data-event="${esc(ev.id)}" tabindex="0" role="button" aria-label="Xem chi tiết ${esc(ev.title)}">
    <div class="event-cover">${coverHtml(ev)}<span class="status-tag"><span class="badge ${st.cls}">${esc(st.label)}</span></span></div>
    <div class="event-body">
      <div class="event-title">${esc(ev.title)}</div>
      <div class="event-meta"><i class="fa-regular fa-clock"></i> ${fmtDate(ev.starts_at)} · ${fmtTime(ev.starts_at)}</div>
      ${ev.location ? `<div class="event-meta"><i class="fa-solid fa-location-dot"></i> ${esc(ev.location)}</div>` : ''}
      <div class="event-meta"><i class="fa-solid fa-user-group"></i> ${Number(ev.reg_count || 0)} người đăng ký${ev.capacity ? ' / ' + ev.capacity : ''}</div>
      <div class="event-foot">
        <span class="muted tiny">${ev.past ? timeAgo(ev.starts_at) : 'Còn ' + Math.max(0, Math.ceil((ev.starts_at - Date.now() / 1000) / 86400)) + ' ngày'}</span>
        ${action}
      </div>
    </div>
  </article>`;
}

export function bindEventCards(root, { onOpen, onRegister }) {
  root.addEventListener('click', (e) => {
    const regBtn = e.target.closest('[data-act="register"]');
    if (regBtn) {
      e.stopPropagation();
      onRegister(regBtn.getAttribute('data-id'), regBtn);
      return;
    }
    const card = e.target.closest('[data-event]');
    if (card) onOpen(card.getAttribute('data-event'));
  });
  root.addEventListener('keydown', (e) => {
    const card = e.target.closest('[data-event]');
    if (card && e.key === 'Enter') onOpen(card.getAttribute('data-event'));
  });
}
