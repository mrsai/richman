import assert from 'node:assert/strict'
import test from 'node:test'
import { checkOnline, productionOrigin } from './online.mjs'

const origin = 'https://richman-api-production.family.workers.dev'
const config = { name:'richman-api-production', workers_dev:true }
const vars = APP_ORIGIN => ({ DEPLOYMENT:'production', APP_ORIGIN })
const ready = { ok:true, database:'ready', deployment:'production' }

test('production endpoints must match the deployed Worker or custom domain', () => {
  assert.equal(productionOrigin({ ...config, vars:vars(origin) }), origin)
  for (const invalid of ['https://family.workers.dev', 'https://other.family.workers.dev',
    origin.replace('family','replace-with-account-subdomain'), origin.replace('https','http'), origin+'/api']) {
    assert.throws(() => productionOrigin({ ...config, vars:vars(invalid) }), /APP_ORIGIN/)
  }
  const custom = { routes:[{ pattern:'book.family.test', custom_domain:true }] }
  assert.equal(productionOrigin({ ...custom, vars:vars('https://book.family.test') }), 'https://book.family.test')
  assert.throws(() => productionOrigin({ ...custom, vars:vars('https://other.family.test') }), /APP_ORIGIN/)
})

test('online check only reads health and a protected endpoint without credentials', async t => {
  const urls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    urls.push(url)
    assert.equal(options.redirect, 'error')
    assert.equal(options.method ?? 'GET', 'GET')
    assert.equal(options.headers, undefined)
    return url.endsWith('/health') ? Response.json(ready) : Response.json({error:'需要登录'}, {status:401})
  })
  await checkOnline(origin)
  assert.deepEqual(urls, [origin+'/api/health', origin+'/api/book'])
})

test('Pages must bind the configured project to the same production Worker', () => {
  const url = 'https://richman-family.pages.dev'
  const backend = { ...config, vars:vars(url) }
  const pages = { name:'richman-family', services:[{binding:'RICHMAN',service:config.name}] }
  assert.equal(productionOrigin(backend, pages), url)
  assert.throws(() => productionOrigin(backend, { ...pages, name:'other' }), /APP_ORIGIN/)
  assert.throws(() => productionOrigin({ ...backend, name:'other' }, pages), /APP_ORIGIN/)
})

test('local service, unavailable database or public ledger cannot be connected', async t => {
  const response = t.mock.method(globalThis, 'fetch', async () => Response.json({...ready, deployment:'local'}))
  await assert.rejects(checkOnline(origin), /健康检查/)
  response.mock.mockImplementation(async () => Response.json({...ready, database:'unavailable'}))
  await assert.rejects(checkOnline(origin), /健康检查/)
  response.mock.mockImplementation(async () => Response.json(ready))
  await assert.rejects(checkOnline(origin), /401/)
})
