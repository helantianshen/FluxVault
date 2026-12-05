CREATE TABLE console_users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL CHECK (length(username) BETWEEN 1 AND 120),
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
    deleted_at TEXT
) STRICT;

CREATE UNIQUE INDEX idx_console_users_active_name ON console_users(username)
    WHERE deleted_at IS NULL;
ALTER TABLE files ADD COLUMN owner_user_id TEXT REFERENCES console_users(id) ON DELETE RESTRICT;
CREATE INDEX idx_files_console_owner ON files(owner_user_id, created_at DESC, id DESC);
