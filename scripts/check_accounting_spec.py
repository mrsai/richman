"""Check the proposed SQLite constraints and integer interest examples."""
import sqlite3
from decimal import Decimal, localcontext
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
db = sqlite3.connect(":memory:")
db.executescript((ROOT / "migrations/0001_initial.sql").read_text())
t = "2026-12-17T00:00:00Z"
d = "2026-12-17"
for family in ("f1", "f2"):
    db.execute("INSERT INTO families(id,timezone,last_interest_date,created_at,updated_at) VALUES (?, 'Asia/Shanghai', ?, ?, ?)", (family, d, t, t))
    for role in ("parent", "child"):
        db.execute("INSERT INTO users(id,family_id,role,display_name,email_normalized,pin_salt,pin_hash,created_at,updated_at) VALUES (?,?,?,?,?,'fixture','fixture',?,?)",
                   (family + role, family, role, role, family + "@example.test" if role == "parent" else None, t, t))
    db.execute("INSERT INTO child_accounts(family_id,child_user_id,principal_cents,annual_rate_ppm,created_at,updated_at) VALUES (?,?,10000,70000,?,?)",
               (family, family + "child", t, t))
db.commit()


def reject(sql, bindings=()):
    try:
        db.execute(sql, bindings)
    except sqlite3.IntegrityError:
        return
    raise AssertionError(sql)


reject("UPDATE child_accounts SET held_cents=10001 WHERE family_id='f1'")
reject("UPDATE child_accounts SET principal_cents=0.5 WHERE family_id='f1'")
reject("UPDATE child_accounts SET child_user_id='f2child' WHERE family_id='f1'")

db.execute("INSERT INTO goals VALUES ('g','f1','f1child','goal',5000,'builtin','star','active',NULL,?,?)", (t, t))
req = "INSERT INTO withdrawal_requests(id,family_id,child_user_id,goal_id,amount_cents,reason,status,created_at) VALUES (?,'f1','f1child','g',5000,'goal','pending',?)"
db.execute(req, ("w1", t))
reject(req, ("w2", t))
reject(req.replace("'f1','f1child'", "'f2','f2child'"), ("w3", t))
db.execute("INSERT INTO tasks(id,family_id,child_user_id,created_by_user_id,origin,title,category,reward_cents,status,created_at) VALUES ('task','f1','f1child','f1parent','parent','test','study',500,'submitted',?)", (t,))
reward = "INSERT INTO ledger_events(id,family_id,child_user_id,event_type,earnings_delta_cents,title,occurred_at,effective_date,actor_user_id,related_task_id) VALUES (?, 'f1','f1child','task_reward',500,'reward',?,?,'f1parent','task')"
reject(reward.replace("'f1','f1child'", "'f2','f2child'").replace("'f1parent'", "'f2parent'"), ("other", t, d))
db.execute(reward, ("paid", t, d))
reject(reward, ("again", t, d))
accrual = "INSERT INTO daily_accruals VALUES ('f1','f1child',?,10000,70000,1,853833,?,0)"
db.execute(accrual, (d, t))
reject(accrual, (d, t))
db.commit()

try:
    with db:
        db.execute("UPDATE child_accounts SET principal_cents=9000 WHERE family_id='f1'")
        db.execute("UPDATE tasks SET status='completed' WHERE id='task' AND status='withdrawn'")
        db.execute("INSERT INTO write_guard VALUES (changes())")
except sqlite3.IntegrityError:
    assert db.execute("SELECT principal_cents FROM child_accounts WHERE family_id='f1'").fetchone() == (10000,)
    assert db.execute("SELECT count(*) FROM write_guard").fetchone() == (0,)
else:
    raise AssertionError("A stale update must fail inside the batch")
assert not db.execute("PRAGMA foreign_key_check").fetchall()

with localcontext() as ctx:
    ctx.prec = 60
    daily = int(((Decimal("1.07") ** (Decimal(1) / 365)) - 1) * 10**15)
    assert daily == 185383341570

for initial, days, expected in [
    (10000, 365, (10699, 965052)),
    (10000, 366, (10701, 948468)),
    (1000, 6, (1001, 112298)),
    (10000, 2, (10003, 707851)),
]:
    principal, carry = initial, 0
    for _ in range(days):
        paid, carry = divmod(principal * daily // 10**9 + carry, 10**6)
        principal += paid
    assert (principal, carry) == expected

print("SQLite constraints, rollback, and four accounting vectors passed")
