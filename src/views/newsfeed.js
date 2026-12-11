import { get } from '../api.js';
import { esc, emptyHtml, toastError } from '../ui.js';
import { composerHtml, bindComposer, postCardHtml, bindFeed, CATEGORIES } from '../components/post.js';

export const title = 'Newsfeed';

export async function render(el, params) {
  const view = { q: params.get('q') || '', category: params.get('category') || 'all', page: 1, hasMore: false };

  el.innerHTML = `
    <div class="page-head">
      <div>
        <h1>Newsfeed</h1>
        <p>Không gian chia sẻ, cập nhật và tương tác chung của nhân viên HUB</p>
      </div>
    </div>
    <div class="split">
      <div class="stack">
        <div id="composer-slot"></div>
        <div class="filter-bar">
          <div class="search-box" style="flex:1 1 240px">
            <i class="fa-solid fa-magnifying-glass"></i>
            <input id="feed-search" type="search" placeholder="Tìm bài viết hoặc tên đồng nghiệp…" value="${esc(view.q)}" aria-label="Tìm kiếm bài viết">
          </div>
          <select id="feed-category" aria-label="Lọc theo chủ đề">
            <option value="all">Tất cả chủ đề</option>
            ${[...CATEGORIES, 'Bình chọn']
              .map((c) => `<option value="${esc(c)}" ${view.category === c ? 'selected' : ''}>${esc(c)}</option>`)
              .join('')}
          </select>
        </div>
        <div id="feed-list" class="stack"></div>
        <div id="feed-more" class="center"></div>
      </div>
      <aside class="sticky-side">
        <section class="card">
          <div class="card-head"><h3><i class="fa-solid fa-lightbulb" style="color:var(--brand)"></i> Mẹo sử dụng</h3></div>
          <ul class="small muted" style="margin:0;padding-left:18px;line-height:1.8">
            <li>Dùng <strong>@Tên đồng nghiệp</strong> trong bài viết để gắn thẻ và gửi thông báo.</li>
            <li>Tạo bài <strong>Bình chọn</strong> để thu thập ý kiến nhanh (thuộc Newsfeed, không thuộc HUB Activities).</li>
            <li>Quản trị truyền thông có thể <strong>ghim</strong> bài quan trọng lên đầu bảng tin.</li>
            <li>Bài viết của bạn có thể chỉnh sửa hoặc xóa bất kỳ lúc nào.</li>
          </ul>
        </section>
        <section class="card">
          <div class="card-head"><h3><i class="fa-solid fa-arrow-right" style="color:var(--brand)"></i> Truy cập nhanh</h3></div>
          <div class="stack" style="gap:8px">
            <a class="btn btn-sm" href="#/announcements" style="justify-content:flex-start"><i class="fa-solid fa-bullhorn"></i> Thông báo nội bộ</a>
            <a class="btn btn-sm" href="#/voice" style="justify-content:flex-start"><i class="fa-solid fa-note-sticky"></i> HUB Voice</a>
            <a class="btn btn-sm" href="#/people" style="justify-content:flex-start"><i class="fa-solid fa-user-group"></i> HUB People</a>
          </div>
        </section>
      </aside>
    </div>`;

  const listEl = el.querySelector('#feed-list');
  const moreEl = el.querySelector('#feed-more');
  const slot = el.querySelector('#composer-slot');
  slot.innerHTML = composerHtml();
  bindComposer(slot, () => load(true));
  bindFeed(listEl, { reload: () => load(true) });

  const search = el.querySelector('#feed-search');
  const categorySel = el.querySelector('#feed-category');
  let timer = null;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      view.q = search.value.trim();
      load(true);
    }, 350);
  });
  categorySel.addEventListener('change', () => {
    view.category = categorySel.value;
    load(true);
  });

  async function load(reset) {
    if (reset) {
      view.page = 1;
      listEl.innerHTML = '<div class="skeleton skeleton-card"></div><div class="skeleton skeleton-card"></div>';
      moreEl.innerHTML = '';
    }
    try {
      const qs = new URLSearchParams({ page: String(view.page), q: view.q, category: view.category });
      const data = await get('/posts?' + qs.toString());
      const html = data.posts.map((p) => postCardHtml(p)).join('');
      if (reset) listEl.innerHTML = html || emptyHtml('fa-newspaper', 'Chưa có bài viết phù hợp', 'Thử từ khóa khác hoặc đăng bài mới.');
      else listEl.insertAdjacentHTML('beforeend', html);
      view.hasMore = data.hasMore;
      moreEl.innerHTML = data.hasMore ? '<button class="btn" data-more>Tải thêm bài viết</button>' : '';
      const moreBtn = moreEl.querySelector('[data-more]');
      if (moreBtn)
        moreBtn.addEventListener('click', () => {
          view.page += 1;
          load(false);
        });
    } catch (e) {
      toastError(e);
      listEl.innerHTML = emptyHtml('fa-triangle-exclamation', 'Không tải được bảng tin', e.message);
    }
  }

  await load(true);
}
