CREATE TABLE child_pin_attempts (
 child_user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 window_end INTEGER NOT NULL,
 attempts INTEGER NOT NULL CHECK(attempts BETWEEN 0 AND 5)
) STRICT;
