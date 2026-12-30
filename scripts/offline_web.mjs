import {relative,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {readdir,readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {gzipSync,brotliCompressSync} from 'node:zlib'

const dir=new URL('../client/.nsh/out/家庭小富翁/',import.meta.url)
const entry=new URL('index.html',dir)
const html=(await readFile(entry,'utf8')).replace('</body>','<script src="./offline.js"></script>\n</body>')
await writeFile(entry,html)
await writeFile(new URL('index.html.gz',dir),gzipSync(html))
await writeFile(new URL('index.html.br',dir),brotliCompressSync(html))
await writeFile(new URL('offline.js',dir),`if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js')`)
// Chromium skips the service worker for scripts in nsh's initial about:blank frame.
// Give the isolated runtime a cached same-origin document before it loads bootstrap.
const runtime=(await readdir(dir)).find(name=>name.startsWith('browser.'))+'/runtime.js'
const mount='(document.body??document.documentElement).append(b)'
const source=await readFile(new URL(runtime,dir),'utf8')
if(!source.includes(mount))throw Error('Native Shell runtime changed, verify offline startup')
const frame=source.replace(mount,'await new Promise((resolve,reject)=>{b.onload=resolve;b.onerror=reject;b.src="/shell.html";'+mount+'})')
await writeFile(new URL('shell.html',dir),'<!doctype html><html><head></head><body></body></html>')
await writeFile(new URL(runtime,dir),frame)
await writeFile(new URL(runtime+'.gz',dir),gzipSync(frame))
await writeFile(new URL(runtime+'.br',dir),brotliCompressSync(frame))
const files=(await readdir(dir,{recursive:true,withFileTypes:true})).filter(f=>f.isFile()&&!/\.(gz|br)$|^sw\.js$/.test(f.name))
const assets=files.map(f=>'/'+relative(fileURLToPath(dir),join(f.parentPath,f.name))).sort()
const version=createHash('sha256').update(html+frame+JSON.stringify(assets)).digest('hex')
await writeFile(new URL('sw.js',dir),`
const cacheName='richman-static-${version}'
const assets=${JSON.stringify(assets)}
self.addEventListener('install',event=>event.waitUntil(
  caches.open(cacheName).then(cache=>cache.addAll(assets.map(url=>new Request(url,{cache:'reload'}))))
))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith('richman-static-')&&name!==cacheName)await caches.delete(name)
  await self.clients.claim()
})()))
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url)
  if(event.request.method!=='GET'||url.origin!==self.location.origin)return
  const path=url.pathname==='/'?'/index.html':url.pathname
  if(!assets.includes(path))return
  event.respondWith(caches.open(cacheName).then(async cache=>{
    const cached=await cache.match(path)
    // Chrome rejects redirected responses for navigations, including the runtime frame.
    if(cached?.redirected)return new Response(cached.body,{headers:cached.headers})
    return cached??fetch(event.request)
  }))
})
`)
