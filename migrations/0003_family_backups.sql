CREATE TABLE family_backup_exports (
 family_id TEXT NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
 digest TEXT NOT NULL,
 created_at TEXT NOT NULL,
 PRIMARY KEY(family_id,digest)
) STRICT;
