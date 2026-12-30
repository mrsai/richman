import {db,handle,moduleUrl,root} from './worker_fixture.mjs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
const hash=b=>createHash('sha256').update(b).digest('hex')
const at=new Date().toISOString()
for(const id of ['a','b','kid']){
  const f=id==='kid'?'a':id
  if(id===f) db.prepare('INSERT INTO families(id,timezone,last_interest_date,created_at,updated_at) VALUES(?,?,?,?,?)').bind(f,'Asia/Shanghai','2026-12-01',at,at).run()
  db.prepare("INSERT INTO users(id,family_id,role,display_name,email_normalized,pin_salt,pin_hash,created_at,updated_at) VALUES(?,?,?,?,?,'salt','hash',?,?)").bind(id,f,id===f?'parent':'child',id,id===f?id+'@test.com':null,at,at).run()
  db.prepare("INSERT INTO auth_sessions(id,family_id,user_id,token_hash,expires_at,created_at,last_seen_at) VALUES(?,?,?,?,'2099-01-01',?,?)").bind(id,f,id,hash(id),at,at).run()
}
db.prepare('INSERT INTO child_accounts(family_id,child_user_id,annual_rate_ppm,created_at,updated_at) VALUES(?,?,70000,?,?)').bind('a','kid',at,at).run()
async function call(path='',body,code=200,user='a'){
  const binary=Buffer.isBuffer(body)
  const res=await handle(new Request('https://test/api/snapshots'+path,{method:binary?'PUT':body?'POST':'GET',headers:{Authorization:'Bearer '+user,'Content-Type':binary?'application/octet-stream':'application/json'},body:binary?body:JSON.stringify(body)}),{DB:db})
  assert.equal(res.status,code,path+' '+(res.status===code?'':await res.text()))
  return !res.ok?null:!body&&path.includes('/parts/')?Buffer.from(await res.arrayBuffer()):res.json()
}
const business=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE '%snapshot%'").all().results
const dump=()=>business.map(({name})=>db.prepare('SELECT * FROM '+name).all().results)
const before=dump()
assert.deepEqual(await call(),[])
await call('',undefined,403,'kid')
const get=async m=>Buffer.concat(await Promise.all(Array.from({length:m.parts},(_,i)=>call('/'+m.id+'/parts/'+i))))
const original=JSON.parse(await get(await call('/legacy')))
assert(!JSON.stringify(original).includes('pin_hash'))
const versions=[],contents=[]
for(let n=1;n<=4;n++){
  const bytes=Buffer.alloc(700000,n)
  original.images.photo=bytes.toString('base64')
  original.tables.uploaded_assets=[{family_id:'a',id:'photo',owner_user_id:'kid',mime_type:'image/jpeg',byte_size:bytes.length,width:1024,height:768,created_at:at}]
  const data=Buffer.from(JSON.stringify(original)),digest=hash(data)
  contents.push(data)
  const start={expectedId:versions.at(-1)?.id??null,parts:Math.ceil(data.length/262144),digest}
  const {id}=await call('/start',start)
  const path='/'+id+'/parts/'
  await call(path+0,undefined,404,'b')
  await call('/'+id+'/finish',{},409)
  assert.deepEqual(await call(),versions.slice().reverse())
  if(n===4)for(const [i,m] of versions.entries())assert.deepEqual(await get(m),contents[i])
  for(let i=0;i<start.parts;i++)await call(path+i,data.subarray(i*262144,(i+1)*262144))
  await call(path+0,data.subarray(0,262144))
  versions.push(await call('/'+id+'/finish',{}))
  await call('/'+id+'/finish',{})
  await call('/start',start,409)
}
assert.deepEqual(await call(),versions.slice(1).reverse())
await call('/'+versions[0].id+'/parts/0',undefined,404)
for(const [i,m] of versions.entries())if(i){
  assert.deepEqual(await get(m),contents[i])
  assert.equal(hash(contents[i]),m.digest)
}
assert.deepEqual(dump(),before)
console.log('Snapshots OK')

// Run the client against the same Worker with only the native shell stubbed.

const {readFile}=await import('node:fs/promises')
const clientFile=name=>readFile(new URL('client/'+name+'.ts',root),'utf8')
const cloud=await import(moduleUrl((await clientFile('cloudBackup'))
  .replace("from 'nsh'", "from '"+moduleUrl("export const platform={os:'web'},appInfo=()=>({})")+"'")
  .replace("from './online'", "from '"+moduleUrl(await clientFile('online'))+"'")
  .replace("from './api'", "from '"+moduleUrl("export class ApiError extends Error {constructor(status,message){super(message);this.status=status}}")+"'")
  .replace("from './snapshot'", "from '"+moduleUrl(await clientFile('snapshot'))+"'")))
globalThis.fetch=(url,init)=>handle(new Request(new URL(url,'https://test'),init),{DB:db})
assert.deepEqual(await cloud.listSnapshots('a'),versions.slice(1).reverse())
const legacy=await cloud.downloadSnapshot('b',{legacy:true})
assert.equal(legacy.familyId,'b')
const meta=await cloud.uploadSnapshot('b',legacy,null)
assert.deepEqual(await cloud.downloadSnapshot('b',{id:meta.id}),legacy)
await assert.rejects(cloud.uploadSnapshot('b',legacy,null),e=>e.status===409)
console.log('Cloud client OK')

const payload=Buffer.from(JSON.stringify(legacy))
const begin={expectedId:meta.id,parts:1,digest:hash(payload)}
const pending=async (data=payload)=>{
  const {id}=await call('/start',begin,200,'b')
  await call('/'+id+'/parts/0',data,200,'b')
  return '/'+id
}
for(const invalid of [{...legacy,familyId:'a'},{
  ...legacy,tables:{...legacy.tables,users:[{...legacy.tables.users[0],pin_hash:'forbidden'}]}
}]){
  const data=Buffer.from(JSON.stringify(invalid))
  const {id}=await call('/start',{...begin,digest:hash(data)},200,'b')
  await call('/'+id+'/parts/0',data,200,'b')
  await call('/'+id+'/finish',{},400,'b')
}
const race=await pending()
await call(race+'/parts/0',Buffer.from('different'),409,'b')
await call(race+'/parts/0',payload,404,'a')
await call(race+'/parts/0',payload,403,'kid')
await call(race+'/parts/0',Buffer.alloc(262145),400,'b')
await call((await pending(Buffer.from('bad')))+'/finish',{},409,'b')
await cloud.uploadSnapshot('b',legacy,meta.id)
await call(race+'/finish',{},409,'b')
assert.equal((await cloud.listSnapshots('b')).length,2)
assert.deepEqual(await cloud.downloadSnapshot('a',{id:versions[3].id}),original)
assert.deepEqual(original.tables.users.map(u=>u.role).sort(),['child','parent'])
assert.doesNotMatch(JSON.stringify(original.tables),/email_normalized|pin_hash|pin_salt|token_hash|storage_key/)
await call('/'+versions[3].id+'/parts/0',undefined,404,'b')
await call('/'+versions[3].id+'/parts/0',undefined,403,'kid')
db.prepare("UPDATE family_snapshots SET expires_at='2000-01-01' WHERE state!='ready'").run()
const temp=await call('/legacy')
assert.equal(db.prepare("SELECT count(*) n FROM snapshot_parts WHERE snapshot_id=?").bind(race.slice(1)).first().n,0)
await call('/'+temp.id+'/parts/0',payload,409)
await call('/'+temp.id+'/finish',{},409)
assert.deepEqual(await call(),versions.slice(1).reverse())
console.log('Race, expiry and isolation OK')

assert.deepEqual(dump(),before)
const addPhoto=db.prepare(`INSERT INTO uploaded_assets
  (id,family_id,owner_user_id,storage_key,mime_type,byte_size,width,height,created_at,thumbnail)
  VALUES(?,'a','kid',?,'image/webp',4,1,1,?,?)`)
addPhoto.bind('inline','key1',at,Buffer.from('test')).run()
const inline=await cloud.downloadSnapshot('a',{legacy:true})
assert.deepEqual(inline.images,{inline:'dGVzdA=='})
assert(!('thumbnail' in inline.tables.uploaded_assets[0]))
addPhoto.bind('bucket','key2',at,null).run()
await assert.rejects(cloud.downloadSnapshot('a',{legacy:true}),/缺少照片/)
const bucket={get:async key=>{
  assert.equal(key,'key2')
  return new Response('abcd')
}}
const response=await handle(new Request('https://test/api/snapshots/legacy',{headers:{Authorization:'Bearer a'}}),{DB:db,WISH_IMAGES:bucket})
assert.deepEqual(JSON.parse(await get(await response.json())).images,{inline:'dGVzdA==',bucket:'YWJjZA=='})
console.log('D1 and R2 photos OK, bytes:',contents.map(b=>b.length))

// Exercise migration with Worker-created accounting rows and replay receipts.
const post=async(user,path,body)=>{
  const res=await handle(new Request('https://test/api/'+path,{method:'POST',headers:{
    Authorization:'Bearer '+user,'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()
  },body:JSON.stringify(body)}),{DB:db})
  const data=await res.json()
  assert(res.ok,JSON.stringify(data))
  return data
}
db.prepare("UPDATE families SET last_interest_date=date('now','-1 day') WHERE id='a'").run()
await post('a','children/kid/deposits',{amount:100.25,title:'红包'})
const task=await post('a','children/kid/tasks',{title:'整理书架',reward:5,category:'chore'})
await post('kid','tasks/'+task.id+'/submit',{})
await post('a','tasks/'+task.id+'/approve',{})
await post('kid','children/kid/withdrawals',{amount:12.34,reason:'购买文具'})
const migrated=await handle(new Request('https://test/api/snapshots/legacy',{headers:{Authorization:'Bearer a'}}),{DB:db,WISH_IMAGES:bucket})
assert.equal(migrated.status,200)
const saved=JSON.parse(await get(await migrated.json()))
const account=saved.tables.child_accounts[0]
assert.deepEqual([account.principal_cents,account.earnings_cents,account.held_cents],[10025,500,1234])
assert.equal(saved.tables.ledger_events.length,2)
assert(saved.tables.idempotency_keys.length>=4)
console.log('Worker legacy ledger OK')

// Run the full chain using separate native storage maps for each fresh device.
const {build}=await import('esbuild')
const bundle=await build({
  stdin:{contents:`export {api} from './client/api'
    export {readFamily,commitFamily,revision} from './client/localDb'
    export {setupLocalPins,unlock} from './client/localIdentity'
    export {downloadSnapshot,uploadSnapshot,listSnapshots} from './client/cloudBackup'`,resolveDir:process.cwd()},
  bundle:true,write:false,format:'esm',plugins:[{name:'device',setup(b){
    b.onResolve({filter:/^nsh$/},()=>({path:'nsh',namespace:'device'}))
    b.onLoad({filter:/.*/,namespace:'device'},()=>({contents:`
      export const platform={os:'ios'},appInfo=()=>({development:true})
      const memory=globalThis.deviceStorage
      export const Storage={
        getItem:async k=>memory.get(k)??null,setItem:async(k,v)=>memory.set(k,v),
        removeItem:async k=>memory.delete(k),keys:async()=>Array.from(memory.keys())
      }`}))
  }}]
})
const boot=async(memory=new Map())=>{
  globalThis.deviceStorage=memory
  return import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64')+'#'+crypto.randomUUID())
}
const online=(url,init)=>handle(new Request(new URL(url,'https://test'),init),{DB:db,WISH_IMAGES:bucket})
globalThis.fetch=online
const main=new Map()
let device=await boot(main)
const imported=await device.downloadSnapshot('a',{legacy:true})
await device.commitFamily('a',0,imported)
await device.setupLocalPins('home','a','a',{a:'123456',kid:'654321'})
const history=[]
for(let i=1;i<=4;i++){
  let connections=0
  globalThis.fetch=()=>{connections++;throw new Error('offline')}
  const token=await device.unlock('a','a','123456')
  await device.api('/api/children/kid/deposits',{token,method:'POST',body:{amount:i,title:'本机'},key:'offline-'+i})
  device=await boot(main)
  const parent=await device.unlock('a','a','123456')
  const view=await device.api('/api/parent/dashboard',{token:parent})
  assert.equal(view.children[0].principalCents,10025+50*i*(i+1))
  assert.equal(view.children[0].heldCents,1234)
  assert.equal(connections,0)
  const snapshot=await device.readFamily('a')
  assert.deepEqual(snapshot.images,imported.images)
  globalThis.fetch=online
  const head=(await device.listSnapshots('a'))[0]
  history.push({snapshot,meta:await device.uploadSnapshot('a',snapshot,head.id)})
}
for(const {snapshot,meta} of history.slice(1)){
  const fresh=await boot()
  const data=await fresh.downloadSnapshot('a',{id:meta.id})
  await fresh.commitFamily('a',0,data)
  assert.deepEqual(await fresh.readFamily('a'),snapshot)
}
console.log('Legacy -> offline -> reboot -> 4 uploads -> 3 fresh devices OK')

const large=await device.readFamily('a')
const photo=Buffer.alloc(1024*1024,1)
function addPhotos(count){
  for(let i=0;i<count;i++){
    const id='large'+large.tables.uploaded_assets.length
    large.images[id]=photo.toString('base64')
    large.tables.uploaded_assets.push({family_id:'a',id,owner_user_id:'kid',mime_type:'image/jpeg',byte_size:photo.length,width:1024,height:768,created_at:at})
  }
}
addPhotos(25)
const big=await device.uploadSnapshot('a',large,history.at(-1).meta.id)
assert(big.parts>128)
assert.deepEqual(await device.downloadSnapshot('a',{id:big.id}),large)
console.log('25 MiB photos round trip OK',big.parts)
await call('/start',{expectedId:big.id,parts:161,digest:big.digest},400)
addPhotos(6)
let attempts=0
globalThis.fetch=()=>{attempts++;throw new Error('unexpected upload')}
await assert.rejects(device.uploadSnapshot('a',large,big.id),/超过 40 MiB/)
assert.equal(attempts,0)
console.log('Oversized backup rejected before upload OK')
