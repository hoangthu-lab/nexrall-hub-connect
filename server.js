import { migrate } from './server/lib/db.js';
import { ensureSeed, getSessionUser } from './server/lib/auth.js';
import { json, err } from './server/lib/util.js';

import * as authRoutes from './server/routes/auth.js';
import * as feedRoutes from './server/routes/feed.js';
import * as announcementRoutes from './server/routes/announcements.js';
import * as peopleRoutes from './server/routes/people.js';
import * as activityRoutes from './server/routes/activities.js';
import * as voiceRoutes from './server/routes/voice.js';
import * as knowledgeRoutes from './server/routes/knowledge.js';
import * as miscRoutes from './server/routes/misc.js';
import * as adminRoutes from './server/routes/admin.js';
import * as reportRoutes from './server/routes/reports.js';

const MODULES = [
  authRoutes,
  feedRoutes,
  announcementRoutes,
  peopleRoutes,
  activityRoutes,
  voiceRoutes,
  knowledgeRoutes,
  miscRoutes,
  adminRoutes,
  reportRoutes,
];

export async function handle(request, env) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/')) {
    return new Response('Not found', { status: 404 });
  }
  const method = request.method;
  try {
    await migrate(env);
    await ensureSeed(env);

    const ctx = { request, env, url, method, user: null };
    ctx.user = await getSessionUser(request, env);

    for (const mod of MODULES) {
      const res = await mod.handle(ctx);
      if (res) return res;
    }

    if (!ctx.user) return err('Bạn cần đăng nhập để tiếp tục.', 401);
    return err('Không tìm thấy API yêu cầu.', 404);
  } catch (e) {
    console.error('API_ERROR ' + url.pathname, (e && e.stack) || e);
    return json({ error: 'Đã có lỗi xảy ra, vui lòng thử lại.' }, 500);
  }
}
