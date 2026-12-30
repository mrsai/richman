CREATE TABLE parent_credentials (
 user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 password_salt TEXT NOT NULL,
 password_hash TEXT NOT NULL,
 updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE trusted_devices (
 token_hash TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 expires_at TEXT NOT NULL
) STRICT;
CREATE INDEX trusted_devices_user ON trusted_devices(user_id,expires_at);
