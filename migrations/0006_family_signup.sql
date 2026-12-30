CREATE TABLE family_recovery (
 user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 code_hash TEXT NOT NULL UNIQUE
) STRICT;

ALTER TABLE uploaded_assets ADD COLUMN thumbnail BLOB
 CHECK(thumbnail IS NULL OR (mime_type='image/webp' AND length(thumbnail)=byte_size AND byte_size<=524288));

CREATE TABLE privacy_requests (
 id TEXT PRIMARY KEY,
 parent_id TEXT NOT NULL REFERENCES users(id),
 contact TEXT NOT NULL,
 message TEXT NOT NULL,
 created_at TEXT NOT NULL
) STRICT;
