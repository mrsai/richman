CREATE TABLE family_snapshots (
 id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id),
 created_at TEXT NOT NULL, digest TEXT NOT NULL, parts INTEGER NOT NULL,
 expected_id TEXT, state TEXT NOT NULL CHECK(state IN ('pending','legacy','ready')),
 sequence INTEGER, expires_at TEXT, UNIQUE(family_id,sequence)
) STRICT;
CREATE INDEX snapshots_expiry ON family_snapshots(expires_at);
CREATE TABLE snapshot_parts (
 snapshot_id TEXT NOT NULL REFERENCES family_snapshots(id) ON DELETE CASCADE,
 part INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY(snapshot_id,part)
) STRICT;
CREATE TABLE snapshot_heads (
 family_id TEXT PRIMARY KEY, latest TEXT NOT NULL, sequence INTEGER NOT NULL
) STRICT;
CREATE TRIGGER publish_snapshot AFTER UPDATE OF sequence ON family_snapshots
WHEN NEW.sequence IS NOT NULL AND OLD.sequence IS NULL BEGIN
 INSERT INTO snapshot_heads VALUES(NEW.family_id,NEW.id,NEW.sequence)
 ON CONFLICT(family_id) DO UPDATE SET latest=excluded.latest, sequence=excluded.sequence;
 DELETE FROM family_snapshots WHERE family_id=NEW.family_id AND sequence<=NEW.sequence-3;
END;
