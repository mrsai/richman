import { writeFile } from 'node:fs/promises'
import { unstable_readConfig } from 'wrangler'
import { checkOnline, productionOrigin } from './online.mjs'

try {
  const origin = productionOrigin(unstable_readConfig({ env:'production' }), unstable_readConfig({ config:'pages/wrangler.toml' }))
  await checkOnline(origin)
  await writeFile(new URL('../client/online.ts', import.meta.url),
    `// npm run connect:online\nexport const nativeReleaseOrigin: string = ${JSON.stringify(origin)}\n`)
  console.log(`线上服务验证通过，iOS 和 Android 发布包将使用 ${origin}`)
} catch (error) {
  console.error('线上接入失败，' + error.message)
  process.exitCode = 1
}
