CREATE TABLE folders (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL CHECK (length(CAST(name AS BLOB)) BETWEEN 1 AND 120),
    parent_id TEXT REFERENCES folders(id) ON DELETE RESTRICT,
    owner_user_id TEXT REFERENCES console_users(id) ON DELETE RESTRICT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX idx_folders_parent_name ON folders(COALESCE(parent_id, ''), name);

ALTER TABLE files ADD COLUMN folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL;
CREATE INDEX idx_files_folder_created ON files(folder_id, created_at DESC, id DESC);
