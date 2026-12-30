export function productionOrigin({ name, vars, workers_dev, routes = [] }, pages) {
  const origin = vars.APP_ORIGIN
  if (vars.DEPLOYMENT !== 'production') throw new Error('请设置 DEPLOYMENT = "production"')
  if (!/^https:\/\/(?:[a-z0-9][a-z0-9-]*\.)+[a-z]+$/.test(origin) || /replace-with-|\.invalid$|example\./.test(origin)) {
    throw new Error('请将生产 APP_ORIGIN 设为真实的 HTTPS 域名')
  }
  const host = new URL(origin).hostname
  const custom = routes.some(route => route.custom_domain && route.pattern === host)
  const viaPages = pages?.name && host === `${pages.name}.pages.dev`
    && pages.services?.some(binding => binding.binding === 'RICHMAN' && binding.service === name)
  const [worker, account] = host.split('.')
  const standard = workers_dev && worker === name && host === `${name}.${account}.workers.dev`
  if (!custom && !standard && !viaPages) throw new Error(`APP_ORIGIN 必须对应 ${name} 的 Worker、Pages 入口或已绑定的自定义域名`)
  return origin
}

export async function checkOnline(origin) {
  const get = path => fetch(origin + path, { redirect:'error', signal:AbortSignal.timeout(15_000) })
  const health = await get('/api/health')
  const data = await health.json().catch(() => null)
  if (!health.ok || data?.ok !== true || data.database !== 'ready' || data.deployment !== 'production') {
    throw new Error('请检查生产 Worker 和 D1 迁移，健康检查未通过')
  }
  const book = await get('/api/book')
  if (book.status !== 401 || !(await book.json().catch(() => null))?.error) {
    throw new Error('未登录访问账本应返回 401，请检查鉴权')
  }
}
