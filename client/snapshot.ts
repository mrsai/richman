export const backupLimitMiB=40
export const chunkSize=256*1024
export const maxBackupParts=backupLimitMiB*1024*1024/chunkSize
export const columns:Record<string,string>={
  families:'id,timezone,default_annual_rate_ppm,last_interest_date,created_at,updated_at',
  users:'id,family_id,display_name,avatar_key,role',
  child_accounts:'family_id,child_user_id,principal_cents,earnings_cents,held_cents,spent_cents,annual_rate_ppm,interest_carry_microcents,next_annual_rate_ppm,created_at,updated_at',
  goals:'id,family_id,child_user_id,title,target_cents,image_kind,image_ref,status,redeemed_at,created_at,updated_at',
  tasks:'id,family_id,child_user_id,created_by_user_id,origin,title,category,reward_cents,status,reject_reason,created_at,submitted_at,reviewed_at,reviewed_by_user_id',
  withdrawal_requests:'id,family_id,child_user_id,goal_id,amount_cents,reason,status,created_at,reviewed_at,reviewed_by_user_id',
  deposit_requests:'id,family_id,child_user_id,amount_cents,reason,status,created_at,reviewed_at,reviewed_by_user_id',
  job_requests:'id,family_id,child_user_id,title,expected_reward_cents,status,created_at,reviewed_at,reviewed_by_user_id,created_task_id',
  task_templates:'id,family_id,title,category,reward_cents,created_at,updated_at',
  daily_accruals:'family_id,child_user_id,accrual_date,principal_basis_cents,rate_ppm,interest_paid_cents,carry_microcents,created_at,carry_in_microcents',
  ledger_events:'id,family_id,child_user_id,event_type,principal_delta_cents,earnings_delta_cents,spent_delta_cents,title,occurred_at,effective_date,actor_user_id,related_task_id,related_withdrawal_id,related_deposit_id,related_accrual_date,reverses_event_id',
  learning_exam:'family_id,child_user_id,best_score,task_id',
  learning_progress:'family_id,child_user_id,course_item_id,status,attempts,completed_at,updated_at',
  uploaded_assets:'id,family_id,owner_user_id,mime_type,byte_size,width,height,created_at',
  audit_events:'id,family_id,actor_user_id,action,entity_type,entity_id,occurred_at',
  idempotency_keys:'family_id,actor_user_id,idempotency_key,request_hash,response_json,created_at',
}
export type Row=Record<string,any>
export type SnapshotV2={version:2;familyId:string;createdAt:string;tables:Record<string,Row[]>;images:Record<string,string>}
export function familyDay(timezone:string){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date())
  return ['year','month','day'].map(key=>parts.find(p=>p.type===key)!.value).join('-')
}
export const shift=(day:string,n:number)=>new Date(Date.parse(day+'T00:00:00Z')+86400000*n).toISOString().slice(0,10)
export function emptyFamily(id:string,parent:string,name:string,timezone:string):SnapshotV2{
  const tables:SnapshotV2['tables']=Object.fromEntries(Object.keys(columns).map(k=>[k,[]]))
  const createdAt=new Date().toISOString()
  tables.families.push({id,timezone,last_interest_date:shift(familyDay(timezone),-1),default_annual_rate_ppm:70000,created_at:createdAt,updated_at:createdAt})
  tables.users.push({family_id:id,id:parent,display_name:name,role:'parent'})
  return {version:2,familyId:id,createdAt,tables,images:{}}
}
export async function digest(bytes:Uint8Array){
  const result=await crypto.subtle.digest('SHA-256',bytes.slice().buffer)
  return Array.from(new Uint8Array(result),v=>v.toString(16).padStart(2,'0')).join('')
}
function check(ok:unknown):asserts ok{if(!ok)throw new Error('账本数据不完整或不属于此家庭。')}
const nullable=new Set(['avatar_key','next_annual_rate_ppm','redeemed_at','reject_reason','submitted_at','reviewed_at',
  'reviewed_by_user_id','goal_id','created_task_id','related_task_id','related_withdrawal_id','related_deposit_id',
  'related_accrual_date','reverses_event_id','task_id','completed_at'])
const composite:Record<string,string[]>={
  learning_exam:['child_user_id'], learning_progress:['child_user_id','course_item_id'],
  daily_accruals:['child_user_id','accrual_date'],idempotency_keys:['actor_user_id','idempotency_key']
}
// Only replay fields returned by business operations, including exam submissions.
function checkResponse(value:unknown,nested=false){
  check(value&&typeof value==='object'&&!Array.isArray(value))
  for(const [key,v] of Object.entries(value)){
    if(key==='exam'&&!nested)checkResponse(v,true)
    else if(key==='ids')check(Array.isArray(v)&&v.every(id=>typeof id==='string'))
    else if(['ok','unlocked'].includes(key))check(typeof v==='boolean')
    else if(['score','bestScore','rewardCents','amountCents','heldCents'].includes(key))check(Number.isSafeInteger(v)||key==='bestScore'&&v===null)
    else check(['id','taskId','status','displayName'].includes(key)&&(typeof v==='string'||v===null))
  }
}
export function validateSnapshot(value:unknown,id:string):SnapshotV2{
  check(typeof id==='string'&&id.length>0)
  const s=value as SnapshotV2
  check(s?.version===2&&s.familyId===id&&typeof s.createdAt==='string'&&Number.isFinite(Date.parse(s.createdAt))&&Object.keys(s).length===5)
  const t=s.tables
  check(Object.keys(t).length===Object.keys(columns).length&&s.images&&typeof s.images==='object'&&!Array.isArray(s.images))
  const ids:Record<string,Set<string>>={}
  for(const [table,list] of Object.entries(columns)){
    const fields=list.split(',')
    check(Array.isArray(t[table]))
    const seen=ids[table]=new Set<string>()
    for(const row of t[table]){
      check((table==='families'?row.id:row.family_id)===id)
      check(Object.keys(row).every(k=>fields.includes(k)))
      for(const k of fields){
        const v=row[k]
        if(v==null&&nullable.has(k))continue
        if(/cents$|ppm$|^(width|height|byte_size|attempts|best_score)$/.test(k)){
          check(Number.isSafeInteger(v))
          if(!k.endsWith('_delta_cents'))check(v>=0)
          if(k.endsWith('ppm'))check(v<=1000000)
          if(k.endsWith('microcents'))check(v<1000000)
          if(['amount_cents','target_cents','reward_cents','expected_reward_cents'].includes(k))check(v>0)
        }else if(k==='actor_user_id'&&table==='ledger_events'&&row.event_type==='interest')check(v===null)
        else check(typeof v==='string')
      }
      if(composite[table]){
        const key=JSON.stringify(composite[table].map(k=>row[k]))
        check(!seen.has(key))
        seen.add(key)
      }
      if(table==='idempotency_keys')checkResponse(JSON.parse(row.response_json))
      if(fields.includes('id')){
        check(typeof row.id==='string'&&row.id&&!(row.id in Object.prototype)&&!seen.has(row.id))
        seen.add(row.id)
      }
    }
  }
  check(t.families.length===1&&t.users.filter(u=>u.role==='parent').length===1)
  const f=t.families[0]
  check(shift(f.last_interest_date,0)===f.last_interest_date&&Number.isSafeInteger(f.default_annual_rate_ppm))
  familyDay(f.timezone)
  const children=new Set(t.users.filter(u=>u.role==='child').map(u=>u.id))
  check(children.size+1===t.users.length&&children.size===t.child_accounts.length)
  check(t.users.every(u=>typeof u.display_name==='string'&&u.display_name))
  for(const [name,rows] of Object.entries(t))for(const r of rows){
    if(columns[name].includes('child_user_id'))check(children.has(r.child_user_id))
    for(const k of ['actor_user_id','owner_user_id','created_by_user_id','reviewed_by_user_id'])if(r[k]!=null)check(ids.users.has(r[k]))
    for(const [k,table] of Object.entries({goal_id:'goals',task_id:'tasks',related_task_id:'tasks',created_task_id:'tasks',related_withdrawal_id:'withdrawal_requests',related_deposit_id:'deposit_requests',reverses_event_id:'ledger_events'})){
      if(r[k]!=null)check(t[table].some(x=>x.id===r[k]&&x.child_user_id===r.child_user_id))
    }
  }
  for(const event of t.ledger_events){
    check((event.event_type==='interest')===(event.related_accrual_date!=null))
    if(event.related_accrual_date!=null)check(ids.daily_accruals.has(JSON.stringify([event.child_user_id,event.related_accrual_date])))
    check((event.event_type==='task_reward')===(event.related_task_id!=null))
    check((event.event_type==='reversal')===(event.reverses_event_id!=null))
    check(event.reverses_event_id!==event.id)
  }
  for(const a of t.child_accounts){
    const child=a.child_user_id
    check(children.delete(child)&&Number.isSafeInteger(a.annual_rate_ppm)&&a.annual_rate_ppm>=0&&a.annual_rate_ppm<=1000000)
    const ledger=t.ledger_events.filter(e=>e.child_user_id===child)
    for(const field of ['principal','earnings','spent']){
      const sum=ledger.reduce((n,e)=>n+e[field+'_delta_cents'],0)
      check(Number.isSafeInteger(sum)&&sum>=0&&sum===a[field+'_cents'])
    }
    const held=t.withdrawal_requests.filter(w=>w.child_user_id===child&&w.status==='pending').reduce((sum,w)=>sum+w.amount_cents,0)
    check(held===a.held_cents&&held>=0&&held<=a.principal_cents+a.earnings_cents)
  }
  check(Object.keys(s.images).length===t.uploaded_assets.length)
  for(const a of t.uploaded_assets){
    const data=s.images[a.id]
    check(['image/jpeg','image/png','image/webp'].includes(a.mime_type))
    check(a.width>=1&&a.width<=4096&&a.height>=1&&a.height<=4096&&a.byte_size>=1&&a.byte_size<=5242880)
    check(typeof data==='string'&&data.length===4*Math.ceil(a.byte_size/3))
    const bytes=atob(data)
    check(bytes.length===a.byte_size&&btoa(bytes)===data)
  }
  for(const g of t.goals)check(g.image_kind==='builtin'||g.image_kind==='uploaded'&&t.uploaded_assets.some(a=>a.id===g.image_ref&&a.owner_user_id===g.child_user_id))
  return s
}
