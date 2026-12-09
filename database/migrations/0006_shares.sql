CREATE TABLE shares (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    file_ids_json TEXT NOT NULL,
    owner_user_id TEXT REFERENCES console_users(id) ON DELETE SET NULL,
    expires_at TEXT,
    revoked_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX idx_shares_code ON shares(code);
CREATE INDEX idx_shares_created ON shares(created_at DESC, id DESC);
