import { nowSec } from './util.js';

const ITER = 100000;
const SESSION_TTL = 30 * 24 * 3600;

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));

export async function hashPassword(password, saltB64) {
  const salt = saltB64
    ? Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0))
    : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' },
    key,
    256
  );
  return { hashB64: b64(bits), saltB64: btoa(String.fromCharCode(...salt)) };
}

export async function verifyPassword(password, saltB64, hashB64) {
  const { hashB64: check } = await hashPassword(password, saltB64);
  return check === hashB64;
}

function readToken(request) {
  const auth = request.headers.get('Authorization') || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  const cookie = request.headers.get('Cookie') || '';
  const m = cookie.match(/(?:^|;\s*)hc_session=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

export function sessionCookie(token, maxAge = SESSION_TTL) {
  return `hc_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}

export async function createSession(env, userId) {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const now = nowSec();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    env.DB.prepare('INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?,?,?,?)').bind(
      token,
      userId,
      now + SESSION_TTL,
      now
    ),
  ]);
  return token;
}

export async function destroySession(env, request) {
  const token = readToken(request);
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token=?').bind(token).run();
}

export async function getSessionUser(request, env) {
  const token = readToken(request);
  if (!token) return null;
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.full_name, u.title, u.role, u.department_id, u.phone, u.bio,
      u.avatar_key, u.birthday, u.joined_at, u.status, u.created_at, d.name AS department
     FROM sessions s JOIN users u ON u.id = s.user_id
     LEFT JOIN departments d ON d.id = u.department_id
     WHERE s.token = ? AND s.expires_at > ?`
  )
    .bind(token, nowSec())
    .first();
  if (!row || row.status !== 'active') return null;
  return row;
}

/* ------------------------------------------------------------------ */
/* Demo seed — runs once, recorded in app_meta so it can never re-run. */
/* ------------------------------------------------------------------ */

const DEMO_PASS = 'Hub@2024';

const DEPTS = [
  ['dp-1', 'Ban Giám đốc', 'Định hướng chiến lược và điều hành chung.', 'Nguyễn Minh Anh', 1],
  ['dp-2', 'Phòng Truyền thông', 'Truyền thông nội bộ, thương hiệu và sự kiện.', 'Trần Thu Hà', 2],
  ['dp-3', 'Phòng Nhân sự', 'Tuyển dụng, đào tạo và phát triển nhân sự.', 'Lê Quốc Bảo', 3],
  ['dp-4', 'Phòng Công nghệ', 'Nền tảng số, hạ tầng và sản phẩm công nghệ.', 'Đỗ Hoàng Nam', 4],
  ['dp-5', 'Phòng Nội dung', 'Sản xuất nội dung và vận hành kênh.', 'Phạm Ngọc Anh', 5],
  ['dp-6', 'Phòng Kinh doanh', 'Phát triển thị trường và đối tác.', 'Bùi Tuấn Kiệt', 6],
];

const USERS = [
  ['u-1', 'admin@hub.vn', 'Nguyễn Minh Anh', 'Giám đốc HUB', 'dp-1', 'super_admin', 'Ban Giám đốc'],
  ['u-2', 'comms@hub.vn', 'Trần Thu Hà', 'Trưởng phòng Truyền thông', 'dp-2', 'comms_admin', 'Phòng Truyền thông'],
  ['u-3', 'hr@hub.vn', 'Lê Quốc Bảo', 'Trưởng phòng Nhân sự', 'dp-3', 'hr_admin', 'Phòng Nhân sự'],
  ['u-4', 'an.nguyen@hub.vn', 'Phạm Ngọc Anh', 'Biên tập viên', 'dp-5', 'employee', 'Phòng Nội dung'],
  ['u-5', 'nam.do@hub.vn', 'Đỗ Hoàng Nam', 'Kỹ sư phần mềm', 'dp-4', 'employee', 'Phòng Công nghệ'],
  ['u-6', 'huong.vu@hub.vn', 'Vũ Thanh Hương', 'Chuyên viên truyền thông', 'dp-2', 'employee', 'Phòng Truyền thông'],
  ['u-7', 'kiet.bui@hub.vn', 'Bùi Tuấn Kiệt', 'Chuyên viên kinh doanh', 'dp-6', 'employee', 'Phòng Kinh doanh'],
  ['u-8', 'linh.ngo@hub.vn', 'Ngô Mai Linh', 'Chuyên viên nhân sự', 'dp-3', 'employee', 'Phòng Nhân sự'],
];

const ABOUT_SECTIONS = [
  ['overview', 'Overview — Tổng quan', 1],
  ['story', 'Our Story — Lịch sử hình thành', 2],
  ['vision', 'Vision — Tầm nhìn', 3],
  ['mission', 'Mission — Sứ mệnh', 4],
  ['values', 'Core Values — Giá trị cốt lõi', 5],
  ['structure', 'Organization Structure — Cơ cấu tổ chức', 6],
  ['areas', 'Business Areas — Lĩnh vực hoạt động', 7],
  ['leadership', 'Leadership — Ban lãnh đạo', 8],
  ['contact', 'Contact — Liên hệ', 9],
];

let _seedPromise = null;

export async function ensureSeed(env) {
  // One seed run per isolate: concurrent cold-start requests await the same promise
  // instead of racing each other into duplicate-INSERT errors.
  if (!_seedPromise) {
    _seedPromise = seedOnce(env).catch((e) => {
      _seedPromise = null;
      throw e;
    });
  }
  return _seedPromise;
}

async function seedOnce(env) {
  const flag = await env.DB.prepare("SELECT value FROM app_meta WHERE mkey='seeded'").first();
  if (flag) return;
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first();
  if (count && Number(count.n) > 0) {
    await env.DB.prepare("INSERT INTO app_meta (mkey,value) VALUES ('seeded','1') ON CONFLICT (mkey) DO UPDATE SET value='1'").run();
    return;
  }

  const now = nowSec();
  const d = (days) => now - Math.round(days * 86400);
  const day = 86400;
  const pad = (n) => String(n).padStart(2, '0');
  const today = new Date();
  const mm = pad(today.getMonth() + 1);
  const { hashB64, saltB64 } = await hashPassword(DEMO_PASS);
  const stmts = [];

  for (const [id, name, desc, head, order] of DEPTS) {
    stmts.push(
      env.DB.prepare('INSERT INTO departments (id,name,description,head_name,sort_order) VALUES (?,?,?,?,?)').bind(
        id, name, desc, head, order
      )
    );
  }

  const birthdays = [`${mm}-08`, '03-21', `${mm}-26`, '07-14', '11-02', '05-19', '09-30', '12-11'];
  USERS.forEach((u, i) => {
    const [id, email, fullName, title, deptId, role, deptName] = u;
    stmts.push(
      env.DB.prepare(
        `INSERT INTO users (id,email,password_hash,salt,full_name,title,department_id,role,phone,bio,avatar_key,birthday,joined_at,status,created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      ).bind(
        id, email, hashB64, saltB64, fullName, title, deptId, role,
        '09' + (10000000 + i * 111111), `${title} — ${deptName}. Thành viên của HUB.`,
        null, birthdays[i], i < 3 ? d(400) : d(120 - i * 10), 'active', d(400)
      )
    );
  });

  for (const [key, title, order] of ABOUT_SECTIONS) {
    stmts.push(
      env.DB.prepare('INSERT INTO about_sections (skey,title,body,image_key,sort_order) VALUES (?,?,?,?,?)').bind(
        key, title, '', null, order
      )
    );
  }

  // Posts
  const posts = [
    ['p-1', 'u-2', 'Chào mừng cả nhà đến với HUB Connect! 🎉\nĐây là không gian chung để chúng ta cập nhật thông tin, chia sẻ câu chuyện và kết nối với nhau mỗi ngày. Hãy thử đăng một bài viết đầu tiên và gắn thẻ đồng nghiệp của bạn nhé.', 'Thông tin', null, null, 1, d(2)],
    ['p-2', 'u-3', 'Tháng này HUB có 2 thành viên sinh nhật. Cả nhà để lại lời chúc trong phần bình luận nhé! 🎂', 'Ghi nhận', JSON.stringify(['https://pub-84c3902526ad4c82b488275b43b39e3a.r2.dev/agent-assets/124787883680407552/55474adc-9897-460f-9a2b-5c80983176ce.jpeg']), null, 0, d(1)],
    ['p-3', 'u-2', 'Cả nhà dành 30 giây bình chọn giúp phòng Truyền thông chọn chủ đề cho buổi sinh hoạt tháng tới nhé!', 'Bình chọn', null, JSON.stringify({ question: 'Chủ đề sinh hoạt tháng tới?', options: ['Kỹ năng thuyết trình', 'Ứng dụng AI trong công việc', 'Team building ngoài trời'] }), 0, d(0.4)],
    ['p-4', 'u-5', 'Mình vừa hoàn thiện bộ tài liệu hướng dẫn dùng các công cụ nội bộ, đã đưa lên HUB Knowledge ở mục Tool Guides. Bạn nào cần hỗ trợ thêm thì nhắn mình nhé.', 'Hỏi đáp', null, null, 0, d(0.2)],
  ];
  for (const p of posts) {
    stmts.push(
      env.DB.prepare(
        'INSERT INTO posts (id,author_id,content,category,image_keys,poll_json,is_pinned,created_at) VALUES (?,?,?,?,?,?,?,?)'
      ).bind(...p)
    );
  }

  // Comments + reactions on demo posts
  stmts.push(
    env.DB.prepare('INSERT INTO comments (id,post_id,author_id,parent_id,content,created_at) VALUES (?,?,?,?,?,?)').bind(
      'c-1', 'p-1', 'u-4', null, 'Tuyệt vời, cuối cùng cũng có một nơi để cả nhà cập nhật thông tin! 👏', d(1.5)
    )
  );
  stmts.push(
    env.DB.prepare('INSERT INTO comments (id,post_id,author_id,parent_id,content,created_at) VALUES (?,?,?,?,?,?)').bind(
      'c-2', 'p-1', 'u-2', 'c-1', 'Cảm ơn An nhé, nhớ ghé HUB Voice dán ghi chú nữa nha!', d(1.4)
    )
  );
  for (const [id, pid, uid, type] of [
    ['r-1', 'p-1', 'u-4', 'love'],
    ['r-2', 'p-1', 'u-5', 'like'],
    ['r-3', 'p-1', 'u-6', 'celebrate'],
    ['r-4', 'p-2', 'u-4', 'love'],
    ['r-5', 'p-2', 'u-7', 'like'],
    ['r-6', 'p-4', 'u-2', 'support'],
  ]) {
    stmts.push(
      env.DB.prepare('INSERT INTO reactions (id,post_id,user_id,type,created_at) VALUES (?,?,?,?,?)').bind(
        id, pid, uid, type, d(1)
      )
    );
  }

  // Announcements
  const anns = [
    ['a-1', 'Thông báo lịch nghỉ lễ và chế độ trực vận hành', 'Kính gửi toàn thể cán bộ nhân viên HUB,\n\nTrong dịp lễ sắp tới, HUB sẽ nghỉ theo lịch chung của VTV. Các phòng ban cần phân công nhân sự trực vận hành và gửi danh sách về phòng Nhân sự trước ngày nghỉ 02 ngày.\n\nTrân trọng.', 'urgent', 'all', null, 0, 'u-1', d(0.6)],
    ['a-2', 'Cập nhật quy trình gửi yêu cầu truyền thông nội bộ', 'Từ tháng này, mọi yêu cầu truyền thông nội bộ sẽ được tiếp nhận qua HUB Connect (mục Newsfeed & Announcements) thay vì gửi email rời.\n\nVui lòng đọc kỹ hướng dẫn trước khi gửi yêu cầu.', 'important', 'all', null, 1, 'u-2', d(3)],
    ['a-3', 'Kế hoạch đào tạo nội bộ quý này', 'Phòng Nhân sự thông báo kế hoạch đào tạo nội bộ trong quý, bao gồm các buổi chia sẻ kỹ năng và hướng dẫn sử dụng công cụ nội bộ.\n\nChi tiết lịch đào tạo sẽ được cập nhật trong mục HUB Activities.', 'normal', 'all', null, 0, 'u-3', d(6)],
  ];
  for (const a of anns) {
    stmts.push(
      env.DB.prepare(
        `INSERT INTO announcements (id,title,body,priority,audience_type,audience_json,is_pinned,created_by,published_at,created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`
      ).bind(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], a[8], a[8])
    );
    USERS.forEach((u) => {
      const readAt = u[0] === 'u-4' ? null : a[8] + 3600;
      const ackAt = u[0] === 'u-4' || u[0] === 'u-7' ? null : readAt + 1800;
      stmts.push(
        env.DB.prepare(
          'INSERT INTO announcement_recipients (id,announcement_id,user_id,department_id,read_at,ack_at) VALUES (?,?,?,?,?,?)'
        ).bind(crypto.randomUUID(), a[0], u[0], u[4], readAt, ackAt)
      );
    });
  }

  // Events
  const events = [
    ['e-1', 'HUB Town Hall — Gặp gỡ & chia sẻ định hướng', 'Buổi gặp gỡ toàn bộ nhân viên HUB để lắng nghe chia sẻ từ Ban Giám đốc về định hướng hoạt động và các cột mốc sắp tới.', 'https://pub-84c3902526ad4c82b488275b43b39e3a.r2.dev/agent-assets/124787883680407552/64ceaf7f-b782-4876-a8de-f69631bef893.jpeg', now + 6 * day, now + 6 * day + 7200, 'Hội trường tầng 5, VTV', 'Ban Giám đốc', now + 3 * day, 120],
    ['e-2', 'Workshop: Ứng dụng AI trong công việc hằng ngày', 'Buổi workshop thực hành cùng phòng Công nghệ, hướng dẫn ứng dụng các công cụ AI vào công việc biên tập, sản xuất và vận hành.', 'https://pub-84c3902526ad4c82b488275b43b39e3a.r2.dev/agent-assets/124787883680407552/66d4ec39-55a9-4555-b48d-fdec9d5f3ce2.jpeg', now + 11 * day, now + 11 * day + 10800, 'Phòng họp A2', 'Phòng Công nghệ', now - 1 * day, 30],
    ['e-3', 'Team building HUB — Kết nối & sáng tạo', 'Một ngày trải nghiệm ngoài trời cùng đồng nghiệp: các hoạt động nhóm, trò chơi kết nối và tổng kết hoạt động nội bộ.', 'https://pub-84c3902526ad4c82b488275b43b39e3a.r2.dev/agent-assets/124787883680407552/b09370d3-18d6-4c50-b229-ff91342894fd.jpeg', now - 12 * day, now - 12 * day + 21600, 'Khu du lịch sinh thái Hồ Tây', 'Phòng Nhân sự', now - 18 * day, 80],
  ];
  for (const e of events) {
    stmts.push(
      env.DB.prepare(
        `INSERT INTO events (id,title,description,image_key,starts_at,ends_at,location,organizer,registration_deadline,capacity,created_by,created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
      ).bind(e[0], e[1], e[2], e[3], e[4], e[5], e[6], e[7], e[8], e[9], 'u-3', d(20))
    );
  }
  for (const [id, ev, usr] of [
    ['er-1', 'e-1', 'u-4'],
    ['er-2', 'e-1', 'u-5'],
    ['er-3', 'e-1', 'u-6'],
    ['er-4', 'e-3', 'u-4'],
    ['er-5', 'e-3', 'u-7'],
  ]) {
    stmts.push(
      env.DB.prepare('INSERT INTO event_registrations (id,event_id,user_id,created_at) VALUES (?,?,?,?)').bind(
        id, ev, usr, d(10)
      )
    );
  }

  // Voice notes (2 anonymous — author_id stays NULL, no identity link stored)
  const notes = [
    ['v-1', 'u-6', 0, 'Cảm ơn anh Nam phòng Công nghệ đã hỗ trợ cả team xử lý sự cố hệ thống lúc 11 giờ đêm. Rất chuyên nghiệp và tận tâm!', 'appreciation', 'yellow', d(1)],
    ['v-2', null, 1, 'Mình nghĩ HUB nên có thêm một buổi chia sẻ hằng tháng để các phòng ban hiểu hơn về công việc của nhau.', 'ideas', 'blue', d(0.8)],
    ['v-3', 'u-4', 0, 'Một lời nhắn nhỏ: nếu được, cả nhà mình hạn chế họp sau 17h30 để cân bằng công việc và cuộc sống nhé.', 'feedback', 'pink', d(0.5)],
    ['v-4', null, 1, 'Ngày đầu tiên ở HUB mình khá bỡ ngỡ nhưng được cả phòng chỉ dẫn rất nhiệt tình. Cảm ơn mọi người nhiều!', 'sharing', 'green', d(0.3)],
    ['v-5', 'u-7', 0, 'Ý tưởng: mỗi quý tổ chức một buổi "demo day" để các nhóm khoe sản phẩm nhỏ mình đang làm.', 'ideas', 'orange', d(0.1)],
  ];
  for (const n of notes) {
    stmts.push(
      env.DB.prepare(
        'INSERT INTO voice_notes (id,author_id,anon_key,is_anonymous,content,category,color,created_at) VALUES (?,?,?,?,?,?,?,?)'
      ).bind(n[0], n[1], n[2] ? crypto.randomUUID() : null, n[2], n[3], n[4], n[5], n[6])
    );
  }
  for (const [id, noteId, uid, type] of [
    ['vr-1', 'v-1', 'u-4', 'love'],
    ['vr-2', 'v-1', 'u-7', 'like'],
    ['vr-3', 'v-2', 'u-4', 'support'],
    ['vr-4', 'v-4', 'u-6', 'celebrate'],
  ]) {
    stmts.push(
      env.DB.prepare('INSERT INTO voice_reactions (id,note_id,user_id,type,created_at) VALUES (?,?,?,?,?)').bind(
        id, noteId, uid, type, d(0.5)
      )
    );
  }
  stmts.push(
    env.DB.prepare('INSERT INTO voice_replies (id,note_id,author_id,parent_id,content,is_private,created_at) VALUES (?,?,?,?,?,?,?)').bind(
      'vrep-1', 'v-1', 'u-5', null, 'Cảm ơn Hương nhiều, đó là việc của cả team mà!', 0, d(0.5)
    )
  );

  // Knowledge docs
  const docs = [
    ['k-1', 'Sổ tay nhân viên HUB (Employee Handbook)', 'Tổng hợp các quy định chung, văn hóa làm việc và thông tin cần biết cho nhân viên mới.', 'handbook', 'Nội dung sổ tay nhân viên đang được cập nhật bởi phòng Nhân sự.', 1],
    ['k-2', 'Quy định sử dụng công cụ và tài khoản nội bộ', 'Hướng dẫn cấp phát, sử dụng và bảo mật tài khoản làm việc.', 'policies', 'Tài liệu mẫu: quy định bảo mật tài khoản, thời gian đổi mật khẩu và trách nhiệm của người dùng.', 1],
    ['k-3', 'Quy trình gửi yêu cầu truyền thông nội bộ', 'Các bước gửi và xử lý yêu cầu truyền thông qua HUB Connect.', 'workflows', 'Bước 1: Xác định mục tiêu nội dung.\nBước 2: Gửi yêu cầu cho phòng Truyền thông.\nBước 3: Duyệt nội dung và phát hành.', 1],
    ['k-4', 'Hướng dẫn sử dụng các công cụ nội bộ', 'Tài liệu hướng dẫn nhanh các công cụ làm việc nhóm đang dùng tại HUB.', 'tools', 'Danh sách công cụ, cách đăng nhập và các lưu ý khi sử dụng.', 1],
  ];
  for (const doc of docs) {
    stmts.push(
      env.DB.prepare(
        `INSERT INTO knowledge_docs (id,title,description,category,body,created_by,created_at,updated_at,view_count,download_count)
         VALUES (?,?,?,?,?,?,?,?,?,?)`
      ).bind(doc[0], doc[1], doc[2], doc[3], doc[4], 'u-2', d(8), d(8), 0, 0)
    );
  }

  // Notifications for the demo employee
  stmts.push(
    notifyStmt(env, 'u-4', {
      actor_id: 'u-2',
      type: 'announcement',
      title: 'Thông báo khẩn: lịch nghỉ lễ',
      body: 'Bạn có một thông báo khẩn cần xác nhận đã đọc.',
      link: '#/announcements',
    })
  );
  stmts.push(
    notifyStmt(env, 'u-4', {
      actor_id: 'u-6',
      type: 'comment',
      title: 'Vũ Thanh Hương đã bình luận bài viết của bạn',
      body: 'Cảm ơn An nhé, nhớ ghé HUB Voice...',
      link: '#/newsfeed',
    })
  );

  try {
    await env.DB.batch(stmts);
  } catch (e) {
    // Another isolate may have seeded concurrently — a duplicate key means the data is there.
    if (!/UNIQUE|constraint/i.test(String((e && e.message) || e))) throw e;
  }
  await env.DB.prepare("INSERT INTO app_meta (mkey,value) VALUES ('seeded','1') ON CONFLICT (mkey) DO UPDATE SET value='1'").run();
}
