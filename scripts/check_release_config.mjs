import { unstable_readConfig } from 'wrangler'
import { productionOrigin } from './online.mjs'

const config = unstable_readConfig({ env:'production' })
const problems = []

const productionName = config.name
const get = name => config.vars[name]?.trim() ?? ''
const databaseId = config.d1_databases.find(db => db.binding === 'DB')?.database_id
const storage = get('PRIVACY_STORAGE')
const retention = get('PRIVACY_RETENTION')
const version = get('PRIVACY_VERSION')
const email = get('PRIVACY_EMAIL')
const operator = get('PRIVACY_OPERATOR')
const from = get('RESEND_FROM_EMAIL')

try { productionOrigin(config, unstable_readConfig({ config:'pages/wrangler.toml' })) } catch (error) { problems.push(error.message) }
if (!databaseId || databaseId.includes('REPLACE_') || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(databaseId)) problems.push('set the real production Cloudflare D1 database ID')
if (!productionName || productionName.includes('example') || productionName.includes('REPLACE_')) problems.push('set the final production Worker name')
if (get('PUBLIC_SIGNUP') !== 'true' || !config.ratelimits?.some(limit => limit.name === 'SIGNUP_LIMIT')) problems.push('configure public family signup and its rate limit')
if (!operator || operator.includes('REPLACE_')) problems.push('identify the service provider in the privacy policy')
if (get('PRIVACY_CONTACT') !== 'in-app' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.push('enable in-app privacy requests or publish a privacy contact email')
if (from === 'onboarding@resend.dev') console.log('Family accounts only. Public email signup requires a verified sender.')
else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from) || from.endsWith('@resend.dev')) problems.push('verify and set the transactional email sender')
if (config.images?.binding !== 'IMAGES') problems.push('configure production Images for wish photos')
if (!storage || storage.includes('REPLACE_')) problems.push('specify where the services and data are operated')
if (!retention || retention.includes('REPLACE_')) problems.push('specify the data retention period')
if (!version || !/^\d{4}-\d{2}-\d{2}$/.test(version)) problems.push('set the published privacy policy version')

if (problems.length) {
  console.error('Production release configuration is incomplete:')
  for (const problem of problems) console.error(`- ${problem}`)
  process.exitCode = 1
} else {
  console.log('Production release configuration is complete.')
}
