import {test, expect, open} from 'nsh/test'
import {Storage} from 'nsh'
import {commitFamily,readFamily,readBackup,saveBackup,revision,scope} from './localDb'
import {encodeBackup,decodeBackup} from './backupFile'
import {emptyFamily,validateSnapshot} from './snapshot'

test('family commit rejects stale writes and foreign members without changing saved data',async()=>{
  await open('./App.tsx',{platform:'ios'})
  const s=emptyFamily('test','p','甲','Asia/Shanghai')
  const before=await revision('test')
  await commitFamily('test',before,s)
  let failures=0
  try{await commitFamily('test',before,s)}catch{failures++}
  s.tables.users[0].family_id='foreign'
  try{validateSnapshot(s,'test')}catch{failures++}
  expect(failures).toBe(2)
  expect((await readFamily('test'))?.tables.users[0].family_id).toBe('test')
})

function sample(id:string,count=1,photos=0){
  const s=emptyFamily(id,'p','甲','Asia/Shanghai')
  const t=s.tables, at=s.createdAt, family_id=id, child_user_id='c'
  t.users.push({family_id,id:'c',role:'child',display_name:'乙'})
  t.child_accounts.push({family_id,child_user_id,principal_cents:count,earnings_cents:0,spent_cents:0,held_cents:0,
    annual_rate_ppm:70000,interest_carry_microcents:0,created_at:at,updated_at:at})
  for(let i=0;i<count;i++)t.ledger_events.push({family_id,child_user_id,id:'e'+i,event_type:'deposit',
    principal_delta_cents:1,earnings_delta_cents:0,spent_delta_cents:0,title:'存入',actor_user_id:'p',occurred_at:at,effective_date:at.slice(0,10)})
  for(let i=0;i<photos;i++){
    const key='img'+i
    s.images[key]=btoa('\xff\xd8\xff'+String(i%10).repeat(98304)+'\xff\xd9')
    t.uploaded_assets.push({family_id,id:key,owner_user_id:'c',mime_type:'image/jpeg',byte_size:98309,width:1,height:1,created_at:at})
  }
  return s
}

test('reject incomplete, foreign, sensitive and unbalanced snapshots',()=>{
  for(const change of [
    (t:any)=>Object.assign(t.ledger_events[0],{event_type:'interest',actor_user_id:null,related_accrual_date:'2025-01-01'}),
    (t:any)=>t.ledger_events[0].actor_user_id='foreign',
    (t:any)=>t.ledger_events[0].principal_delta_cents=0.1,
    (t:any)=>t.child_accounts[0].principal_cents++,
    (t:any)=>t.child_accounts[0].held_cents++,
    (t:any)=>t.users[0].pin_hash='x',
    (t:any)=>t.idempotency_keys.push({family_id:'f',actor_user_id:'p',idempotency_key:'k',request_hash:'h',response_json:'{"token":"x"}',created_at:'2025-01-01'}),
    (t:any)=>t.uploaded_assets[0].byte_size++,
    (t:any)=>delete t.ledger_events[0].actor_user_id,
  ]){
    const s=sample('f',1,1)
    validateSnapshot(s,'f')
    change(s.tables)
    let rejected=false
    try{validateSnapshot(s,'f')}catch{rejected=true}
    expect(rejected).toBe(true)
  }
})

test('interruption and quota keep the old index and clean abandoned chunks',async()=>{
  await open('./App.tsx',{platform:'ios'})
  const id='power', initial=sample(id), next=sample(id,2,2)
  await commitFamily(id,0,initial)
  const keys=(await Storage.keys()).length
  const write=Storage.setItem
  for(const mode of ['power','quota']){
    let writes=0
    Storage.setItem=async(k,v)=>{
      if(mode==='power'?k===scope+'db:'+id+':':++writes===2)throw new Error(mode)
      await write(k,v)
    }
    let error=''
    try{await commitFamily(id,1,next)}catch(e){error=(e as Error).message}finally{Storage.setItem=write}
    expect(error).toBe(mode)
    const storage:Record<string,string>={}
    for(const k of await Storage.keys())storage[k]=(await Storage.getItem(k))!
    await open('./App.tsx',{platform:'ios',storage})
    expect(await revision(id)).toBe(1)
    expect(JSON.stringify(await readFamily(id))).toBe(JSON.stringify(initial))
    expect((await Storage.keys()).length).toBe(keys)
  }
  const results=await Promise.allSettled([commitFamily(id,1,next),commitFamily(id,1,initial)])
  expect(results.map(r=>r.status).join()).toBe('fulfilled,rejected')
  expect(JSON.stringify(await readFamily(id))).toBe(JSON.stringify(next))
})

test('nested family ids cannot remove each other’s blocks',async()=>{
  await open('./App.tsx',{platform:'ios'})
  await commitFamily('a:b',0,sample('a:b'))
  await readFamily('a')
  expect(await revision('a:b')).toBe(1)
})

test('independent local backup and portable files keep photos and progress, reject incomplete or foreign data',async()=>{
  await open('./App.tsx',{platform:'ios'})
  const original=sample('photos',2,1)
  original.tables.learning_progress.push({family_id:'photos',child_user_id:'c',course_item_id:'budget',status:'completed',attempts:1,updated_at:original.createdAt})
  await commitFamily('photos',0,original)
  await saveBackup('photos')
  await commitFamily('photos',1,sample('photos',3))
  const copy=(await readBackup('photos'))!
  expect(copy.tables.ledger_events.length).toBe(2)
  expect(await revision('photos')).toBe(2)
  const [file]=await encodeBackup(copy)
  const data=new File([file.bytes],file.name)
  expect(JSON.stringify(await decodeBackup([data],'photos'))===JSON.stringify(copy)).toBe(true)
  await expect(decodeBackup([data],'other')).rejects.toThrow('不属于当前家庭')
  await expect(decodeBackup([data,data],'photos')).rejects.toThrow('不完整')
  file.bytes[file.bytes.length-1]^=1
  await expect(decodeBackup([new File([file.bytes],file.name)],'photos')).rejects.toThrow('已损坏')
  expect((await readFamily('photos'))!.tables.ledger_events.length).toBe(3)
})

test('large native exports can be reassembled in any order but not with missing or duplicate parts',async()=>{
  await open('./App.tsx',{platform:'android'})
  const original=sample('split',2,65)
  const files=(await encodeBackup(original)).map(f=>new File([f.bytes],f.name))
  expect(files.length).toBe(2)
  expect(files[0].size<=8*1024*1024).toBe(true)
  await expect(decodeBackup([files[0]],'split')).rejects.toThrow('不完整')
  await expect(decodeBackup([files[0],files[0]],'split')).rejects.toThrow('不完整')
  const restored=await decodeBackup(files.reverse(),'split')
  expect(JSON.stringify(restored)===JSON.stringify(original)).toBe(true)
})

for(const os of ['ios','android'] as const)test('reopen 1000 events and 10 images '+os,async()=>{
  await open('./App.tsx',{platform:os})
  const s=sample(os,1000,10), raw=JSON.stringify(s), start=Date.now()
  await commitFamily(os,0,s)
  const saved=Date.now()
  const data=await readFamily(os)
  console.log(os,new TextEncoder().encode(raw).length,'bytes',saved-start,'write ms',Date.now()-saved,'read ms')
  expect(JSON.stringify(data)===raw).toBe(true)
})

test('same-size block damage is detected on read',async()=>{
  await open('./App.tsx',{platform:'android'})
  await commitFamily('damaged',0,sample('damaged'))
  const index=JSON.parse((await Storage.getItem(scope+'db:damaged:'))!)
  const block=index.blocks[0]
  await Storage.setItem(block,(await Storage.getItem(block))!.replace('甲','丙'))
  let rejected=false
  try{await readFamily('damaged')}catch{rejected=true}
  expect(rejected).toBe(true)
})

test('import Asia Pacific family time zones on device',async()=>{
  for(const zone of ['Asia/Shanghai','Asia/Tokyo','Asia/Singapore','Asia/Hong_Kong','Asia/Taipei','Australia/Sydney']){
    const value=emptyFamily('ap','p','甲',zone)
    expect(validateSnapshot(value,'ap').tables.families[0].timezone).toBe(zone)
  }
})
