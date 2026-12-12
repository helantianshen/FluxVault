const BASE_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS administrators (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    username TEXT NOT NULL UNIQUE CHECK (length(username) BETWEEN 1 AND 120),
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  ) STRICT`,
  `CREATE TABLE IF NOT EXISTS api_keys (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    secret_hash TEXT NOT NULL UNIQUE,
    prefix TEXT NOT NULL,
    scopes TEXT NOT NULL CHECK (json_valid(scopes) AND json_type(scopes) = 'array'),
    status TEXT NOT NULL CHECK (status IN ('enabled', 'disabled', 'revoked')),
    expires_at TEXT,
    created_at TEXT NOT NULL
  ) STRICT`,
  `CREATE TABLE IF NOT EXISTS storage_instances (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    provider TEXT NOT NULL CHECK (provider IN ('telegram', 'github', 's3', 'discord', 'huggingface', 'webdav')),
    secret_ref TEXT NOT NULL,
    private_supported INTEGER NOT NULL CHECK (private_supported IN (0, 1)),
    enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
    config_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(config_json)),
    created_at TEXT NOT NULL,
    credentials_enc TEXT NOT NULL DEFAULT ''
  ) STRICT`,
  `CREATE TABLE IF NOT EXISTS console_users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL CHECK (length(username) BETWEEN 1 AND 120),
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
    deleted_at TEXT,
    scopes_json TEXT NOT NULL DEFAULT '["read","upload","delete","share"]',
    allowed_instances_json TEXT,
    instance_scopes_json TEXT,
    disabled INTEGER NOT NULL DEFAULT 0
  ) STRICT`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_console_users_active_name ON console_users(username) WHERE deleted_at IS NULL`,
  `CREATE TABLE IF NOT EXISTS folders (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL CHECK (length(CAST(name AS BLOB)) BETWEEN 1 AND 120),
    parent_id TEXT REFERENCES folders(id) ON DELETE RESTRICT,
    owner_user_id TEXT REFERENCES console_users(id) ON DELETE RESTRICT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  ) STRICT`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_folders_parent_name ON folders(COALESCE(parent_id, ''), name)`,
  `CREATE TABLE IF NOT EXISTS files (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL CHECK (length(CAST(name AS BLOB)) BETWEEN 1 AND 255),
    content_type TEXT NOT NULL,
    size INTEGER NOT NULL DEFAULT 0 CHECK (size >= 0),
    instance_id TEXT NOT NULL REFERENCES storage_instances(id) ON DELETE RESTRICT,
    owner_key_id TEXT REFERENCES api_keys(id) ON DELETE RESTRICT,
    owner_kind TEXT NOT NULL CHECK (owner_kind IN ('system', 'api_key')),
    visibility TEXT NOT NULL CHECK (visibility IN ('public', 'private')),
    state TEXT NOT NULL CHECK (state IN ('pending', 'ready', 'deleting')),
    locator_json TEXT CHECK (locator_json IS NULL OR json_valid(locator_json)),
    last_error TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    name_search TEXT NOT NULL DEFAULT '',
    owner_user_id TEXT REFERENCES console_users(id) ON DELETE RESTRICT,
    folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
    CHECK ((owner_kind = 'system' AND owner_key_id IS NULL) OR (owner_kind = 'api_key' AND owner_key_id IS NOT NULL)),
    CHECK (state <> 'ready' OR locator_json IS NOT NULL)
  ) STRICT`,
  `CREATE TABLE IF NOT EXISTS shares (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    file_ids_json TEXT NOT NULL,
    owner_user_id TEXT REFERENCES console_users(id) ON DELETE SET NULL,
    expires_at TEXT,
    revoked_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    allow_video_play INTEGER NOT NULL DEFAULT 1
  ) STRICT`,
  `CREATE INDEX IF NOT EXISTS idx_shares_code ON shares(code)`,
  `CREATE INDEX IF NOT EXISTS idx_shares_created ON shares(created_at DESC, id DESC)`,
  `CREATE TABLE IF NOT EXISTS upload_sessions (
    id TEXT PRIMARY KEY,
    instance_id TEXT NOT NULL REFERENCES storage_instances(id) ON DELETE CASCADE,
    file_name TEXT NOT NULL,
    content_type TEXT NOT NULL,
    visibility TEXT NOT NULL CHECK (visibility IN ('public', 'private')),
    folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
    owner_user_id TEXT REFERENCES console_users(id) ON DELETE SET NULL,
    total_size INTEGER NOT NULL DEFAULT 0 CHECK (total_size >= 0),
    total_chunks INTEGER NOT NULL CHECK (total_chunks >= 1),
    created_at TEXT NOT NULL
  ) STRICT`,
  `CREATE TABLE IF NOT EXISTS upload_chunks (
    upload_id TEXT NOT NULL REFERENCES upload_sessions(id) ON DELETE CASCADE,
    chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
    remote_key TEXT NOT NULL,
    size INTEGER NOT NULL CHECK (size >= 0),
    PRIMARY KEY (upload_id, chunk_index)
  ) STRICT`,
];

async function columnNames(
  db: D1Database,
  table: string,
): Promise<Set<string>> {
  const res = await db
    .prepare(`PRAGMA table_info(${table})`)
    .all<{ name: string }>();
  return new Set((res.results ?? []).map((r) => r.name));
}

/** 幂等初始化或升级 D1 表结构，省去手动执行 wrangler d1 migrations apply */
export async function ensureD1Schema(db: D1Database): Promise<void> {
  // 已部署的数据库只读检查一次，避免每个冷启动串行提交建表和建索引语句
  const current = await db
    .prepare(
      `
    SELECT
      (SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name IN (
        'administrators','api_keys','storage_instances','console_users','folders',
        'files','shares','upload_sessions','upload_chunks')) = 9
      AND (SELECT count(*) FROM sqlite_master WHERE type = 'index' AND name IN (
        'idx_console_users_active_name','idx_folders_parent_name','idx_shares_code',
        'idx_shares_created','idx_files_owner_created','idx_files_instance_created',
        'idx_files_state_created','idx_files_created','idx_files_console_owner',
        'idx_files_folder_created')) = 10
      AND (SELECT count(*) FROM pragma_table_info('files')
        WHERE name IN ('name_search','owner_user_id','folder_id')) = 3
      AND (SELECT count(*) FROM pragma_table_info('console_users')
        WHERE name IN ('scopes_json','allowed_instances_json','instance_scopes_json','disabled')) = 4
      AND EXISTS (SELECT 1 FROM pragma_table_info('shares') WHERE name = 'allow_video_play')
      AND EXISTS (SELECT 1 FROM pragma_table_info('storage_instances') WHERE name = 'credentials_enc')
      AND EXISTS (SELECT 1 FROM sqlite_master WHERE name = 'storage_instances' AND instr(sql, '''discord'''))
      AS ready
  `,
    )
    .first<number>("ready");
  if (current === 1) return;

  for (const sql of BASE_STATEMENTS) {
    await db.prepare(sql).run();
  }

  const fileCols = await columnNames(db, "files");
  if (!fileCols.has("name_search")) {
    await db
      .prepare(
        "ALTER TABLE files ADD COLUMN name_search TEXT NOT NULL DEFAULT ''",
      )
      .run();
  }
  if (!fileCols.has("owner_user_id")) {
    await db
      .prepare(
        "ALTER TABLE files ADD COLUMN owner_user_id TEXT REFERENCES console_users(id) ON DELETE RESTRICT",
      )
      .run();
  }
  if (!fileCols.has("folder_id")) {
    await db
      .prepare(
        "ALTER TABLE files ADD COLUMN folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL",
      )
      .run();
  }

  await db
    .prepare(
      "CREATE INDEX IF NOT EXISTS idx_files_owner_created ON files(owner_key_id, created_at DESC, id DESC)",
    )
    .run();
  await db
    .prepare(
      "CREATE INDEX IF NOT EXISTS idx_files_instance_created ON files(instance_id, created_at DESC, id DESC)",
    )
    .run();
  await db
    .prepare(
      "CREATE INDEX IF NOT EXISTS idx_files_state_created ON files(state, created_at DESC, id DESC)",
    )
    .run();
  await db
    .prepare(
      "CREATE INDEX IF NOT EXISTS idx_files_created ON files(created_at DESC, id DESC)",
    )
    .run();
  await db
    .prepare(
      "CREATE INDEX IF NOT EXISTS idx_files_console_owner ON files(owner_user_id, created_at DESC, id DESC)",
    )
    .run();
  await db
    .prepare(
      "CREATE INDEX IF NOT EXISTS idx_files_folder_created ON files(folder_id, created_at DESC, id DESC)",
    )
    .run();

  const instCols = await columnNames(db, "storage_instances");
  if (!instCols.has("credentials_enc")) {
    await db
      .prepare(
        "ALTER TABLE storage_instances ADD COLUMN credentials_enc TEXT NOT NULL DEFAULT ''",
      )
      .run();
  }

  const userCols = await columnNames(db, "console_users");
  if (!userCols.has("scopes_json")) {
    await db
      .prepare(
        `ALTER TABLE console_users ADD COLUMN scopes_json TEXT NOT NULL DEFAULT '["read","upload","delete","share"]'`,
      )
      .run();
  }
  if (!userCols.has("allowed_instances_json")) {
    await db
      .prepare(
        "ALTER TABLE console_users ADD COLUMN allowed_instances_json TEXT",
      )
      .run();
  }
  if (!userCols.has("instance_scopes_json")) {
    await db
      .prepare("ALTER TABLE console_users ADD COLUMN instance_scopes_json TEXT")
      .run();
  }
  if (!userCols.has("disabled")) {
    await db
      .prepare(
        "ALTER TABLE console_users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0",
      )
      .run();
  }

  const shareCols = await columnNames(db, "shares");
  if (!shareCols.has("allow_video_play")) {
    await db
      .prepare(
        "ALTER TABLE shares ADD COLUMN allow_video_play INTEGER NOT NULL DEFAULT 1",
      )
      .run();
  }

  const instMeta = await db
    .prepare(
      "SELECT sql FROM sqlite_master WHERE type='table' AND name='storage_instances'",
    )
    .first<{ sql: string }>();
  if (instMeta?.sql && !instMeta.sql.includes("'discord'")) {
    await db.batch([
      db.prepare("PRAGMA foreign_keys = OFF"),
      db.prepare(`CREATE TABLE storage_instances_new (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        provider TEXT NOT NULL CHECK (provider IN ('telegram', 'github', 's3', 'discord', 'huggingface', 'webdav')),
        secret_ref TEXT NOT NULL,
        private_supported INTEGER NOT NULL CHECK (private_supported IN (0, 1)),
        enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
        config_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(config_json)),
        created_at TEXT NOT NULL,
        credentials_enc TEXT NOT NULL DEFAULT ''
      ) STRICT`),
      db.prepare(`INSERT INTO storage_instances_new (id, name, provider, secret_ref, private_supported, enabled, config_json, created_at, credentials_enc)
        SELECT id, name, provider, secret_ref, private_supported, enabled, config_json, created_at, credentials_enc FROM storage_instances`),
      db.prepare("DROP TABLE storage_instances"),
      db.prepare(
        "ALTER TABLE storage_instances_new RENAME TO storage_instances",
      ),
      db.prepare("PRAGMA foreign_keys = ON"),
    ]);
  }
}
