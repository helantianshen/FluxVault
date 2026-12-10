ALTER TABLE console_users ADD COLUMN scopes_json TEXT NOT NULL DEFAULT '["read","upload","delete","share"]';
ALTER TABLE console_users ADD COLUMN allowed_instances_json TEXT;
ALTER TABLE console_users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0;
