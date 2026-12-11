import { get } from '../api.js';
import { esc, avatarHtml, timeAgo, longDate, emptyHtml, loadingHtml, PRIORITY, fmtNum } from '../ui.js';
import { postCardHtml, bindFeed } from '../components/post.js';
import { eventCardHtml, bindEventCards } from '../components/event.js';
import { state } from '../state.js';

export const title = 'Home';

export async function render(el, params) {
  el.innerHTML = loadingHtml('Đang tải trang chủ…');
  const data = await get('/home');
  const u = data.user || state.user;
  const now = Math.floor(Date.now() / 1000);
  const hour = new Date().getHours();
  const greeting = hour < 11 ? 'Chào buổi sáng' : hour < 14 ? 'Chào buổi trưa' : hour < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';

  el.innerHTML = `
    <div class="stack">
      <section class="card greeting">
        <div class="row-between">
          <div>
            <h1>${esc(greeting)}, ${esc((u.full_name || '').split(' ').slice(-1)[0] || u.full_name)} 👋</h1>
            <p class="sub">${esc(longDate(now))} · ${esc(u.title || '')}${u.department ? ' — ' + esc(u.department) : ''}</p>
          </div>
          <a href="#/newsfeed" class="btn btn-primary"><i class="fa-solid fa-pen"></i> Chia sẻ với HUB</a>
        </div>
      </section>

      <div class="stat-strip">
        <div class="stat"><b>${fmtNum(data.counts.members)}</b><span>Nhân sự HUB</span></div>
        <div class="stat"><b>${fmtNum(data.counts.posts)}</b><span>Bài đăng trên Newsfeed</span></div>
        <div class="stat"><b>${fmtNum(data.counts.announcements)}</b><span>Thông báo nội bộ</span></div>
        <div class="stat"><b>${fmtNum(data.counts.events)}</b><span>Sự kiện &amp; hoạt động</span></div>
      </div>

      <div class="split">
        <div class="stack">
          <section class="card">
            <div class="card-head"><h3><i class="fa-solid fa-newspaper" style="color:var(--brand)"></i> Latest Newsfeed</h3><a class="link" href="#/newsfeed">Xem tất cả</a></div>
            <div id="home-feed" class="stack">
              ${data.posts.length ? data.posts.map((p) => postCardHtml(p)).join('') : emptyHtml('fa-newspaper', 'Chưa có bài đăng nào', 'Hãy là người đầu tiên chia sẻ với đồng nghiệp.')}
            </div>
          </section>

          <section class="card">
            <div class="card-head"><h3><i class="fa-solid fa-calendar-days" style="color:var(--brand)"></i> Upcoming Events</h3><a class="link" href="#/activities">Xem tất cả</a></div>
            ${data.events.length
              ? `<div class="event-grid" id="home-events">${data.events.map((e) => eventCardHtml({ ...e, past: false, registration_open: e.registration_deadline ? e.registration_deadline > now : e.starts_at > now })).join('')}</div>`
              : emptyHtml('fa-calendar-xmark', 'Chưa có sự kiện sắp diễn ra', 'Các hoạt động mới sẽ xuất hiện tại đây.')}
          </section>
        </div>

        <div class="sticky-side">
          <section class="card">
            <div class="card-head"><h3><i class="fa-solid fa-bullhorn" style="color:var(--brand)"></i> Important Announcements</h3><a class="link" href="#/announcements">Tất cả</a></div>
            ${data.announcements.length
              ? data.announcements
                  .map((a) => {
                    const pr = PRIORITY[a.priority] || PRIORITY.normal;
                    return `<a class="ann-item" href="#/announcements?id=${encodeURIComponent(a.id)}" style="text-decoration:none;color:inherit">
                      <div class="ann-main">
                        <div class="ann-title"><span class="badge ${pr.cls}">${pr.label}</span> ${esc(a.title)}</div>
                        <div class="ann-body">${esc(a.body)}</div>
                        <div class="muted tiny mt8">${timeAgo(a.published_at)} · ${a.read_at ? 'Đã xem' : 'Chưa xem'} · ${a.ack_at ? 'Đã xác nhận' : 'Chưa xác nhận'}</div>
                      </div>
                    </a>`;
                  })
                  .join('')
              : emptyHtml('fa-check-double', 'Bạn đã xác nhận mọi thông báo', 'Không còn thông báo nào cần xử lý.')}
          </section>

          <section class="card">
            <div class="card-head"><h3><i class="fa-solid fa-user-plus" style="color:var(--brand)"></i> New Members</h3><a class="link" href="#/people">Danh bạ</a></div>
            <div class="stack" style="gap:10px">
              ${data.newMembers.length
                ? data.newMembers
                    .map(
                      (m) => `<a href="#/people?id=${encodeURIComponent(m.id)}" class="row" style="text-decoration:none;color:inherit">
                        ${avatarHtml(m, 38)}
                        <span class="grow"><strong style="font-size:14px;display:block">${esc(m.full_name)}</strong>
                        <span class="muted tiny">${esc(m.title || '')}${m.department ? ' · ' + esc(m.department) : ''}</span></span>
                      </a>`
                    )
                    .join('')
                : '<p class="muted small">Chưa có nhân sự mới.</p>'}
            </div>
          </section>

          <section class="card">
            <div class="card-head"><h3><i class="fa-solid fa-cake-candles" style="color:var(--brand)"></i> Birthdays This Month</h3></div>
            ${data.birthdays.length
              ? `<div class="stack" style="gap:10px">${data.birthdays
                  .map(
                    (b) => `<div class="row">
                      ${avatarHtml(b, 34)}
                      <span class="grow"><strong style="font-size:13.5px;display:block">${esc(b.full_name)}</strong>
                      <span class="muted tiny">${esc(b.department || '')}</span></span>
                      <span class="chip">${esc((b.birthday || '').replace('-', '/'))}</span>
                    </div>`
                  )
                  .join('')}</div>`
              : '<p class="muted small">Không có sinh nhật trong tháng này.</p>'}
          </section>

          <section class="card">
            <div class="card-head"><h3><i class="fa-solid fa-bolt" style="color:var(--brand)"></i> Quick Access</h3></div>
            <div class="quick-grid">
              <a class="quick-tile" href="#/newsfeed"><i class="fa-solid fa-newspaper"></i> Newsfeed</a>
              <a class="quick-tile" href="#/announcements"><i class="fa-solid fa-bullhorn"></i> Thông báo</a>
              <a class="quick-tile" href="#/people"><i class="fa-solid fa-user-group"></i> HUB People</a>
              <a class="quick-tile" href="#/activities"><i class="fa-solid fa-calendar-days"></i> Activities</a>
              <a class="quick-tile" href="#/voice"><i class="fa-solid fa-note-sticky"></i> HUB Voice</a>
              <a class="quick-tile" href="#/knowledge"><i class="fa-solid fa-book-open"></i> Knowledge</a>
            </div>
          </section>
        </div>
      </div>
    </div>`;

  const feed = el.querySelector('#home-feed');
  if (feed) bindFeed(feed, { reload: () => render(el, params) });

  const evEl = el.querySelector('#home-events');
  if (evEl) {
    bindEventCards(evEl, {
      onOpen: (id) => {
        location.hash = '#/activities?id=' + encodeURIComponent(id);
      },
      onRegister: async () => {
        location.hash = '#/activities';
      },
    });
  }
}
