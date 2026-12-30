PRAGMA foreign_keys = ON;

CREATE TABLE families (
 id TEXT PRIMARY KEY,
 timezone TEXT NOT NULL,
 default_annual_rate_ppm INTEGER NOT NULL DEFAULT 70000 CHECK(default_annual_rate_ppm BETWEEN 0 AND 1000000),
 last_interest_date TEXT NOT NULL,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX families_due ON families(last_interest_date,id);

CREATE TABLE users (
 id TEXT PRIMARY KEY,
 family_id TEXT NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
 role TEXT NOT NULL CHECK(role IN ('parent','child')),
 display_name TEXT NOT NULL CHECK(length(trim(display_name)) BETWEEN 1 AND 40),
 avatar_key TEXT,
 email_normalized TEXT,
 pin_salt TEXT NOT NULL,
 pin_hash TEXT NOT NULL,
 pin_hash_version INTEGER NOT NULL DEFAULT 1,
 is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(family_id,id),
 CHECK((role='parent' AND email_normalized IS NOT NULL) OR role='child')
) STRICT;
CREATE UNIQUE INDEX users_parent_email ON users(email_normalized) WHERE role='parent';
CREATE UNIQUE INDEX users_one_parent_per_family ON users(family_id) WHERE role='parent';
CREATE INDEX users_family_active ON users(family_id,is_active,role);

-- Worker stores hashes of opaque session/action tokens, never raw bearer tokens.
CREATE TABLE auth_sessions (
 id TEXT PRIMARY KEY,
 family_id TEXT NOT NULL,
 user_id TEXT NOT NULL,
 token_hash TEXT NOT NULL UNIQUE,
 expires_at TEXT NOT NULL,
 created_at TEXT NOT NULL,
 last_seen_at TEXT NOT NULL,
 revoked_at TEXT,
 FOREIGN KEY(family_id,user_id) REFERENCES users(family_id,id) ON DELETE RESTRICT
) STRICT;
CREATE INDEX sessions_user_active ON auth_sessions(family_id,user_id,expires_at)
 WHERE revoked_at IS NULL;

CREATE TABLE email_action_tokens (
 id TEXT PRIMARY KEY,
 user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
 email_normalized TEXT NOT NULL,
 purpose TEXT NOT NULL CHECK(purpose IN ('signup','pin_reset','email_change')),
 token_hash TEXT NOT NULL UNIQUE,
 expires_at TEXT NOT NULL,
 consumed_at TEXT,
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 10),
 created_at TEXT NOT NULL
) STRICT;
CREATE INDEX email_tokens_expiry ON email_action_tokens(expires_at);

CREATE TABLE child_accounts (
 family_id TEXT NOT NULL,
 child_user_id TEXT NOT NULL,
 principal_cents INTEGER NOT NULL DEFAULT 0 CHECK(principal_cents>=0),
 earnings_cents INTEGER NOT NULL DEFAULT 0 CHECK(earnings_cents>=0),
 held_cents INTEGER NOT NULL DEFAULT 0 CHECK(held_cents>=0),
 spent_cents INTEGER NOT NULL DEFAULT 0 CHECK(spent_cents>=0),
 annual_rate_ppm INTEGER NOT NULL CHECK(annual_rate_ppm BETWEEN 0 AND 1000000),
 interest_carry_microcents INTEGER NOT NULL DEFAULT 0 CHECK(interest_carry_microcents BETWEEN 0 AND 999999),
 next_annual_rate_ppm INTEGER CHECK(next_annual_rate_ppm BETWEEN 0 AND 1000000),
 account_version INTEGER NOT NULL DEFAULT 0 CHECK(account_version>=0),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 CHECK(held_cents <= principal_cents + earnings_cents),
 PRIMARY KEY(family_id,child_user_id),
 FOREIGN KEY(family_id,child_user_id) REFERENCES users(family_id,id) ON DELETE RESTRICT
) STRICT;

CREATE TABLE goals (
 id TEXT PRIMARY KEY,
 family_id TEXT NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
 child_user_id TEXT NOT NULL,
 title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 100),
 target_cents INTEGER NOT NULL CHECK(target_cents>0),
 image_kind TEXT NOT NULL CHECK(image_kind IN ('builtin','uploaded')),
 image_ref TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','redeemed','archived')),
 redeemed_at TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(family_id,child_user_id,id),
 FOREIGN KEY(family_id,child_user_id) REFERENCES child_accounts(family_id,child_user_id) ON DELETE RESTRICT
) STRICT;
CREATE INDEX goals_child ON goals(family_id,child_user_id,status);

CREATE TABLE uploaded_assets (
 id TEXT PRIMARY KEY,
 family_id TEXT NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
 owner_user_id TEXT NOT NULL,
 storage_key TEXT NOT NULL UNIQUE,
 mime_type TEXT NOT NULL CHECK(mime_type IN ('image/jpeg','image/webp','image/png')),
 byte_size INTEGER NOT NULL CHECK(byte_size BETWEEN 1 AND 5242880),
 width INTEGER NOT NULL CHECK(width BETWEEN 1 AND 4096),
 height INTEGER NOT NULL CHECK(height BETWEEN 1 AND 4096),
 created_at TEXT NOT NULL,
 FOREIGN KEY(family_id,owner_user_id) REFERENCES users(family_id,id) ON DELETE RESTRICT
) STRICT;
CREATE INDEX assets_family_owner ON uploaded_assets(family_id,owner_user_id,created_at);

CREATE TABLE tasks (
 id TEXT PRIMARY KEY,
 family_id TEXT NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
 child_user_id TEXT NOT NULL,
 created_by_user_id TEXT NOT NULL,
 origin TEXT NOT NULL CHECK(origin IN ('parent','child')),
 title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 160),
 category TEXT NOT NULL CHECK(category IN ('chore','study','sport','habit','other')),
 reward_cents INTEGER NOT NULL CHECK(reward_cents>0),
 status TEXT NOT NULL CHECK(status IN ('pending','submitted','completed','withdrawn')),
 reject_reason TEXT,
 created_at TEXT NOT NULL,
 submitted_at TEXT,
 reviewed_at TEXT,
 reviewed_by_user_id TEXT,
 UNIQUE(family_id,child_user_id,id),
 FOREIGN KEY(family_id,child_user_id) REFERENCES child_accounts(family_id,child_user_id) ON DELETE RESTRICT,
 FOREIGN KEY(family_id,created_by_user_id) REFERENCES users(family_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(family_id,reviewed_by_user_id) REFERENCES users(family_id,id) ON DELETE RESTRICT
) STRICT;
CREATE INDEX tasks_inbox ON tasks(family_id,status,created_at);
CREATE INDEX tasks_child_history ON tasks(family_id,child_user_id,created_at);

CREATE TABLE withdrawal_requests (
 id TEXT PRIMARY KEY,
 family_id TEXT NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
 child_user_id TEXT NOT NULL,
 goal_id TEXT,
 amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
 reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 240),
 status TEXT NOT NULL CHECK(status IN ('pending','paid','rejected','cancelled')),
 created_at TEXT NOT NULL,
 reviewed_at TEXT,
 reviewed_by_user_id TEXT,
 UNIQUE(family_id,child_user_id,id),
 FOREIGN KEY(family_id,child_user_id) REFERENCES child_accounts(family_id,child_user_id) ON DELETE RESTRICT,
 FOREIGN KEY(family_id,child_user_id,goal_id) REFERENCES goals(family_id,child_user_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(family_id,reviewed_by_user_id) REFERENCES users(family_id,id) ON DELETE RESTRICT
) STRICT;
CREATE UNIQUE INDEX one_pending_redemption ON withdrawal_requests(family_id,child_user_id,goal_id)
 WHERE goal_id IS NOT NULL AND status='pending';
CREATE INDEX withdrawal_inbox ON withdrawal_requests(family_id,status,created_at);
CREATE INDEX withdrawal_child_history ON withdrawal_requests(family_id,child_user_id,created_at);

CREATE TABLE deposit_requests (
 id TEXT PRIMARY KEY,
 family_id TEXT NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
 child_user_id TEXT NOT NULL,
 amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
 reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 240),
 status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected','cancelled')),
 created_at TEXT NOT NULL,
 reviewed_at TEXT,
 reviewed_by_user_id TEXT,
 FOREIGN KEY(family_id,child_user_id) REFERENCES child_accounts(family_id,child_user_id) ON DELETE RESTRICT,
 FOREIGN KEY(family_id,reviewed_by_user_id) REFERENCES users(family_id,id) ON DELETE RESTRICT
) STRICT;
CREATE UNIQUE INDEX deposit_owner_id ON deposit_requests(family_id,child_user_id,id);
CREATE INDEX deposit_inbox ON deposit_requests(family_id,status,created_at);

CREATE TABLE job_requests (
 id TEXT PRIMARY KEY,
 family_id TEXT NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
 child_user_id TEXT NOT NULL,
 title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 160),
 expected_reward_cents INTEGER NOT NULL CHECK(expected_reward_cents>0),
 status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected','cancelled')),
 created_at TEXT NOT NULL,
 reviewed_at TEXT,
 reviewed_by_user_id TEXT,
 created_task_id TEXT UNIQUE,
 FOREIGN KEY(family_id,child_user_id,created_task_id) REFERENCES tasks(family_id,child_user_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(family_id,child_user_id) REFERENCES child_accounts(family_id,child_user_id) ON DELETE RESTRICT,
 FOREIGN KEY(family_id,reviewed_by_user_id) REFERENCES users(family_id,id) ON DELETE RESTRICT
) STRICT;
CREATE INDEX job_inbox ON job_requests(family_id,status,created_at);

CREATE TABLE task_templates (
 id TEXT PRIMARY KEY,
 family_id TEXT NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
 title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 160),
 category TEXT NOT NULL CHECK(category IN ('chore','study','sport','habit','other')),
 reward_cents INTEGER NOT NULL CHECK(reward_cents>0),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX templates_family ON task_templates(family_id,created_at);

CREATE TABLE ledger_events (
 id TEXT PRIMARY KEY,
 family_id TEXT NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
 child_user_id TEXT NOT NULL,
 event_type TEXT NOT NULL CHECK(event_type IN ('opening_balance','deposit','task_reward','interest','withdrawal','transfer_to_principal','reversal')),
 principal_delta_cents INTEGER NOT NULL DEFAULT 0,
 earnings_delta_cents INTEGER NOT NULL DEFAULT 0,
 spent_delta_cents INTEGER NOT NULL DEFAULT 0,
 title TEXT NOT NULL,
 occurred_at TEXT NOT NULL,
 effective_date TEXT NOT NULL,
 actor_user_id TEXT, -- NULL only for automatic interest
 related_task_id TEXT UNIQUE,
 related_withdrawal_id TEXT UNIQUE,
 related_deposit_id TEXT UNIQUE,
 related_accrual_date TEXT,
 reverses_event_id TEXT UNIQUE,
 UNIQUE(family_id,child_user_id,id),
 FOREIGN KEY(family_id,child_user_id,related_task_id) REFERENCES tasks(family_id,child_user_id,id),
 FOREIGN KEY(family_id,child_user_id,related_withdrawal_id) REFERENCES withdrawal_requests(family_id,child_user_id,id),
 FOREIGN KEY(family_id,child_user_id,related_deposit_id) REFERENCES deposit_requests(family_id,child_user_id,id),
 FOREIGN KEY(family_id,child_user_id,reverses_event_id) REFERENCES ledger_events(family_id,child_user_id,id),
 FOREIGN KEY(family_id,child_user_id,related_accrual_date) REFERENCES daily_accruals(family_id,child_user_id,accrual_date),
 FOREIGN KEY(family_id,child_user_id) REFERENCES child_accounts(family_id,child_user_id) ON DELETE RESTRICT,
 FOREIGN KEY(family_id,actor_user_id) REFERENCES users(family_id,id) ON DELETE RESTRICT,
 CHECK(principal_delta_cents!=0 OR earnings_delta_cents!=0 OR spent_delta_cents!=0),
 CHECK((event_type='interest')=(actor_user_id IS NULL)),
 CHECK((event_type='interest')=(related_accrual_date IS NOT NULL)),
 CHECK((event_type='task_reward')=(related_task_id IS NOT NULL)),
 CHECK((event_type='reversal')=(reverses_event_id IS NOT NULL)),
 CHECK(event_type!='transfer_to_principal' OR (principal_delta_cents>0 AND earnings_delta_cents=-principal_delta_cents))
) STRICT;
CREATE UNIQUE INDEX ledger_accrual_once ON ledger_events(family_id,child_user_id,related_accrual_date) WHERE related_accrual_date IS NOT NULL;
CREATE INDEX ledger_child_timeline ON ledger_events(family_id,child_user_id,effective_date DESC,occurred_at DESC);

CREATE TABLE daily_accruals (
 family_id TEXT NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
 child_user_id TEXT NOT NULL,
 accrual_date TEXT NOT NULL,
 principal_basis_cents INTEGER NOT NULL CHECK(principal_basis_cents>=0),
 rate_ppm INTEGER NOT NULL CHECK(rate_ppm BETWEEN 0 AND 1000000),
 interest_paid_cents INTEGER NOT NULL CHECK(interest_paid_cents>=0),
 carry_microcents INTEGER NOT NULL CHECK(carry_microcents BETWEEN 0 AND 999999),
 created_at TEXT NOT NULL,
 carry_in_microcents INTEGER NOT NULL CHECK(carry_in_microcents BETWEEN 0 AND 999999),
 PRIMARY KEY(family_id,child_user_id,accrual_date),
 FOREIGN KEY(family_id,child_user_id) REFERENCES child_accounts(family_id,child_user_id) ON DELETE RESTRICT
) STRICT;

CREATE TABLE idempotency_keys (
 family_id TEXT NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
 actor_user_id TEXT NOT NULL,
 idempotency_key TEXT NOT NULL,
 request_hash TEXT NOT NULL,
 response_json TEXT NOT NULL,
 created_at TEXT NOT NULL,
 PRIMARY KEY(family_id,actor_user_id,idempotency_key),
 FOREIGN KEY(family_id,actor_user_id) REFERENCES users(family_id,id) ON DELETE RESTRICT
) STRICT;
CREATE INDEX idempotency_age ON idempotency_keys(created_at);

CREATE TABLE learning_progress (
 family_id TEXT NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
 child_user_id TEXT NOT NULL,
 course_item_id TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('started','completed')),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts>=0),
 completed_at TEXT,
 updated_at TEXT NOT NULL,
 PRIMARY KEY(family_id,child_user_id,course_item_id),
 FOREIGN KEY(family_id,child_user_id) REFERENCES child_accounts(family_id,child_user_id) ON DELETE RESTRICT
) STRICT;

CREATE TABLE audit_events (
 id TEXT PRIMARY KEY,
 family_id TEXT NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
 actor_user_id TEXT NOT NULL,
 action TEXT NOT NULL,
 entity_type TEXT NOT NULL,
 entity_id TEXT NOT NULL,
 details_json TEXT NOT NULL DEFAULT '{}',
 occurred_at TEXT NOT NULL,
 FOREIGN KEY(family_id,actor_user_id) REFERENCES users(family_id,id) ON DELETE RESTRICT
) STRICT;
CREATE INDEX audit_family_timeline ON audit_events(family_id,occurred_at DESC);

-- Insert the immediately preceding statement's changes() into this table.
-- Delete the guard row in that same batch. CHECK failure aborts the whole batch.
CREATE TABLE write_guard (
 affected_rows INTEGER NOT NULL CHECK(affected_rows=1)
) STRICT;
