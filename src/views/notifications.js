import { get, post } from '../api.js';
import { esc, emptyHtml, timeAgo, toast, toastError, loadingHtml } from '../ui.js';

export const title = 'Notifications';

const TYPE_ICON = {
  announcement: 'fa-bullhorn',
  comment: 'fa-comment',
  reaction: 'fa-heart',
  mention: 'fa-at',
  reminder: 'fa-bell',
  event: 'fa-calendar-check',
  voice_reply: 'fa-comment-dots',
  voice_private_reply: 'fa-lock',
  info: 'fa-circle-info',
};

export async function render(el) {
  el.innerHTML = `
    <div class="page-head">
      <div>
        <h1>Notifications</h1>
        <p>Trung tâm thông báo cá nhân của bạn</p>
      </div>
      <button class="btn" id="mark-all"><i class="fa-solid fa-check-double"></i> Đánh dấu tất cả đã đọc</button>
    </div>
    <div id="notif-list" class="stack"></div>`;

  const listEl = el.querySelector('#notif-list');

  async function load() {
    listEl.innerHTML = loadingHtml('Đang tải thông báo…');
    try {
      const data = await get('/notifications');
      listEl.innerHTML = data.notifications.length
        ? data.notifications
            .map(
              (n) => `<div class="card card-tight" data-notif="${esc(n.id)}" data-link="${esc(n.link || '')}" style="cursor:pointer;${n.is_read ? '' : 'border-left:3px solid var(--brand)'}">
                <div class="row" style="gap:12px;align-items:flex-start">
                  <div class="doc-icon" style="width:36px;height:36px;font-size:14px"><i class="fa-solid ${TYPE_ICON[n.type] || 'fa-bell'}"></i></div>
                  <div style="flex:1 1 auto;min-width:0">
                    <div style="font-weight:${n.is_read ? '500' : '700'};font-size:14px">${esc(n.title)}</div>
                    ${n.body ? `<div class="muted small">${esc(n.body)}</div>` : ''}
                    <div class="muted tiny mt8">${timeAgo(n.created_at)}${n.is_read ? '' : ' · <strong>Chưa đọc</strong>'}</div>
                  </div>
                </div>
              </div>`
            )
            .join('')
        : emptyHtml('fa-bell-slash', 'Không có thông báo nào', 'Thông báo mới sẽ xuất hiện tại đây.');
    } catch (e) {
      toastError(e);
      listEl.innerHTML = emptyHtml('fa-triangle-exclamation', 'Không tải được thông báo', e.message);
    }
  }

  listEl.addEventListener('click', async (e) => {
    const card = e.target.closest('[data-notif]');
    if (!card) return;
    const id = card.getAttribute('data-notif');
    const link = card.getAttribute('data-link');
    try {
      await post('/notifications/read', { id });
      if (link) {
        location.hash = link.startsWith('#') ? link : '#/notifications';
      } else {
        await load();
      }
    } catch (err) {
      toastError(err);
    }
  });

  el.querySelector('#mark-all').addEventListener('click', async () => {
    try {
      await post('/notifications/read', { all: true });
      toast('Đã đánh dấu tất cả là đã đọc.', 'success');
      await load();
    } catch (e) {
      toastError(e);
    }
  });

  await load();
}
