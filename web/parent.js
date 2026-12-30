const $ = id => document.getElementById(id)
const sessionKey = 'richman-parent-session'
const titles = { login: '家长登录', signup: '创建家庭', verify: '验证邮箱' }
const kinds = { task: '任务验收', withdrawal: '支取申请', deposit: '存入申请', job: '求职申请' }
const currency = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' })
let token = ''
let verificationEmail = ''
try { token = sessionStorage.getItem(sessionKey) || '' } catch {}

function saveSession(value) {
  token = value
  try {
    if (value) sessionStorage.setItem(sessionKey, value)
    else sessionStorage.removeItem(sessionKey)
  } catch {}
}

async function api(path, { method = 'GET', body, authenticated = false } = {}) {
  const headers = new Headers({ Accept: 'application/json' })
  if (authenticated) headers.set('Authorization', 'Bearer ' + token)
  if (body) headers.set('Content-Type', 'application/json')
  let response
  try {
    response = await fetch(path, {
      method, headers, body: JSON.stringify(body), cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    })
  } catch {
    throw new Error('暂时无法连接服务，请重试。')
  }
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) {
    throw Object.assign(new Error(result?.error || '服务暂时无法处理请求，请重试。'), { status: response.status })
  }
  return result
}

function showAuth(view, notice = '', focus = true) {
  $('dashboard').hidden = true
  $('overview').hidden = true
  $('dashboard-title').textContent = '家长首页'
  $('accounts').replaceChildren()
  $('pending').replaceChildren()
  $('pending-count').textContent = ''
  $('settled').textContent = ''
  $('auth').hidden = false
  $('auth-title').textContent = titles[view]
  $('login-notice').textContent = notice
  $('auth-error').textContent = ''
  for (const id of Object.keys(titles)) $(id).hidden = id !== view
  if (focus) $('auth-title').focus()
}

function message(text) {
  const paragraph = document.createElement('p')
  paragraph.className = 'muted empty'
  paragraph.textContent = text
  return paragraph
}

function money(cents) {
  return currency.format(cents / 100)
}

function renderDashboard({ family, children, inbox }) {
  $('dashboard-title').textContent = '你好，' + family.parentDisplayName
  $('settled').textContent = '已结息至 ' + family.lastInterestDate

  const accounts = children.map(child => {
    const card = $('account-template').content.cloneNode(true)
    card.querySelector('.name').textContent = child.displayName
    if (child.balanceCents === null) {
      card.querySelector('dl').hidden = true
      card.querySelector('.no-account').hidden = false
    } else {
      for (const amount of card.querySelectorAll('[data-amount]')) {
        amount.textContent = money(child[amount.dataset.amount])
      }
    }
    return card
  })
  $('accounts').replaceChildren(...(accounts.length ? accounts : [message('当前家庭还没有孩子账户。')]))

  const names = new Map(children.map(child => [child.id, child.displayName]))
  const queuedTime = new Intl.DateTimeFormat('zh-CN', {
    timeZone: family.timezone, dateStyle: 'short', timeStyle: 'short',
  })
  const items = inbox.map(item => {
    const row = $('pending-template').content.cloneNode(true)
    row.querySelector('.description').textContent = item.description
    row.querySelector('.pending-meta').textContent = [
      names.get(item.childId), kinds[item.kind], queuedTime.format(new Date(item.queuedAt)),
    ].join(' · ')
    const amount = row.querySelector('.pending-amount')
    if (item.amountCents === null) amount.hidden = true
    else amount.textContent = money(item.amountCents)
    return row
  })
  $('pending').replaceChildren(...items)
  $('pending-count').textContent = inbox.length
  $('inbox-empty').hidden = inbox.length > 0
  $('overview').hidden = false
}

async function dashboardAction(status, work) {
  $('refresh').disabled = $('logout').disabled = true
  $('dashboard-error').textContent = ''
  $('dashboard-status').textContent = status
  try {
    await work()
  } catch (error) {
    if (error.status === 401 || error.status === 403) {
      saveSession('')
      showAuth('login', '请重新使用家长账号登录。')
    } else {
      $('dashboard-error').textContent = error.message
    }
  } finally {
    $('dashboard-status').textContent = ''
    $('refresh').disabled = $('logout').disabled = false
  }
}

function loadDashboard(focus = false) {
  $('auth').hidden = true
  $('dashboard').hidden = false
  if (focus) $('dashboard-title').focus()
  return dashboardAction('正在读取家庭账本…', async () => {
    const data = await api('/api/parent/dashboard', { authenticated: true })
    renderDashboard(data)
  })
}

const authSteps = {
  login: async data => api('/api/auth/login', { method: 'POST', body: data }),
  signup: async data => {
    await api('/api/auth/signup/request', { method: 'POST', body: data })
    verificationEmail = data.email.trim().toLowerCase()
    $('verification-email').textContent = verificationEmail
    $('signup').elements.pin.value = ''
    $('verify').reset()
    showAuth('verify')
  },
  verify: async data => api('/api/auth/signup/verify', {
    method: 'POST', body: { email: verificationEmail, code: data.code },
  }),
}

for (const [id, run] of Object.entries(authSteps)) {
  const form = $(id)
  form.addEventListener('submit', async event => {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(form))
    const fields = form.querySelector('fieldset')
    fields.disabled = true
    $('login-notice').textContent = ''
    $('auth-error').textContent = ''
    try {
      const auth = await run(data)
      if (auth) {
        saveSession(auth.token)
        form.reset()
        $('signup').reset()
        verificationEmail = ''
        $('verification-email').textContent = ''
        await loadDashboard(true)
      }
    } catch (error) {
      $('auth-error').textContent = error.message
    } finally {
      fields.disabled = false
    }
  })
}

for (const button of document.querySelectorAll('[data-view]')) {
  button.addEventListener('click', () => showAuth(button.dataset.view))
}
$('refresh').addEventListener('click', () => loadDashboard())
$('logout').addEventListener('click', () => dashboardAction('正在退出登录…', async () => {
  await api('/api/auth/logout', { method: 'POST', authenticated: true })
  saveSession('')
  showAuth('login', '已退出登录。')
}))

if (token) loadDashboard()
else showAuth('login', '', false)
