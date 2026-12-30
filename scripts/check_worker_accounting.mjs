import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { mock } from 'node:test'
import {db,handle,scheduled,requiredLabs,moduleUrl,root} from './worker_fixture.mjs'
// Local WebCrypto does not enforce the hosted Workers limit.
const deriveBits=crypto.subtle.deriveBits.bind(crypto.subtle)
mock.method(crypto.subtle,'deriveBits',(algorithm,...args)=>{
  if(algorithm.name==='PBKDF2')assert.ok(algorithm.iterations<=100_000)
  return deriveBits(algorithm,...args)
})
mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-17T16:01:00Z') })
let sentCode = null
globalThis.fetch = async (_input, init) => {
  const body = JSON.parse(init.body)
  sentCode = body.text.match(/\d{6}/)?.[0] ?? null
  return new Response(JSON.stringify({ id: 'email-test' }), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

try {
  const now = new Date().toISOString()
  const yesterday = '2026-12-17'
  const family = 'family-1'
  const parent = 'parent-1'
  const child = 'child-1'
  const parentToken = 'parent-token'
  const childToken = 'child-token'
  const tokenHash = token => createHash('sha256').update(token).digest('hex')
  await db.batch([
    db.prepare('INSERT INTO families(id,timezone,last_interest_date,created_at,updated_at) VALUES(?,?,?,?,?)')
      .bind(family, 'Asia/Shanghai', yesterday, now, now),
    db.prepare("INSERT INTO users(id,family_id,role,display_name,email_normalized,pin_salt,pin_hash,created_at,updated_at) VALUES(?,?,'parent','Parent','parent@example.test','salt','hash',?,?)")
      .bind(parent, family, now, now),
    db.prepare("INSERT INTO users(id,family_id,role,display_name,pin_salt,pin_hash,created_at,updated_at) VALUES(?,?,'child','Child','salt','hash',?,?)")
      .bind(child, family, now, now),
    db.prepare('INSERT INTO child_accounts(family_id,child_user_id,principal_cents,earnings_cents,annual_rate_ppm,created_at,updated_at) VALUES(?,?,10000,2000,0,?,?)')
      .bind(family, child, now, now),
    db.prepare('INSERT INTO auth_sessions(id,family_id,user_id,token_hash,expires_at,created_at,last_seen_at) VALUES(?,?,?,?,?,?,?)')
      .bind('parent-session', family, parent, tokenHash(parentToken), '2099-01-01T00:00:00.000Z', now, now),
    db.prepare('INSERT INTO auth_sessions(id,family_id,user_id,token_hash,expires_at,created_at,last_seen_at) VALUES(?,?,?,?,?,?,?)')
      .bind('child-session', family, child, tokenHash(childToken), '2099-01-01T00:00:00.000Z', now, now),
  ])

  const call = async (token, path, key, body, settings = {}) => {
    const response = await handle(new Request(`http://localhost${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Idempotency-Key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }), { DB: db, APP_ORIGIN: 'http://localhost:3000', ...settings })
    return { status: response.status, body: await response.json() }
  }
  const authCall = async (path, body, settings = {}) => {
    const response = await handle(new Request(`http://localhost${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }), { DB: db, APP_ORIGIN: 'http://localhost:3000', RESEND_API_KEY: 're_test', ...settings })
    return { status: response.status, body: await response.json() }
  }
  const dashboard = async (token, path = '/api/parent/dashboard') => {
    const headers = { Origin: 'http://localhost:3000' }
    if (token) headers.Authorization = `Bearer ${token}`
    const response = await handle(new Request(`http://localhost${path}`, { headers }), {
      DB: db, APP_ORIGIN: 'http://localhost:3000',
    })
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), headers.Origin)
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    return { status: response.status, body: await response.json() }
  }
  const account = async () => ({
    ...db.prepare('SELECT principal_cents,earnings_cents,held_cents,spent_cents FROM child_accounts WHERE family_id=? AND child_user_id=?')
      .bind(family, child).first(),
  })

  const env = { DB: db, APP_ORIGIN: 'http://localhost:3000' }
  const policyResponse = await handle(new Request('http://localhost/api/privacy'), env)
  const policy = await policyResponse.json()
  assert.equal(policy.draft, true)
  const privacyPage = await handle(new Request('http://localhost/privacy'), env)
  assert.equal(privacyPage.status, 200)
  assert.match(await privacyPage.text(), /儿童个人信息保护规则/)
  const ready = await handle(new Request('http://localhost/api/health'), env)
  assert.deepEqual(await ready.json(), {ok:true,database:'ready',deployment:'local'})
  const live = await handle(new Request('https://richman.test/api/health'), {...env, DEPLOYMENT:'production'})
  assert.deepEqual(await live.json(), {ok:true,database:'ready',deployment:'production'})

  const signup = { email: 'new@example.com', displayName: 'New Parent', pin: '123456', password: 'local test password' }
  assert.equal((await authCall('/api/auth/signup/request', signup)).status, 400)
  assert.equal((await authCall('/api/auth/signup/request', {...signup, privacyVersion:'old-version'})).status, 400)
  assert.equal((await authCall('/api/auth/signup/request', {...signup, privacyVersion:policy.version}, {DEPLOYMENT:'production'})).status, 503)
  assert.equal((await authCall('/api/auth/signup/request', {...signup, privacyVersion:policy.version}, {DEPLOYMENT:'production',PUBLIC_SIGNUP:'true'})).status, 503)
  assert.equal(db.prepare('SELECT id FROM users WHERE email_normalized=?').bind(signup.email).first(), null)
  assert.equal(sentCode, null)
  let result = await authCall('/api/auth/signup/request', {...signup, privacyVersion:policy.version})
  assert.deepEqual(result, { status: 200, body: { ok: true, expiresInSeconds: 600 } })
  assert.equal(typeof sentCode, 'string')
  result = await authCall('/api/auth/signup/verify', { email: 'new@example.com', code: sentCode })
  assert.equal(result.status, 201)
  assert.equal(result.body.user.displayName, 'New Parent')
  const consent = userId => ({...db.prepare('SELECT privacy_policy_version,privacy_accepted_at,privacy_accepted_by FROM users WHERE id=?').bind(userId).first()})
  assert.deepEqual(consent(result.body.user.id), {privacy_policy_version:policy.version,privacy_accepted_at:now,privacy_accepted_by:result.body.user.id})
  assert.equal(typeof result.body.token, 'string')
  const trustedUnlock = result.body.unlock
  const otherToken = result.body.token
  const otherFamily = result.body.user.familyId
  const emptyDashboard = await dashboard(otherToken)
  assert.equal(emptyDashboard.status, 200)
  assert.equal(emptyDashboard.body.family.id, otherFamily)
  assert.equal(emptyDashboard.body.family.parentDisplayName, 'New Parent')
  assert.deepEqual(emptyDashboard.body.children, [])
  assert.deepEqual(emptyDashboard.body.inbox, [])

  const childInput = { displayName: 'New Child', pin: '012345', guardianPrivacyVersion:policy.version }
  assert.equal((await call(otherToken, '/api/children', 'create-child', {...childInput, guardianPrivacyVersion:''})).status, 400)
  const created = await call(otherToken, '/api/children', 'create-child', childInput)
  assert.equal(created.status, 201)
  assert.deepEqual(consent(created.body.id), {privacy_policy_version:policy.version,privacy_accepted_at:now,privacy_accepted_by:result.body.user.id})
  assert.deepEqual(Object.keys(created.body).sort(), ['displayName', 'id', 'ok'])
  assert.deepEqual(await call(otherToken, '/api/children', 'create-child', childInput), created)
  assert.equal((await call(otherToken, '/api/children', 'create-child', { ...childInput, pin: '543210' })).status, 409)
  assert.equal((await call(childToken, '/api/children', 'create-child', childInput)).status, 403)
  const otherDashboard = await dashboard(otherToken)
  assert.deepEqual(otherDashboard.body.children.map(child => child.id), [created.body.id])
  const childLoginInput = { childId: created.body.id, pin: childInput.pin }
  assert.equal((await authCall('/api/auth/child/login', { ...childLoginInput, childId: parent })).status, 401)
  const childLogin = await authCall('/api/auth/child/login', childLoginInput)
  assert.equal(childLogin.status, 200)
  assert.equal(childLogin.body.user.role, 'child')
  assert.equal(childLogin.body.user.familyId, otherFamily)
  const newChildToken = childLogin.body.token
  const childOverview = await dashboard(newChildToken, `/api/child/account?childId=${child}&familyId=${family}`)
  assert.deepEqual(childOverview.body.account, {
    id: created.body.id, displayName: childInput.displayName, avatarKey: null, principalCents: 0,
    earningsCents: 0, heldCents: 0, spentCents: 0, annualRatePpm: 70000, remainder: 0, balanceCents: 0, availableCents: 0,
  })
  assert.equal((await dashboard(otherToken, '/api/child/account')).status, 403)
  assert.equal((await dashboard(otherToken, '/api/child/tasks')).status, 403)
  assert.equal((await dashboard(newChildToken)).status, 403)
  assert.deepEqual((await dashboard(newChildToken, '/api/child/tasks')).body.tasks, [])
  assert.equal((await call(newChildToken, `/api/children/${child}/transfers`, 'wrong-child', { amount: 3 })).status, 403)
  for (let i = 0; i < 5; i++) {
    assert.equal((await authCall('/api/auth/child/login', { ...childLoginInput, pin: '543210' })).status, 401)
  }
  assert.equal((await authCall('/api/auth/child/login', childLoginInput)).status, 429)
  db.prepare('UPDATE child_pin_attempts SET window_end=0 WHERE child_user_id=?').bind(created.body.id).run()
  assert.equal((await authCall('/api/auth/child/login', childLoginInput)).status, 200)

  result = await authCall('/api/auth/login', { email: 'new@example.com', password: 'local test password' })
  assert.equal(result.status, 200)
  const loginToken = result.body.token
  result = await authCall('/api/auth/login', { email: 'new@example.com', unlock: trustedUnlock, pin: '000000' })
  assert.equal(result.status, 401)
  const logoutResponse = await handle(new Request('http://localhost/api/auth/logout', {
    method: 'POST',
    headers: { Authorization: `Bearer ${loginToken}` },
  }), { DB: db, APP_ORIGIN: 'http://localhost:3000', RESEND_API_KEY: 're_test' })
  assert.equal(logoutResponse.status, 200)
  const loggedOut = await db.prepare('SELECT revoked_at IS NOT NULL AS revoked FROM auth_sessions WHERE token_hash=?').bind(tokenHash(loginToken)).first()
  assert.equal(loggedOut?.revoked, 1)
  const afterLogout = await handle(new Request('http://localhost/api/account', {
    headers: { Authorization: `Bearer ${loginToken}` },
  }), { DB: db, APP_ORIGIN: 'http://localhost:3000', RESEND_API_KEY: 're_test' })
  assert.equal(afterLogout.status, 401)
  assert.equal((await dashboard(loginToken)).status, 401)
  assert.equal((await dashboard()).status, 401)
  assert.equal((await dashboard(childToken)).status, 403)

  result = await call(parentToken, `/api/children/${child}/deposits`, 'deposit-1', { amount: 100.25, title: 'Cash received' })
  assert.equal(result.status, 200, JSON.stringify(result))
  assert.deepEqual(await account(), { principal_cents: 20025, earnings_cents: 2000, held_cents: 0, spent_cents: 0 })
  assert.equal(db.prepare("SELECT effective_date FROM ledger_events WHERE event_type='deposit'").first().effective_date, '2026-12-18')
  result = await call(parentToken, `/api/children/${child}/deposits`, 'deposit-1', { amount: 100.25, title: 'Cash received' })
  assert.equal(result.status, 200)
  assert.equal((await db.prepare("SELECT count(*) AS n FROM ledger_events WHERE event_type='deposit'").first()).n, 1)

  await db.batch([
    db.prepare("INSERT INTO deposit_requests(id,family_id,child_user_id,amount_cents,reason,status,created_at) VALUES(?,?,?,250,'Birthday cash','pending',?)")
      .bind('deposit-request', family, child, now),
    db.prepare("INSERT INTO job_requests(id,family_id,child_user_id,title,expected_reward_cents,status,created_at) VALUES(?,?,?,'Wash dishes',300,'pending',?)")
      .bind('job-request', family, child, now),
  ])
  result = await call(parentToken, '/api/deposits/deposit-request/approve', 'deposit-request-approve', {})
  assert.equal(result.status, 200)
  assert.deepEqual(await account(), { principal_cents: 20275, earnings_cents: 2000, held_cents: 0, spent_cents: 0 })
  result = await call(parentToken, '/api/deposits/deposit-request/approve', 'deposit-request-approve', {})
  assert.equal(result.status, 200)
  assert.equal((await db.prepare("SELECT count(*) AS n FROM ledger_events WHERE related_deposit_id='deposit-request'").first()).n, 1)
  result = await call(parentToken, '/api/jobs/job-request/approve', 'job-request-approve', {})
  assert.equal(result.status, 200)
  const jobTask = db.prepare("SELECT created_task_id FROM job_requests WHERE id='job-request'").first().created_task_id
  assert.ok(jobTask)
  assert.equal(db.prepare('SELECT status FROM tasks WHERE id=?').bind(jobTask).first().status, 'pending')
  result = await call(parentToken, '/api/jobs/job-request/approve', 'job-request-approve', {})
  assert.equal(result.status, 200)
  assert.equal((await db.prepare("SELECT count(*) AS n FROM tasks WHERE family_id=? AND child_user_id=? AND title='Wash dishes'").bind(family, child).first()).n, 1)

  await db.batch([
    db.prepare("INSERT INTO deposit_requests(id,family_id,child_user_id,amount_cents,reason,status,created_at) VALUES(?,?,?,250,'Rejected cash','pending',?)")
      .bind('deposit-request-rejected', family, child, now),
    db.prepare("INSERT INTO job_requests(id,family_id,child_user_id,title,expected_reward_cents,status,created_at) VALUES(?,?,?,'Walk dog',300,'pending',?)")
      .bind('job-request-rejected', family, child, now),
  ])
  result = await call(parentToken, '/api/deposits/deposit-request-rejected/reject', 'deposit-request-reject', {})
  assert.equal(result.status, 200)
  result = await call(parentToken, '/api/deposits/deposit-request-rejected/reject', 'deposit-request-reject', {})
  assert.equal(result.status, 200)
  assert.equal((await db.prepare("SELECT status FROM deposit_requests WHERE id='deposit-request-rejected'").first()).status, 'rejected')
  assert.equal((await db.prepare("SELECT count(*) AS n FROM ledger_events WHERE related_deposit_id='deposit-request-rejected'").first()).n, 0)
  result = await call(parentToken, '/api/jobs/job-request-rejected/reject', 'job-request-reject', {})
  assert.equal(result.status, 200)
  result = await call(parentToken, '/api/jobs/job-request-rejected/reject', 'job-request-reject', {})
  assert.equal(result.status, 200)
  assert.equal((await db.prepare("SELECT status FROM job_requests WHERE id='job-request-rejected'").first()).status, 'rejected')
  assert.equal((await db.prepare("SELECT count(*) AS n FROM tasks WHERE family_id=? AND child_user_id=? AND title='Walk dog'").bind(family, child).first()).n, 0)
  assert.deepEqual(await account(), { principal_cents: 20275, earnings_cents: 2000, held_cents: 0, spent_cents: 0 })

  const transfers = await Promise.all([
    call(childToken, `/api/children/${child}/transfers`, 'transfer-1', { amount: 3 }),
    call(childToken, `/api/children/${child}/transfers`, 'transfer-1', { amount: 3 }),
  ])
  assert.deepEqual(transfers, Array(2).fill({ status: 200, body: { ok: true, amountCents: 300 } }))
  assert.deepEqual(await account(), { principal_cents: 20575, earnings_cents: 1700, held_cents: 0, spent_cents: 0 })
  assert.equal((await db.prepare("SELECT count(*) AS n FROM ledger_events WHERE event_type='transfer_to_principal'").first()).n, 1)
  result = await call(childToken, `/api/children/${child}/transfers`, 'transfer-too-large', { amount: 17.01 })
  assert.equal(result.status, 409)
  assert.deepEqual(await account(), { principal_cents: 20575, earnings_cents: 1700, held_cents: 0, spent_cents: 0 })

  result = await call(childToken, `/api/children/${child}/withdrawals`, 'withdrawal-too-large', { amount: 250.26, reason: 'Out of range' })
  assert.equal(result.status, 409)
  assert.equal((await account()).held_cents, 0)

  result = await call(childToken, `/api/children/${child}/withdrawals`, 'withdrawal-reject', { amount: 50, reason: 'Reject path' })
  assert.equal(result.status, 201)
  const rejectedId = result.body.id
  result = await call(parentToken, `/api/withdrawals/${rejectedId}/reject`, 'reject-1', {})
  assert.equal(result.status, 200)
  assert.deepEqual(await account(), { principal_cents: 20575, earnings_cents: 1700, held_cents: 0, spent_cents: 0 })

  const first = await call(childToken, `/api/children/${child}/withdrawals`, 'withdrawal-paid', { amount: 50, reason: 'Paid path' })
  const second = await call(childToken, `/api/children/${child}/withdrawals`, 'withdrawal-held', { amount: 30, reason: 'Still held' })
  assert.equal(first.status, 201)
  assert.equal(second.status, 201)
  result = await call(parentToken, `/api/withdrawals/${first.body.id}/approve`, 'approve-1', {})
  assert.equal(result.status, 200)
  result = await call(parentToken, `/api/withdrawals/${first.body.id}/approve`, 'approve-1', {})
  assert.equal(result.status, 200)
  assert.equal((await db.prepare("SELECT count(*) AS n FROM ledger_events WHERE event_type='withdrawal'").first()).n, 1)
  assert.deepEqual(await account(), { principal_cents: 17275, earnings_cents: 0, held_cents: 3000, spent_cents: 5000 })
  result = await call(parentToken, `/api/withdrawals/${second.body.id}/reject`, 'reject-2', {})
  assert.equal(result.status, 200)
  assert.deepEqual(await account(), { principal_cents: 17275, earnings_cents: 0, held_cents: 0, spent_cents: 5000 })

  const task = await call(parentToken, `/api/children/${child}/tasks`, 'task-create', { title: 'Read a book', reward: 5, category: 'study' })
  assert.equal(task.status, 201)
  const visibleTask = async () => (await dashboard(childToken, '/api/child/tasks')).body.tasks.find(item => item.id === task.body.id)
  assert.deepEqual(await visibleTask(), {
    id: task.body.id, title: 'Read a book', rewardCents: 500, status: 'pending', rejectReason: null,
  })
  assert.deepEqual((await dashboard(newChildToken, `/api/child/tasks?childId=${child}`)).body.tasks, [])
  assert.deepEqual((await dashboard(parentToken)).body.inbox, [])
  result = await call(childToken, `/api/tasks/${task.body.id}/submit`, 'task-submit', {})
  assert.equal(result.status, 200)
  assert.equal((await visibleTask()).status, 'submitted')
  const returnTask = await call(parentToken, `/api/tasks/${task.body.id}/reject`, 'task-return', { reason: 'Write a short summary' })
  assert.equal(returnTask.status, 200)
  assert.equal((await visibleTask()).status, 'pending')
  assert.equal((await visibleTask()).rejectReason, 'Write a short summary')
  assert.equal((await account()).earnings_cents, 0)
  assert.equal((await call(childToken, `/api/tasks/${task.body.id}/submit`, 'task-resubmit', {})).status, 200)

  const pending = await call(childToken, `/api/children/${child}/withdrawals`, 'withdrawal-dashboard', { amount: 12.34, reason: 'Pocket money' })
  assert.equal(pending.status, 201)
  await db.batch([
    db.prepare("INSERT INTO deposit_requests(id,family_id,child_user_id,amount_cents,reason,status,created_at) VALUES(?,?,?,200,'Save cash','pending',?)")
      .bind('pending-deposit', family, child, now),
    db.prepare("INSERT INTO job_requests(id,family_id,child_user_id,title,expected_reward_cents,status,created_at) VALUES(?,?,?,'Wash dishes',300,'pending',?)")
      .bind('pending-job', family, child, now),
  ])
  const overview = await dashboard(parentToken, `/api/parent/dashboard?familyId=${otherFamily}`)
  assert.equal(overview.status, 200)
  assert.deepEqual(overview.body.family, {
    id: family, timezone: 'Asia/Shanghai', defaultAnnualRatePpm: 70000,
    lastInterestDate: yesterday, parentId: parent, parentDisplayName: 'Parent', parentAvatarKey: null,
  })
  assert.deepEqual(overview.body.children, [{
    id: child, displayName: 'Child', avatarKey: null, principalCents: 17275,
    earningsCents: 0, heldCents: 1234, spentCents: 5000, annualRatePpm: 0,
    remainder: 0, balanceCents: 17275, availableCents: 16041,
  }])
  assert.deepEqual(overview.body.inbox.map(({ queuedAt, ...item }) => item).sort((a, b) => a.kind.localeCompare(b.kind)), [
    { id: 'pending-deposit', childId: child, kind: 'deposit', description: 'Save cash', amountCents: 200 },
    { id: 'pending-job', childId: child, kind: 'job', description: 'Wash dishes', amountCents: 300 },
    { id: task.body.id, childId: child, kind: 'task', description: 'Read a book', amountCents: 500 },
    { id: pending.body.id, childId: child, kind: 'withdrawal', description: 'Pocket money', amountCents: 1234 },
  ])
  assert.deepEqual(await dashboard(otherToken, `/api/parent/dashboard?familyId=${family}`), otherDashboard)

  result = await call(parentToken, `/api/tasks/${task.body.id}/approve`, 'task-approve', {})
  assert.equal(result.status, 200)
  assert.equal((await account()).earnings_cents, 500)
  assert.equal((await visibleTask()).status, 'completed')
  result = await call(parentToken, `/api/tasks/${task.body.id}/approve`, 'task-approve', {})
  assert.equal(result.status, 200)
  assert.equal((await account()).earnings_cents, 500)
  assert.equal((await db.prepare("SELECT count(*) AS n FROM ledger_events WHERE event_type='task_reward'").first()).n, 1)
  result = await call(parentToken, `/api/withdrawals/${pending.body.id}/reject`, 'reject-dashboard', {})
  assert.equal(result.status, 200)
  const refreshed = await dashboard(parentToken)
  assert.deepEqual(refreshed.body.inbox.map(item => item.kind), ['deposit', 'job'])
  assert.equal(refreshed.body.children[0].heldCents, 0)
  assert.equal(refreshed.body.children[0].availableCents, 17775)
  await db.prepare('UPDATE users SET is_active=0 WHERE family_id=? AND id=?').bind(family, child).run()
  const withInactiveChild = await dashboard(parentToken)
  assert.deepEqual(withInactiveChild.body.children, [])
  assert.deepEqual(withInactiveChild.body.inbox, [])

  const interestAccount = () => ({ ...db.prepare(`SELECT principal_cents,earnings_cents,interest_carry_microcents,annual_rate_ppm
    FROM child_accounts WHERE family_id=? AND child_user_id=?`).bind(otherFamily, created.body.id).first() })
  const forecasts = (days, extra) => call(newChildToken, '/api/child/forecast', 'read-only', { days, extra })
  const runCron = at => scheduled({ scheduledTime: Date.parse(at) }, { DB: db })
  const accruals = () => db.prepare(`SELECT accrual_date,principal_basis_cents,rate_ppm,interest_paid_cents
    FROM daily_accruals WHERE family_id=? ORDER BY accrual_date`).bind(otherFamily).all().results.map(row => ({ ...row }))
  const interestEvents = () => db.prepare(`SELECT effective_date,related_accrual_date,principal_delta_cents,earnings_delta_cents
    FROM ledger_events WHERE family_id=? AND event_type='interest' ORDER BY effective_date`).bind(otherFamily).all().results.map(row => ({ ...row }))

  // After two days at 7% on ¥90,000,000, the carry changes day three by one cent.
  const {accrue} = await import(moduleUrl(await readFile(new URL('client/interest.ts', root), 'utf8')))
  db.prepare('UPDATE child_accounts SET principal_cents=9003337209,interest_carry_microcents=451096 WHERE family_id=?').bind(otherFamily).run()
  for (const view of [(await dashboard(otherToken)).body.children[0], (await dashboard(newChildToken, '/api/child/account')).body.account]) {
    assert.equal(accrue(view.principalCents, view.annualRatePpm, view.remainder).paid, 1669069)
  }
  db.prepare('UPDATE child_accounts SET principal_cents=10000,interest_carry_microcents=0,earnings_cents=500 WHERE family_id=?').bind(otherFamily).run()
  const beforeForecast = interestAccount()
  assert.equal((await call(otherToken, '/api/child/forecast', 'parent-forecast', { days: 2 })).status, 403)
  assert.equal((await forecasts(0)).status, 400)
  const twoDays = await forecasts(2, 0)
  assert.equal(twoDays.status, 200)
  assert.equal(twoDays.body.targetDate, '2026-12-20')
  assert.equal(twoDays.body.balanceCents, 10503)
  const month = await forecasts(30)
  assert.equal(month.body.balanceCents, 10555)
  assert.ok((await forecasts(30, 3)).body.balanceCents > month.body.balanceCents + 300)
  assert.deepEqual(interestAccount(), beforeForecast)
  assert.deepEqual(accruals(), [])
  assert.deepEqual(interestEvents(), [])
  assert.equal((await dashboard(otherToken)).body.family.lastInterestDate, yesterday)
  await runCron('2026-12-18T15:59:00Z')
  assert.deepEqual(accruals(), [])

  await Promise.all(Array.from({ length: 2 }, () => runCron('2026-12-18T16:00:00Z')))
  assert.equal(interestAccount().principal_cents, 10001)
  mock.timers.setTime(Date.parse('2026-12-19T16:00:00Z'))
  assert.equal((await dashboard(newChildToken, '/api/child/account')).body.account.balanceCents, twoDays.body.balanceCents)
  assert.deepEqual(interestAccount(), {
    principal_cents: 10003, earnings_cents: 500, interest_carry_microcents: 707851, annual_rate_ppm: 70000,
  })
  assert.deepEqual(accruals(), [
    { accrual_date: '2026-12-18', principal_basis_cents: 10000, rate_ppm: 70000, interest_paid_cents: 1 },
    { accrual_date: '2026-12-19', principal_basis_cents: 10001, rate_ppm: 70000, interest_paid_cents: 2 },
  ])
  assert.deepEqual(interestEvents(), [
    { effective_date: '2026-12-19', related_accrual_date: '2026-12-18', principal_delta_cents: 1, earnings_delta_cents: 0 },
    { effective_date: '2026-12-20', related_accrual_date: '2026-12-19', principal_delta_cents: 2, earnings_delta_cents: 0 },
  ])
  for (let run = 0; run < 4; run++) await runCron('2027-01-16T16:00:00Z')
  assert.equal(accruals().length, 30)
  assert.equal(interestAccount().principal_cents, month.body.principalCents)
  assert.equal(interestAccount().earnings_cents, month.body.earningsCents)
  assert.equal(interestAccount().interest_carry_microcents, 761996)

  db.prepare('UPDATE child_accounts SET annual_rate_ppm=0,next_annual_rate_ppm=70000 WHERE family_id=?').bind(otherFamily).run()
  const beforeRateChange = interestAccount()
  mock.timers.setTime(Date.parse('2027-01-16T16:00:00Z'))
  const withRateChange = await forecasts(3)
  assert.equal(withRateChange.status, 200)
  assert.equal(withRateChange.body.annualRatePpm, 0)
  assert.equal(withRateChange.body.nextAnnualRatePpm, 70000)
  await runCron('2027-01-19T16:00:00Z')
  assert.deepEqual(accruals().slice(-3).map(row => [row.accrual_date, row.rate_ppm]), [
    ['2027-01-17', 0], ['2027-01-18', 70000], ['2027-01-19', 70000],
  ])
  assert.equal(accruals().at(-3).principal_basis_cents, beforeRateChange.principal_cents)
  assert.equal(accruals().at(-3).interest_paid_cents, 0)
  assert.equal(interestAccount().principal_cents, withRateChange.body.principalCents)

  mock.timers.setTime(Date.parse('2027-01-19T16:00:00Z'))
  db.prepare('UPDATE users SET is_active=1 WHERE family_id=? AND id=?').bind(family, child).run()
  const template = await call(parentToken, '/api/book/templates', 'prototype-template', { title: 'Read ten pages', reward: 4, category: 'study' })
  assert.equal(template.status, 200)
  const payload = { title: 'Read ten pages', reward: 4, category: 'study', children: JSON.stringify([child, child]) }
  const assignment = await call(parentToken, '/api/tasks/dispatch', 'prototype-dispatch', payload)
  assert.equal(assignment.status, 201)
  assert.equal(assignment.body.ids.length, 1)
  assert.deepEqual((await call(parentToken, '/api/tasks/dispatch', 'prototype-dispatch', payload)).body, assignment.body)
  const impossible = await call(parentToken, '/api/tasks/dispatch', 'prototype-invalid-dispatch', { ...payload, title: 'Should roll back', children: JSON.stringify([child,'missing']) })
  assert.equal(impossible.status, 409)
  assert.equal(db.prepare("SELECT count(*) AS n FROM tasks WHERE title='Should roll back'").first().n, 0)

  const beforeWish = await account()
  const wish = await call(childToken, '/api/book/goals', 'prototype-wish', { title: 'New book', amount: 1.25, image: 'books' })
  assert.equal(wish.status, 200)
  const firstWish = await call(childToken, `/api/children/${child}/withdrawals`, 'prototype-redeem-1', { goalId: wish.body.id })
  assert.equal(firstWish.status, 201)
  assert.equal((await account()).held_cents, beforeWish.held_cents + 125)
  assert.equal((await call(childToken, `/api/book/goals/${wish.body.id}/archive`, 'prototype-pending-archive', {})).status, 409)
  assert.equal((await call(childToken, `/api/withdrawals/${firstWish.body.id}/cancel`, 'prototype-cancel-wish', {})).status, 200)
  assert.deepEqual(await account(), beforeWish)
  const secondWish = await call(childToken, `/api/children/${child}/withdrawals`, 'prototype-redeem-2', { goalId: wish.body.id })
  assert.equal(secondWish.status, 201)
  assert.equal((await call(parentToken, `/api/withdrawals/${secondWish.body.id}/approve`, 'prototype-pay-wish', {})).status, 200)
  const childBook = (await dashboard(childToken, '/api/book')).body
  assert.equal(childBook.photoUploadEnabled, false)
  assert.equal(childBook.goals.find(goal => goal.id === wish.body.id).status, 'redeemed')
  assert.equal(childBook.requests.find(item => item.id === firstWish.body.id).image, 'books')
  assert.equal(childBook.requests.find(item => item.id === secondWish.body.id).image, 'books')
  assert.equal(childBook.ledger.filter(event => event.title === 'New book' && event.kind === 'withdrawal' && event.image === 'books').length, 1)
  assert.equal((await account()).spent_cents, beforeWish.spent_cents + 125)

  const beforeLearning = await account()
  assert.equal((await call(childToken, '/api/book/learning', 'prototype-learn', { item: 'lesson-1' })).status, 200)
  assert.equal((await dashboard(childToken, '/api/book')).body.progress[0].item, 'lesson-1')
  const freshChildLogin = await authCall('/api/auth/child/login', childLoginInput)
  assert.equal((await dashboard(freshChildLogin.body.token, '/api/book')).body.progress.length, 0)
  assert.deepEqual(await account(), beforeLearning)

  const depositRequest = await call(childToken, '/api/book/deposits', 'prototype-deposit', { reason: 'Gift cash', amount: 3.25 })
  assert.equal(depositRequest.status, 200)
  assert.deepEqual(await account(), beforeLearning)
  assert.equal((await call(parentToken, `/api/deposits/${depositRequest.body.id}/approve`, 'prototype-deposit-approve', {})).status, 200)
  assert.equal((await account()).principal_cents, beforeLearning.principal_cents + 325)
  const spending = await call(parentToken, `/api/children/${child}/spend`, 'prototype-spend', { amount: 1, title: 'Pencil' })
  assert.equal(spending.status, 200)
  const pencil = (await dashboard(parentToken, '/api/book')).body.ledger.find(event => event.title === 'Pencil')
  assert.equal(pencil.spent, 100)
  assert.equal((await call(parentToken, `/api/ledger/${pencil.id}/reverse`, 'prototype-reverse', {})).status, 200)
  assert.ok((await dashboard(parentToken, '/api/book')).body.ledger.some(event => event.kind === 'reversal' && event.title === '撤销记账 · Pencil'))
  assert.equal((await account()).spent_cents, beforeLearning.spent_cents)
  assert.equal((await call(parentToken, `/api/book/settings/${child}/rate`, 'prototype-rate', {ppm:50000})).status, 200)

  assert.equal((await authCall('/api/auth/recover/request', {email:'new@example.com'})).status, 200)
  const recovered = await authCall('/api/auth/recover/verify', {email:'new@example.com',code:sentCode,pin:'234567',password:'second local password'})
  assert.equal(recovered.status, 200)
  assert.equal((await authCall('/api/auth/login',{email:'new@example.com',pin:'123456',unlock:trustedUnlock})).status, 403)
  assert.equal((await authCall('/api/auth/login',{email:'new@example.com',pin:'234567',unlock:recovered.body.unlock})).status, 200)
  const beforeExam = await account()
  const answers = [1,0,2,1,2,0,1,2,0,1,0,2,1,0,2,0,1,2,1,0]
  const sit = n => call(childToken,'/api/exam/submit','sit-'+n,{answers:answers.map((a,i)=>i<n?a:(a+1)%3)})
  const claim = key => call(childToken,'/api/exam/claim',key,{reward:999,childId:'other'})
  assert.equal((await dashboard(parentToken,'/api/exam')).status,403)
  for(const item of requiredLabs.slice(1)) assert.equal((await call(childToken,'/api/book/learning','lab-'+item,{item})).status,200)
  assert.equal((await sit(20)).status,409)
  await call(childToken,'/api/book/learning','lab-budget',{item:'budget'})
  assert.equal((await call(childToken,'/api/exam/submit','invalid-paper',{answers:[]})).status,400)
  assert.equal((await sit(16)).body.score,80)
  assert.equal((await claim('low')).status,409)
  assert.equal((await sit(18)).body.exam.bestScore,90)
  assert.equal((await sit(15)).body.exam.bestScore,90)
  assert.equal((await sit(16)).body.exam.bestScore,80)
  assert.deepEqual((await dashboard(freshChildLogin.body.token,'/api/exam?childId='+child)).body,
    {unlocked:false,bestScore:null,rewardCents:0,taskId:null,status:'none'})
  for(const action of ['claim','submit']) assert.equal((await call(parentToken,'/api/exam/'+action,'parent-'+action,{})).status,403)
  const claims=await Promise.all([claim('claim-a'),claim('claim-b')])
  assert.deepEqual(claims.map(x=>x.status).sort(),[200,409])
  const won=claims.find(x=>x.status===200)
  assert.deepEqual((await claim(won===claims[0]?'claim-a':'claim-b')).body,won.body)
  assert.deepEqual(claims.find(x=>x.status===409).body.exam,won.body)
  const examId=won.body.taskId
  assert.equal(won.body.rewardCents,12000)
  assert.equal((await sit(20)).body.exam.rewardCents,12000)
  const reviewExam=(action,key)=>call(parentToken,'/api/tasks/'+examId+'/'+action,key,{reason:'重提'})
  assert.equal((await reviewExam('reject','exam-reject')).status,200)
  assert.equal((await call(childToken,'/api/tasks/'+examId+'/submit','exam-retry',{})).status,200)
  assert.equal((await call(parentToken,'/api/book/tasks/'+examId+'/revoke','exam-revoke',{})).status,200)
  assert.equal((await claim('after-revoke')).body.taskId,examId)
  const resubmitted=db.prepare('SELECT * FROM tasks WHERE id=?').bind(examId).first()
  assert.match(resubmitted.title,/学习财商模块.*100/)
  assert.deepEqual([resubmitted.origin,resubmitted.category,resubmitted.reject_reason,resubmitted.reviewed_at,resubmitted.reviewed_by_user_id],['child','study',null,null,null])
  assert.deepEqual(await account(),beforeExam)
  assert.equal((await reviewExam('approve','exam-ok')).body.rewardCents,50000)
  assert.equal((await reviewExam('approve','exam-again')).status,409)
  assert.equal((await claim('again')).status,409)
  assert.deepEqual(await account(),{...beforeExam,earnings_cents:beforeExam.earnings_cents+50000})
  assert.equal(db.prepare('SELECT count(*) n FROM ledger_events WHERE related_task_id=?').bind(examId).first().n,1)
  const backup = (await dashboard(parentToken, '/api/backup')).body
  assert.equal(typeof backup.content, 'string')
  assert.doesNotMatch(backup.content,/pin_hash|pin_salt|token_hash|parent@example.test|parent-token/)
  assert.equal((await dashboard(childToken, '/api/backup')).status, 403)
  assert.equal((await call(parentToken, '/api/backup/preview', 'edited-backup', {content:backup.content+' '})).status, 400)
  assert.equal((await call(parentToken, `/api/book/templates/${template.body.id}/remove`, 'removed-before-restore', {})).status, 200)
  db.exec('DELETE FROM learning_exam')
  const preview = await call(parentToken, '/api/backup/preview', 'preview-backup', {content:backup.content})
  assert.equal(preview.status, 200)
  const unchanged = await account()
  const restored = await call(parentToken, '/api/backup/restore', 'restore-backup', {
    content:backup.content,digest:preview.body.digest,revision:preview.body.revision,
  })
  assert.equal(restored.status, 200)
  assert.equal((await dashboard(childToken,'/api/exam')).body.status,'completed')
  assert.equal((await dashboard(parentToken, '/api/book')).body.templates[0].title, 'Read ten pages')
  assert.deepEqual(await account(), unchanged)
  assert.equal((await dashboard(parentToken)).status, 200)
  const trial = { DEPLOYMENT:'production', PUBLIC_SIGNUP:'false', RESEND_FROM_EMAIL:'onboarding@resend.dev',
    TEST_PARENT_EMAIL_SHA256:tokenHash('trial@example.test') }
  const trialPolicy = await (await handle(new Request('https://richman.test/api/privacy'), {...env,...trial})).json()
  assert.equal(trialPolicy.draft,true)
  assert.doesNotMatch(JSON.stringify(trialPolicy),new RegExp(trial.TEST_PARENT_EMAIL_SHA256))
  const trialSignup = { ...signup, email:'Trial@example.test', privacyVersion:trialPolicy.version }
  sentCode = null
  assert.equal((await authCall('/api/auth/signup/request', {...trialSignup,email:'outside@example.test'}, trial)).status, 503)
  assert.equal((await authCall('/api/auth/signup/request', trialSignup, {...trial,PUBLIC_SIGNUP:'true'})).status, 503)
  assert.equal((await authCall('/api/auth/signup/request', {...trialSignup,privacyVersion:''}, trial)).status, 400)
  assert.equal(sentCode, null)
  assert.equal((await authCall('/api/auth/signup/request', trialSignup, trial)).status, 200)
  assert.match(sentCode, /^\d{6}$/)
  const verify = { email:trialSignup.email, code:sentCode }
  assert.equal((await authCall('/api/auth/signup/verify',verify,{...trial,TEST_PARENT_EMAIL_SHA256:''})).status,503)
  const verified = await authCall('/api/auth/signup/verify',verify,trial)
  assert.equal(verified.status,201)
  assert.equal((await call(parentToken,'/api/children','non-trial',childInput,trial)).status,503)
  assert.equal((await call(verified.body.token,'/api/children','trial',{...childInput,guardianPrivacyVersion:''},trial)).status,400)
  assert.equal((await call(verified.body.token,'/api/children','trial',{...childInput,guardianPrivacyVersion:trialPolicy.version},trial)).status,201)

  const publicEnv={DEPLOYMENT:'production',PUBLIC_SIGNUP:'true',RESEND_FROM_EMAIL:'onboarding@resend.dev',RESEND_API_KEY:undefined,
    PRIVACY_CONTACT:'in-app',PRIVACY_OPERATOR:'维护者',PRIVACY_STORAGE:'APAC',PRIVACY_RETENTION:'账户存续期间',PRIVACY_VERSION:'2026-12-28'}
  const publicPolicy=await (await handle(new Request('https://richman.test/api/privacy'),{...env,...publicEnv})).json()
  assert.equal(publicPolicy.draft,false)
  assert.match(JSON.stringify(publicPolicy),/仅保留最近 3 份/)
  assert.equal(publicPolicy.emailSignup,false)
  assert.doesNotMatch(JSON.stringify(publicPolicy),/受邀|内测/)
  const direct={account:'Home_123',displayName:'家长',password:'family test password',pin:'031456',privacyVersion:publicPolicy.version}
  const register=(body=direct,settings=publicEnv)=>authCall('/api/auth/signup/family',body,settings)
  sentCode=null
  assert.equal((await register(direct,trial)).status,503)
  assert.equal((await register(direct,{...publicEnv,PRIVACY_CONTACT:''})).status,503)
  assert.equal((await register({...direct,privacyVersion:'old'})).status,400)
  assert.equal((await register({...direct,account:signup.email})).status,400)
  assert.equal((await register(direct,{...publicEnv,SIGNUP_LIMIT:{limit:async()=>({success:false})}})).status,429)
  const familySignup=await register()
  assert.equal(familySignup.status,201)
  assert.equal(sentCode,null)
  const {token:directParent,unlock,recoveryCode,user}=familySignup.body
  assert.equal(consent(user.id).privacy_policy_version,publicPolicy.version)
  assert.equal(db.prepare('SELECT code_hash FROM family_recovery WHERE user_id=?').bind(user.id).first().code_hash,tokenHash(recoveryCode))
  assert.equal((await register({...direct,account:'home_123'})).status,409)
  assert.equal((await authCall('/api/auth/login',{account:direct.account,pin:direct.pin})).status,403)
  assert.equal((await authCall('/api/auth/login',{account:direct.account,pin:direct.pin,unlock})).status,200)
  assert.equal((await authCall('/api/auth/login',{account:direct.account,password:direct.password})).status,200)
  const privacyInput={contact:'parent@example.test',message:'查阅数据'}
  assert.equal((await call(directParent,'/api/privacy/requests','request',privacyInput,publicEnv)).status,201)
  assert.equal((await call(childToken,'/api/privacy/requests','request',privacyInput,publicEnv)).status,403)
  assert.equal(db.prepare('SELECT parent_id FROM privacy_requests').first().parent_id,user.id)
  assert.equal((await call(directParent,'/api/children','direct-child',childInput,publicEnv)).status,400)
  assert.equal((await call(directParent,'/api/children','direct-child',{...childInput,guardianPrivacyVersion:publicPolicy.version},publicEnv)).status,201)
  const reset={account:direct.account,code:recoveryCode,pin:'234567',password:'new password for test'}
  assert.equal((await authCall('/api/auth/recover/verify',{...reset,code:'wrong'})).status,400)
  const rotated=await authCall('/api/auth/recover/verify',reset)
  assert.equal(rotated.status,200)
  assert.ok(rotated.body.recoveryCode&&rotated.body.recoveryCode!==recoveryCode)
  assert.equal((await authCall('/api/auth/recover/verify',reset)).status,400)
  assert.equal((await dashboard(directParent)).status,401)
  assert.equal((await authCall('/api/auth/login',{account:direct.account,pin:reset.pin,unlock})).status,403)
  assert.equal((await authCall('/api/auth/login',{account:direct.account,password:reset.password})).status,200)

  const imageEnv={...env,IMAGES:{
    info:async()=>({width:12,height:12,format:'image/webp'}),
    input:()=>({transform:()=>({output:async()=>({response:()=>new Response('thumbnail')})})}),
  }}
  const photoRequest=(token,id)=>handle(new Request('https://richman.test/api/wish-images'+(id?'/'+id:''),{
    headers:{Authorization:'Bearer '+token,'Content-Type':'image/webp'},method:id?'GET':'POST',body:id?undefined:'original',
  }),imageEnv)
  assert.equal((await photoRequest(parentToken)).status,403)
  const uploaded=await photoRequest(childToken)
  assert.equal(uploaded.status,201)
  const imageId=(await uploaded.json()).id
  const parentPhoto=await photoRequest(parentToken,imageId)
  assert.equal(parentPhoto.headers.get('Content-Type'),'image/webp')
  assert.equal(await parentPhoto.text(),'thumbnail')
  assert.equal((await photoRequest(childToken,imageId)).status,200)
  assert.equal((await photoRequest(rotated.body.token,imageId)).status,404)
  assert.equal((await db.prepare('SELECT count(*) AS n FROM write_guard').first()).n, 0)
  assert.equal((await db.prepare('PRAGMA foreign_key_check').all()).results.length, 0)
  console.log('Worker D1 accounting flows passed')
} finally {
  mock.restoreAll()
  mock.timers.reset()
  db.sqlite.close()
}
