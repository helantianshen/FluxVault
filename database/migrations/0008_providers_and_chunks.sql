PRAGMA foreign_keys = OFF;

CREATE TABLE storage_instances_new (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    provider TEXT NOT NULL CHECK (provider IN ('telegram', 'github', 's3', 'discord', 'huggingface', 'webdav')),
    secret_ref TEXT NOT NULL,
    private_supported INTEGER NOT NULL CHECK (private_supported IN (0, 1)),
    enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
    config_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(config_json)),
    created_at TEXT NOT NULL,
    credentials_enc TEXT NOT NULL DEFAULT ''
) STRICT;

INSERT INTO storage_instances_new (id, name, provider, secret_ref, private_supported, enabled, config_json, created_at, credentials_enc)
SELECT id, name, provider, secret_ref, private_supported, enabled, config_json, created_at, credentials_enc FROM storage_instances;

DROP TABLE storage_instances;
ALTER TABLE storage_instances_new RENAME TO storage_instances;

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS upload_sessions (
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
) STRICT;

CREATE TABLE IF NOT EXISTS upload_chunks (
    upload_id TEXT NOT NULL REFERENCES upload_sessions(id) ON DELETE CASCADE,
    chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
    remote_key TEXT NOT NULL,
    size INTEGER NOT NULL CHECK (size >= 0),
    PRIMARY KEY (upload_id, chunk_index)
) STRICT;
