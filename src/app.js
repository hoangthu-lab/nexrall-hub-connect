import { get, post, onUnauthorized } from './api.js';
import { state, isAdmin, roleLabel } from './state.js';
import { esc, avatarHtml, toast, destroyCharts, loadingHtml } from './ui.js';

import * as homeView from './views/home.js';
import * as aboutView from './views/about.js';
import * as newsfeedView from './views/newsfeed.js';
import * as announcementsView from './views/announcements.js';
import * as peopleView from './views/people.js';
import * as activitiesView from './views/activities.js';
import * as voiceView from './views/voice.js';
import * as knowledgeView from './views/knowledge.js';
import * as notificationsView from './views/notifications.js';
import * as profileView from './views/profile.js';
import * as adminView from './views/admin.js';

const ROUTES = {
  home: { title: 'Home', view: homeView },
  about: { title: 'About V-HUB', view: aboutView },
  newsfeed: { title: 'Newsfeed', view: newsfeedView },
  announcements: { title: 'Announcements', view: announcementsView },
  people: { title: 'HUB People', view: peopleView },
  activities: { title: 'HUB Activities', view: activitiesView },
  voice: { title: 'HUB Voice', view: voiceView },
  knowledge: { title: 'HUB Knowledge', view: knowledgeView },
  notifications: { title: 'Notifications', view: notificationsView },
  profile: { title: 'My Profile', view: profileView },
  admin: { title: 'Admin Dashboard', view: adminView },
};

const $ = (id) => document.getElementById(id);

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const route = (path || 'home').split('/')[0];
  return { route, params: new URLSearchParams(qs || '') };
}

let lastBadge = 0;

/* One navigation at a time: each run takes a token and renders into its OWN detached
   container, so a slower earlier render can never overwrite a newer screen. Without this,
   two navigations (e.g. a fast hash change, or login setting the hash while also calling
   navigate()) race on the shared #view element and the loser wins nondeterministically. */
let navSeq = 0;

async function navigate() {
  if (!state.user) {
    // A hash change while signed out must not render (and 401 on) authenticated views.
    showLogin();
    return;
  }
  const { route, params } = parseHash();
  const key = ROUTES[route] ? route : 'home';
  if (key === 'admin' && !isAdmin()) {
    location.hash = '#/home';
    return;
  }
  const def = ROUTES[key];
  const token = ++navSeq;

  $('page-title').textContent = def.title;
  document.title = def.title + ' · HUB Connect';
  document.querySelectorAll('#nav .nav-item').forEach((el) => el.classList.toggle('active', el.dataset.route === key));
  closeNav();
  destroyCharts();

  const view = $('view');
  view.innerHTML = loadingHtml();

  // Render into a DETACHED stage that only becomes visible once this navigation is still the
  // newest one. A view re-rendering itself later re-renders the stage, which is live by then.
  const stage = document.createElement('div');
  let failure = null;
  try {
    await def.view.render(stage, params);
  } catch (e) {
    failure = e;
  }
  if (token !== navSeq) return; // superseded by a newer navigation — drop this render entirely

  if (failure) {
    console.error(failure);
    view.innerHTML = `<div class="card"><div class="empty"><i class="fa-solid fa-triangle-exclamation"></i>
      <strong>Không tải được nội dung</strong><p>${esc(failure.message || 'Đã có lỗi xảy ra.')}</p>
      <button class="btn btn-sm" id="view-retry">Thử lại</button></div></div>`;
    const retry = $('view-retry');
    if (retry) retry.addEventListener('click', () => navigate());
  } else {
    view.innerHTML = '';
    view.appendChild(stage);
  }
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  refreshBadge(true);
}

/* Sets the route without ever running two navigations for the same change. */
function goTo(hash) {
  if (location.hash === hash) return navigate();
  location.hash = hash; // the hashchange listener performs the navigation
  return null;
}

function setUserChip() {
  const u = state.user;
  if (!u) return;
  $('user-avatar').innerHTML = avatarHtml(u, 34);
  $('user-name').textContent = u.full_name;
  $('user-role').textContent = roleLabel(u.role) + (u.department ? ' · ' + u.department : '');
  $('nav-admin').classList.toggle('hidden', !isAdmin());
}

async function refreshBadge(force) {
  const now = Date.now();
  if (!force && now - lastBadge < 15000) return;
  lastBadge = now;
  try {
    const data = await get('/notifications');
    state.notifUnread = data.unread;
    const badge = $('notif-badge');
    badge.textContent = data.unread > 99 ? '99+' : String(data.unread);
    badge.classList.toggle('hidden', !data.unread);
    const navCount = $('nav-notif-count');
    navCount.textContent = String(data.unread);
    navCount.classList.toggle('hidden', !data.unread);
  } catch (e) {
    /* silent: the badge is non-critical */
  }
}

function showLogin() {
  state.user = null;
  $('app-loading').classList.add('hidden');
  $('shell').classList.add('hidden');
  $('login-screen').classList.remove('hidden');
  $('login-screen').setAttribute('style', 'display:grid');
  const err = $('login-error');
  err.classList.add('hidden');
}

function showShell(user) {
  state.user = user;
  $('app-loading').classList.add('hidden');
  $('login-screen').classList.add('hidden');
  $('login-screen').setAttribute('style', 'display:none');
  $('shell').classList.remove('hidden');
  setUserChip();
}

function closeNav() {
  $('shell').classList.remove('nav-open');
}

function wireShell() {
  $('sidebar-toggle').addEventListener('click', () => {
    const shell = $('shell');
    shell.classList.toggle('collapsed');
    try {
      localStorage.setItem('hub_sidebar_collapsed', shell.classList.contains('collapsed') ? '1' : '0');
    } catch (e) {
      /* ignore */
    }
  });
  if (localStorage.getItem('hub_sidebar_collapsed') === '1') $('shell').classList.add('collapsed');
  $('mobile-menu').addEventListener('click', () => $('shell').classList.toggle('nav-open'));
  $('nav-backdrop').addEventListener('click', closeNav);
  $('nav').addEventListener('click', (e) => {
    if (e.target.closest('.nav-item')) closeNav();
  });
  $('logout-btn').addEventListener('click', async () => {
    try {
      await post('/auth/logout');
    } catch (e) {
      /* ignore */
    }
    state.user = null;
    navSeq++; // abandon any in-flight render
    destroyCharts();
    if (location.hash) location.hash = '';
    showLogin();
  });
  window.addEventListener('hc:user-updated', setUserChip);
}

function wireLogin() {
  const form = $('login-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('login-submit');
    const err = $('login-error');
    err.classList.add('hidden');
    btn.disabled = true;
    const original = btn.innerHTML;
    btn.innerHTML = '<span class="spinner" style="width:15px;height:15px;border-width:2px;border-top-color:#fff;border-color:rgba(255,255,255,.4);border-top-color:#fff"></span> Đang đăng nhập…';
    try {
      const res = await post('/auth/login', {
        email: $('login-email').value.trim(),
        password: $('login-password').value,
      });
      showShell(res.user);
      setUserChip();
      await goTo(location.hash || '#/home');
    } catch (ex) {
      err.textContent = ex.message || 'Đăng nhập thất bại.';
      err.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.innerHTML = original;
    }
  });
  document.querySelectorAll('[data-email]').forEach((b) =>
    b.addEventListener('click', () => {
      $('login-email').value = b.getAttribute('data-email');
      $('login-password').value = 'Hub@2024';
      $('login-password').focus();
    })
  );
}

async function boot() {
  wireLogin();
  wireShell();
  onUnauthorized(() => {
    if (state.user) toast('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', 'error');
    state.user = null;
    showLogin();
  });
  window.addEventListener('hashchange', navigate);

  try {
    const res = await get('/auth/me');
    // A login may have completed while /auth/me was in flight — never clobber it.
    if (state.user) return;
    if (res.user) {
      showShell(res.user);
      setUserChip();
      await goTo(location.hash || '#/home');
    } else {
      showLogin();
    }
  } catch (e) {
    if (!state.user) showLogin();
  }
}

boot().catch((e) => {
  console.error(e);
  showLogin();
});
