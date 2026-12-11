import { get, patch, post, uploadFiles } from '../api.js';
import { esc, avatarHtml, toast, toastError, fmtDate, timeAgo, emptyHtml, btnLoading, fmtNum } from '../ui.js';
import { state, roleLabel } from '../state.js';

export const title = 'My Profile';

export async function render(el) {
  const me = state.user;
  const [{ posts }, person] = await Promise.all([get('/posts?author=' + encodeURIComponent(me.id) + '&pageSize=10'), get('/people/' + encodeURIComponent(me.id))]);
  const p = person.person;

  el.innerHTML = `
    <div class="page-head">
      <div><h1>My Profile</h1><p>Hồ sơ cá nhân của bạn trên HUB Connect</p></div>
    </div>
    <div class="split">
      <div class="stack">
        <section class="card">
          <div class="row" style="gap:16px;align-items:flex-start">
            ${avatarHtml(me, 78)}
            <div style="flex:1 1 auto;min-width:0">
              <h2 style="margin:0">${esc(me.full_name)}</h2>
              <div class="muted">${esc(me.title || 'Chưa cập nhật chức vụ')}</div>
              <div class="muted small">${esc(me.department || '')}</div>
              <div class="row mt8" style="gap:6px">
                <span class="chip">${esc(roleLabel(me.role))}</span>
                ${p.joined_at ? `<span class="chip"><i class="fa-solid fa-calendar"></i> Tham gia ${fmtDate(p.joined_at)}</span>` : ''}
              </div>
            </div>
          </div>
          <div class="grid grid-2 mt16">
            <div class="card card-tight"><span class="muted tiny">Email công việc</span><div>${esc(p.email || '')}</div></div>
            <div class="card card-tight"><span class="muted tiny">Điện thoại</span><div>${esc(p.phone || '—')}</div></div>
            <div class="card card-tight"><span class="muted tiny">Ngày sinh</span><div>${esc((p.birthday || '—').replace('-', '/'))}</div></div>
            <div class="card card-tight"><span class="muted tiny">Bài đăng</span><div>${fmtNum(posts.length)}</div></div>
          </div>
          ${p.bio ? `<p class="mt16">${esc(p.bio)}</p>` : '<p class="muted small mt16">Chưa có giới thiệu ngắn.</p>'}
        </section>

        <section class="card">
          <div class="card-head"><h3>Bài đăng của tôi</h3><a class="link" href="#/newsfeed">Tới Newsfeed</a></div>
          ${posts.length
            ? `<div class="stack" style="gap:10px">${posts
                .map(
                  (x) => `<div class="card card-tight">
                    <div class="small">${esc(String(x.content || '').slice(0, 220))}</div>
                    <div class="muted tiny mt8">${timeAgo(x.created_at)} · ${fmtNum(x.reaction_total)} tương tác · ${fmtNum(x.comment_count)} bình luận</div>
                  </div>`
                )
                .join('')}</div>`
            : emptyHtml('fa-pen-to-square', 'Bạn chưa có bài đăng nào', 'Hãy chia sẻ điều gì đó với đồng nghiệp.')}
        </section>
      </div>

      <div class="sticky-side">
        <section class="card">
          <div class="card-head"><h3><i class="fa-solid fa-user-pen" style="color:var(--brand)"></i> Cập nhật thông tin</h3></div>
          <div class="stack" style="gap:10px">
            <label class="field"><span>Họ và tên</span><input type="text" id="pf-name" value="${esc(p.full_name)}"></label>
            <label class="field"><span>Điện thoại công việc</span><input type="text" id="pf-phone" value="${esc(p.phone || '')}"></label>
            <label class="field"><span>Ngày sinh (MM-DD)</span><input type="text" id="pf-birthday" value="${esc(p.birthday || '')}" placeholder="08-15"></label>
            <label class="field"><span>Giới thiệu ngắn</span><textarea id="pf-bio" rows="3">${esc(p.bio || '')}</textarea></label>
            <label class="field"><span>Ảnh đại diện</span><input type="file" id="pf-avatar" accept="image/*"></label>
            <div class="muted tiny">Chức vụ và phòng ban do HR Admin quản lý. Liên hệ phòng Nhân sự nếu cần cập nhật.</div>
            <button class="btn btn-primary" id="pf-save"><i class="fa-solid fa-floppy-disk"></i> Lưu thay đổi</button>
          </div>
        </section>

        <section class="card">
          <div class="card-head"><h3><i class="fa-solid fa-key" style="color:var(--brand)"></i> Đổi mật khẩu</h3></div>
          <div class="stack" style="gap:10px">
            <label class="field"><span>Mật khẩu hiện tại</span><input type="password" id="pw-current" autocomplete="current-password"></label>
            <label class="field"><span>Mật khẩu mới (≥ 8 ký tự)</span><input type="password" id="pw-next" autocomplete="new-password"></label>
            <button class="btn" id="pw-save">Cập nhật mật khẩu</button>
          </div>
        </section>
      </div>
    </div>`;

  el.querySelector('#pf-save').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btnLoading(btn, true, 'Đang lưu…');
    try {
      let avatar_key = me.avatar_key || null;
      const file = el.querySelector('#pf-avatar').files[0];
      if (file) {
        const up = await uploadFiles([file]);
        avatar_key = up.files[0].key;
      }
      const res = await patch('/profile', {
        full_name: el.querySelector('#pf-name').value.trim(),
        phone: el.querySelector('#pf-phone').value.trim(),
        birthday: el.querySelector('#pf-birthday').value.trim(),
        bio: el.querySelector('#pf-bio').value.trim(),
        avatar_key,
      });
      state.user = res.user;
      window.dispatchEvent(new CustomEvent('hc:user-updated'));
      toast('Đã cập nhật hồ sơ cá nhân.', 'success');
      render(el);
    } catch (err) {
      toastError(err);
      btnLoading(btn, false);
    }
  });

  el.querySelector('#pw-save').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const current = el.querySelector('#pw-current').value;
    const next = el.querySelector('#pw-next').value;
    if (next.length < 8) {
      toast('Mật khẩu mới cần tối thiểu 8 ký tự.', 'error');
      return;
    }
    btnLoading(btn, true, 'Đang cập nhật…');
    try {
      await post('/profile/password', { current, next });
      toast('Đã đổi mật khẩu thành công.', 'success');
      el.querySelector('#pw-current').value = '';
      el.querySelector('#pw-next').value = '';
    } catch (err) {
      toastError(err);
    }
    btnLoading(btn, false);
  });
}
