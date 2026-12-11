let _migrated = false;

const MIGRATIONS = [
  // v1
  `CREATE TABLE IF NOT EXISTS app_meta (mkey TEXT PRIMARY KEY, value TEXT)`,
  // v2
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    full_name TEXT NOT NULL,
    title TEXT,
    department_id TEXT,
    role TEXT NOT NULL DEFAULT 'employee',
    phone TEXT,
    bio TEXT,
    avatar_key TEXT,
    birthday TEXT,
    joined_at INTEGER,
    status TEXT NOT NULL DEFAULT 'active',
    created_at INTEGER NOT NULL
  )`,
  // v3
  `CREATE TABLE IF NOT EXISTS departments (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    head_name TEXT,
    sort_order INTEGER DEFAULT 0
  )`,
  // v4
  `CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  // v5
  `CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)`,
  // v6
  `CREATE TABLE IF NOT EXISTS posts (
    id TEXT PRIMARY KEY,
    author_id TEXT NOT NULL,
    content TEXT NOT NULL,
    category TEXT DEFAULT 'Chung',
    image_keys TEXT,
    poll_json TEXT,
    is_pinned INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER
  )`,
  // v7
  `CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(created_at DESC)`,
  // v8
  `CREATE TABLE IF NOT EXISTS comments (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL,
    author_id TEXT NOT NULL,
    parent_id TEXT,
    content TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  // v9
  `CREATE INDEX IF NOT EXISTS idx_comments_post ON comments(post_id, created_at)`,
  // v10
  `CREATE TABLE IF NOT EXISTS reactions (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    type TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(post_id, user_id)
  )`,
  // v11
  `CREATE INDEX IF NOT EXISTS idx_reactions_post ON reactions(post_id)`,
  // v12
  `CREATE TABLE IF NOT EXISTS poll_votes (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    option_index INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(post_id, user_id)
  )`,
  // v13
  `CREATE TABLE IF NOT EXISTS announcements (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    priority TEXT NOT NULL DEFAULT 'normal',
    audience_type TEXT NOT NULL DEFAULT 'all',
    audience_json TEXT,
    attachment_key TEXT,
    attachment_name TEXT,
    is_pinned INTEGER NOT NULL DEFAULT 0,
    created_by TEXT NOT NULL,
    published_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  // v14
  `CREATE INDEX IF NOT EXISTS idx_ann_pub ON announcements(published_at DESC)`,
  // v15
  `CREATE TABLE IF NOT EXISTS announcement_recipients (
    id TEXT PRIMARY KEY,
    announcement_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    department_id TEXT,
    read_at INTEGER,
    ack_at INTEGER,
    reminded_at INTEGER,
    UNIQUE(announcement_id, user_id)
  )`,
  // v16
  `CREATE INDEX IF NOT EXISTS idx_annr_user ON announcement_recipients(user_id, announcement_id)`,
  // v17
  `CREATE INDEX IF NOT EXISTS idx_annr_ann ON announcement_recipients(announcement_id)`,
  // v18
  `CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT,
    image_key TEXT,
    starts_at INTEGER NOT NULL,
    ends_at INTEGER,
    location TEXT,
    organizer TEXT,
    registration_deadline INTEGER,
    capacity INTEGER,
    created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  // v19
  `CREATE INDEX IF NOT EXISTS idx_events_start ON events(starts_at)`,
  // v20
  `CREATE TABLE IF NOT EXISTS event_registrations (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(event_id, user_id)
  )`,
  // v21
  `CREATE INDEX IF NOT EXISTS idx_eventreg_event ON event_registrations(event_id)`,
  // v22
  `CREATE TABLE IF NOT EXISTS voice_notes (
    id TEXT PRIMARY KEY,
    author_id TEXT,
    anon_key TEXT,
    is_anonymous INTEGER NOT NULL DEFAULT 0,
    content TEXT NOT NULL,
    category TEXT NOT NULL,
    color TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    hidden INTEGER NOT NULL DEFAULT 0
  )`,
  // v23
  `CREATE INDEX IF NOT EXISTS idx_voice_created ON voice_notes(created_at DESC)`,
  // v24
  `CREATE TABLE IF NOT EXISTS voice_reactions (
    id TEXT PRIMARY KEY,
    note_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    type TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(note_id, user_id)
  )`,
  // v25
  `CREATE TABLE IF NOT EXISTS voice_replies (
    id TEXT PRIMARY KEY,
    note_id TEXT NOT NULL,
    author_id TEXT NOT NULL,
    parent_id TEXT,
    content TEXT NOT NULL,
    is_private INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  )`,
  // v26
  `CREATE INDEX IF NOT EXISTS idx_voice_replies_note ON voice_replies(note_id, created_at)`,
  // v27
  `CREATE TABLE IF NOT EXISTS knowledge_docs (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT,
    category TEXT NOT NULL,
    body TEXT,
    file_key TEXT,
    file_name TEXT,
    file_type TEXT,
    file_size INTEGER,
    external_url TEXT,
    created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER,
    view_count INTEGER NOT NULL DEFAULT 0,
    download_count INTEGER NOT NULL DEFAULT 0
  )`,
  // v28
  `CREATE INDEX IF NOT EXISTS idx_knowledge_cat ON knowledge_docs(category, created_at DESC)`,
  // v29
  `CREATE TABLE IF NOT EXISTS about_sections (
    skey TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    body TEXT,
    image_key TEXT,
    sort_order INTEGER DEFAULT 0,
    updated_at INTEGER
  )`,
  // v30
  `CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    actor_id TEXT,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT,
    link TEXT,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  )`,
  // v31
  `CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, created_at DESC)`,
  // v32
  `CREATE INDEX IF NOT EXISTS idx_users_dept ON users(department_id)`,
];

export async function migrate(env) {
  if (_migrated) return;
  _migrated = true;
  await env.DB.exec(
    'CREATE TABLE IF NOT EXISTS _nx_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL)'
  );
  const { results } = await env.DB.prepare('SELECT version FROM _nx_migrations').all();
  const done = new Set((results || []).map((r) => Number(r.version)));
  for (let v = 1; v <= MIGRATIONS.length; v++) {
    if (done.has(v)) continue;
    try {
      await env.DB.exec(MIGRATIONS[v - 1]);
    } catch (e) {
      const msg = String((e && e.message) || e);
      if (!/already exists|duplicate column name|UNIQUE constraint failed/i.test(msg)) throw e;
    }
    await env.DB.prepare(
      'INSERT INTO _nx_migrations (version, applied_at) VALUES (?,?) ON CONFLICT (version) DO NOTHING'
    )
      .bind(v, Math.floor(Date.now() / 1000))
      .run();
  }
}
