import { chunkSize, maxBackupParts, columns, digest, validateSnapshot, type Row, type SnapshotV2 } from '../client/snapshot'
import { grade, rewardCents, unlocked, type ExamState } from '../client/exam'
import { sendVerificationCode } from './resend'
import { privacyPage, privacyPolicy, type PrivacySettings } from './privacy'

interface Env extends PrivacySettings {
  DB: D1Database; APP_ORIGIN: string; RESEND_API_KEY?: string; RESEND_FROM_EMAIL?: string; WISH_IMAGES?: R2Bucket; IMAGES?: ImagesBinding
  DEPLOYMENT?: 'production'; PUBLIC_SIGNUP?: string; SIGNUP_LIMIT?: RateLimit
}
interface Session { id: string; session_id: string; family_id: string; role: 'parent'|'child' }

class HttpError extends Error { constructor(readonly status:number,message:string){super(message)} }
const json=(v:unknown,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store'}})
function bad(status:number,message:string):never { throw new HttpError(status,message) }
const iso=()=>new Date().toISOString()
const shiftDay=(value:string,offset:number)=>{const d=new Date(value+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10)}
function familyDate(timezone:string,instant=new Date()){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(instant)
  return ['year','month','day'].map(type=>parts.find(part=>part.type===type)?.value).join('-')
}
function dayRate(ppm:number){
  return BigInt(Math.floor((Math.pow(1+ppm/1_000_000,1/365)-1)*1e15))
}
function accrue(principal:number,ppm:number,carry:number){
  const micro=BigInt(principal)*dayRate(ppm)/1_000_000_000n+BigInt(carry)
  return {paid:Number(micro/1_000_000n),carry:Number(micro%1_000_000n)}
}
const uuid=()=>crypto.randomUUID()
function token(bytes=32){
  const values=new Uint8Array(bytes)
  crypto.getRandomValues(values)
  let binary=''
  for(const value of values)binary+=String.fromCharCode(value)
  return btoa(binary).replaceAll('+','-').replaceAll('/','_').replaceAll('=','')
}

async function parse(request:Request){
  try {
    const value:unknown=await request.json()
    if(typeof value!=='object'||value===null||Array.isArray(value))bad(400,'请求格式错误')
    return value as Record<string,unknown>
  } catch(e){if(e instanceof HttpError)throw e;return bad(400,'请求格式错误')}
}
function amount(value:unknown){
  if(typeof value!=='number'||!Number.isFinite(value)||value<=0||value>1_000_000)bad(400,'金额须大于 0 且不超过 ¥1,000,000')
  const cents=Math.round(value*100)
  if(!Number.isSafeInteger(cents)||cents/100!==value)bad(400,'金额最多保留两位小数')
  return cents
}
function clean(value:unknown,max=240){
  if(typeof value!=='string'||!value.trim()||value.trim().length>max)bad(400,'请填写有效内容')
  return value.trim()
}
function category(value:unknown){
  if(value!=='chore'&&value!=='study'&&value!=='sport'&&value!=='habit'&&value!=='other')bad(400,'无效任务类别')
  return value
}
async function hash(s:string){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
}
// Hosted Workers cap each PBKDF2 call at 100,000 iterations. Keep old unprefixed salts readable.
const credentialSalt=()=>'v2:'+token(16)
async function credentialHash(pin:string,salt:string,iterations:number){
  const encoder=new TextEncoder()
  let bits=encoder.encode(pin)
  const passes=salt.startsWith('v2:')?Math.ceil(iterations/100_000):1
  for(let i=0;i<passes;i++){
    const key=await crypto.subtle.importKey('raw',bits,'PBKDF2',false,['deriveBits'])
    bits=new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',iterations:iterations/passes,salt:encoder.encode(i?salt+':'+i:salt)},key,256))
  }
  let binary=''
  for(const value of bits)binary+=String.fromCharCode(value)
  return btoa(binary)
}
const pinHash=(pin:string,salt:string)=>credentialHash(pin,salt,120_000)
const passwordHash=(password:string,salt:string)=>credentialHash(password,salt,600_000)
function password(value:unknown){
  if(typeof value!=='string'||value.length<10||value.length>128)bad(400,'密码须为 10 至 128 个字符')
  return value
}
async function trustDevice(env:Env,userId:string){
  const unlock=token(), at=iso(), expires=new Date(Date.now()+90*24*60*60_000).toISOString()
  await env.DB.batch([
    env.DB.prepare('DELETE FROM trusted_devices WHERE user_id=? AND expires_at<=?').bind(userId,at),
    env.DB.prepare('INSERT INTO trusted_devices(token_hash,user_id,expires_at) VALUES(?,?,?)').bind(await hash(unlock),userId,expires),
  ])
  return unlock
}
function email(value:unknown){
  if(typeof value!=='string')bad(400,'请输入有效邮箱')
  const normalized=value.trim().toLowerCase()
  if(normalized.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized))bad(400,'请输入有效邮箱')
  return normalized
}
// The existing unique parent login column also indexes family names. They can never match an email.
function familyLogin(value:unknown){
  const name=typeof value==='string'?value.trim().toLowerCase():''
  if(!/^[a-z0-9\u4e00-\u9fff_-]{4,32}$/.test(name))bad(400,'家庭账号请用 4 至 32 个汉字、字母、数字、下划线或短横线')
  return 'family:'+name
}
function pin(value:unknown){
  if(typeof value!=='string'||!/^[0-9]{6}$/.test(value))bad(400,'PIN 必须是 6 位数字')
  return value
}
function code(){return String(crypto.getRandomValues(new Uint32Array(1))[0]%1_000_000).padStart(6,'0')}
async function createSession(env:Env,user:{id:string;family_id:string;role:'parent'|'child'}){
  const raw=token()
  const at=iso(), expires=new Date(Date.now()+30*24*60*60*1000).toISOString()
  await env.DB.prepare('INSERT INTO auth_sessions(id,family_id,user_id,token_hash,expires_at,created_at,last_seen_at) VALUES(?,?,?,?,?,?,?)')
    .bind(uuid(),user.family_id,user.id,await hash(raw),expires,at,at).run()
  return {token:raw,expiresAt:expires}
}
function idempotency(request:Request){
  const key=request.headers.get('Idempotency-Key')
  if(!key||key.length>128)bad(400,'缺少幂等键')
  return key
}
async function session(request:Request,env:Env):Promise<Session>{
  const auth=request.headers.get('Authorization')
  if(!auth?.startsWith('Bearer '))bad(401,'需要登录')
  const token=auth.slice(7)
  if(!token||token.length>512)bad(401,'需要登录')
  const row=await env.DB.prepare(
    'SELECT u.id,s.id session_id,s.family_id,u.role FROM auth_sessions s JOIN users u ON u.id=s.user_id AND u.family_id=s.family_id WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND u.is_active=1 LIMIT 1'
  ).bind(await hash(token),iso()).first<Session>()
  if(!row)bad(401,'登录已失效，请重新登录')
  return row
}
async function account(env:Env,family:string,child:string){
  const row=await env.DB.prepare(
    'SELECT principal_cents,earnings_cents,held_cents,spent_cents,account_version FROM child_accounts WHERE family_id=? AND child_user_id=?'
  ).bind(family,child).first<{principal_cents:number;earnings_cents:number;held_cents:number;spent_cents:number;account_version:number}>()
  if(!row)bad(404,'找不到孩子账户')
  return row
}
async function settleFamily(env:Env,familyId:string,targetDate:string,budget={remaining:14}):Promise<boolean>{
  // Each attempt uses up to three D1 calls. Leave room for the request's other work.
  while(budget.remaining>0){
    budget.remaining--
    const family=await env.DB.prepare('SELECT last_interest_date FROM families WHERE id=?').bind(familyId).first<{last_interest_date:string}>()
    if(!family||family.last_interest_date>=targetDate)return true
    const last=family.last_interest_date, day=shiftDay(last,1)
    try{
      await settleDay(env,familyId,last,day)
      if(day===targetDate)return true
    }catch(error){
      if(!isWriteConflict(error))throw error
    }
  }
  return false
}
async function settleDay(env:Env,familyId:string,last:string,day:string){
  const children=await env.DB.prepare('SELECT child_user_id,principal_cents,annual_rate_ppm,next_annual_rate_ppm,interest_carry_microcents,account_version FROM child_accounts WHERE family_id=? ORDER BY child_user_id')
    .bind(familyId).all<{child_user_id:string;principal_cents:number;annual_rate_ppm:number;next_annual_rate_ppm:number|null;interest_carry_microcents:number;account_version:number}>()
  const at=iso(), effectiveDate=shiftDay(day,1)
  const statements=[
    env.DB.prepare('UPDATE families SET last_interest_date=?,updated_at=? WHERE id=? AND last_interest_date=?')
      .bind(day,at,familyId,last),
    ...guard().map(q=>env.DB.prepare(q.sql)),
  ]
  for(const child of children.results){
    const interest=accrue(child.principal_cents,child.annual_rate_ppm,child.interest_carry_microcents)
    statements.push(
      env.DB.prepare('UPDATE child_accounts SET principal_cents=principal_cents+?,interest_carry_microcents=?,annual_rate_ppm=COALESCE(next_annual_rate_ppm,annual_rate_ppm),next_annual_rate_ppm=NULL,account_version=account_version+1,updated_at=? WHERE family_id=? AND child_user_id=? AND account_version=?')
        .bind(interest.paid,interest.carry,at,familyId,child.child_user_id,child.account_version),
      ...guard().map(q=>env.DB.prepare(q.sql)),
      env.DB.prepare('INSERT INTO daily_accruals(family_id,child_user_id,accrual_date,principal_basis_cents,rate_ppm,interest_paid_cents,carry_microcents,created_at,carry_in_microcents) VALUES(?,?,?,?,?,?,?,?,?)')
        .bind(familyId,child.child_user_id,day,child.principal_cents,child.annual_rate_ppm,interest.paid,interest.carry,at,child.interest_carry_microcents),
      ...(interest.paid?[env.DB.prepare("INSERT INTO ledger_events(id,family_id,child_user_id,event_type,principal_delta_cents,title,occurred_at,effective_date,actor_user_id,related_accrual_date) VALUES(?,?,?,'interest',?,'每日利息',?,?,NULL,?)")
        .bind(uuid(),familyId,child.child_user_id,interest.paid,at,effectiveDate,day)]:[]),
    )
  }
  await env.DB.batch(statements)
}
async function settleDue(env:Env,familyId:string){
  const instant=new Date()
  const row=await env.DB.prepare('SELECT timezone FROM families WHERE id=?').bind(familyId).first<{timezone:string}>()
  if(!row)bad(404,'找不到家庭账本')
  const today=familyDate(row.timezone,instant)
  if(!await settleFamily(env,familyId,shiftDay(today,-1)))bad(503,'账本正在补结，请稍后刷新')
  return today
}
function parent(s:Session){if(s.role!=='parent')bad(403,'只有家长可以执行此操作')}
async function replay(env:Env,s:Session,key:string,payload:unknown){
  const requestHash=await hash(JSON.stringify(payload))
  const row=await env.DB.prepare(
    'SELECT request_hash,response_json FROM idempotency_keys WHERE family_id=? AND actor_user_id=? AND idempotency_key=?'
  ).bind(s.family_id,s.id,key).first<{request_hash:string;response_json:string}>()
  if(!row)return {requestHash,response:null as Response|null}
  if(row.request_hash!==requestHash)bad(409,'幂等键已用于另一项操作')
  return {requestHash,response:new Response(row.response_json,{headers:{'Content-Type':'application/json','Cache-Control':'no-store'}})}
}
function guard(){return [
  {sql:'INSERT INTO write_guard VALUES (changes())'},
  {sql:'DELETE FROM write_guard'},
]}
function isWriteConflict(error:unknown){
  return error instanceof Error&&error.message.includes('CHECK constraint failed: affected_rows')
}
function guardAccountingDate(env:Env,familyId:string,today:string){
  return [
    env.DB.prepare('INSERT INTO write_guard SELECT count(*) FROM families WHERE id=? AND last_interest_date=?')
      .bind(familyId,shiftDay(today,-1)),
    env.DB.prepare('DELETE FROM write_guard'),
  ]
}
async function commitAccount(env:Env,s:Session,accountId:string,version:number,delta:number,type:string,title:string,key:string,payload:unknown,today:string){
  const checked=await replay(env,s,key,payload)
  if(checked.response)return checked.response
  if(!Number.isSafeInteger(delta)||Math.abs(delta)>100_000_000)bad(400,'金额超出范围')
  const next=delta>=0?'principal_cents=principal_cents+?':'earnings_cents=earnings_cents+?'
  const amount=Math.abs(delta)
  const result={ok:true,amountCents:amount}
  const statements=[
    env.DB.prepare('UPDATE child_accounts SET '+next+',account_version=account_version+1,updated_at=? WHERE family_id=? AND child_user_id=? AND account_version=? AND (principal_cents+earnings_cents+?) BETWEEN held_cents AND 10000000000').bind(delta,iso(),s.family_id,accountId,version,delta),
    ...guard().map(q=>env.DB.prepare(q.sql)),
    ...guardAccountingDate(env,s.family_id,today),
    env.DB.prepare('INSERT INTO ledger_events (id,family_id,child_user_id,event_type,principal_delta_cents,earnings_delta_cents,title,occurred_at,effective_date,actor_user_id) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(uuid(),s.family_id,accountId,type,delta>=0?amount:0,delta<0?-amount:0,title,iso(),today,s.id),
    env.DB.prepare('INSERT INTO idempotency_keys (family_id,actor_user_id,idempotency_key,request_hash,response_json,created_at) VALUES (?,?,?,?,?,?)').bind(s.family_id,s.id,key,checked.requestHash,JSON.stringify(result),iso()),
  ]
  const results=await env.DB.batch(statements)
  if(results[0].meta.changes!==1)bad(409,'账户已更新或余额不足，请刷新后重试')
  return json(result)
}
async function deposit(request:Request,env:Env,s:Session,childId:string){
  parent(s)
  const input=await parse(request), cents=amount(input.amount), title=clean(input.title)
  const today=await settleDue(env,s.family_id)
  const a=await account(env,s.family_id,childId)
  return commitAccount(env,s,childId,a.account_version,cents,'deposit',title,idempotency(request),{childId,cents,title},today)
}
async function transferToPrincipal(request:Request,env:Env,s:Session,childId:string){
  if(s.role!=='child'||s.id!==childId)bad(403,'只有孩子可以转存自己的收益')
  const input=await parse(request), cents=amount(input.amount), key=idempotency(request)
  const payload={childId,cents,action:'transfer_to_principal'}
  const checked=await replay(env,s,key,payload)
  if(checked.response)return checked.response
  const today=await settleDue(env,s.family_id)
  const current=await account(env,s.family_id,childId)
  if(current.earnings_cents<cents)bad(409,'收益余额不足，请刷新后重试')
  const at=iso(), result={ok:true,amountCents:cents}
  const statements=[
    ...guardAccountingDate(env,s.family_id,today),
    env.DB.prepare('UPDATE child_accounts SET principal_cents=principal_cents+?,earnings_cents=earnings_cents-?,account_version=account_version+1,updated_at=? WHERE family_id=? AND child_user_id=? AND earnings_cents>=?')
      .bind(cents,cents,at,s.family_id,childId,cents),
    ...guard().map(q=>env.DB.prepare(q.sql)),
    env.DB.prepare('INSERT INTO ledger_events(id,family_id,child_user_id,event_type,principal_delta_cents,earnings_delta_cents,title,occurred_at,effective_date,actor_user_id) VALUES(?,?,? ,\'transfer_to_principal\',?,?,\'转存收益\',?,?,?)')
      .bind(uuid(),s.family_id,childId,cents,-cents,at,today,s.id),
    env.DB.prepare('INSERT INTO idempotency_keys VALUES(?,?,?,?,?,?)').bind(s.family_id,s.id,key,checked.requestHash,JSON.stringify(result),at),
  ]
  try{
    await env.DB.batch(statements)
  }catch(error){
    const retried=await replay(env,s,key,payload)
    if(retried.response)return retried.response
    if((await account(env,s.family_id,childId)).earnings_cents<cents)bad(409,'收益余额不足，请刷新后重试')
    throw error
  }
  return json(result)
}
async function createTask(request:Request,env:Env,s:Session,childId:string){
  if(s.role==='child'&&s.id!==childId)bad(403,'只能为自己创建任务')
  const input=await parse(request)
  const title=clean(input.title,160)
  const reward=amount(input.reward)
  const kind=category(input.category)
  const key=idempotency(request), payload={childId,title,reward,kind}
  const checked=await replay(env,s,key,payload)
  if(checked.response)return checked.response
  await settleDue(env,s.family_id)
  await account(env,s.family_id,childId)
  const taskId=uuid(), at=iso()
  const result={ok:true,id:taskId,status:'pending'}
  const statements=[
    env.DB.prepare('INSERT INTO tasks(id,family_id,child_user_id,created_by_user_id,origin,title,category,reward_cents,status,created_at) VALUES(?,?,?,?,?,?,?,? ,\'pending\',?)')
      .bind(taskId,s.family_id,childId,s.id,s.role,title,kind,reward,at),
    env.DB.prepare('INSERT INTO idempotency_keys VALUES(?,?,?,?,?,?)')
      .bind(s.family_id,s.id,key,checked.requestHash,JSON.stringify(result),at),
  ]
  await env.DB.batch(statements)
  return json(result,201)
}
async function examState(env:Env,s:Session):Promise<ExamState>{
  const labs=await env.DB.prepare("SELECT course_item_id FROM learning_progress WHERE family_id=? AND child_user_id=? AND status='completed'")
    .bind(s.family_id,s.id).all<{course_item_id:string}>()
  const row=await env.DB.prepare(`SELECT best_score,task_id,status,reward_cents FROM learning_exam e
    LEFT JOIN tasks t ON t.id=e.task_id WHERE e.family_id=? AND e.child_user_id=?`)
    .bind(s.family_id,s.id).first<{best_score:number;task_id:string|null;status:ExamState['status']|null;reward_cents:number}>()
  const status=row?.status??'none'
  return {unlocked:unlocked(labs.results.map(x=>x.course_item_id)),bestScore:row?.best_score??null,taskId:row?.task_id??null,status,
    rewardCents:status==='submitted'||status==='completed'?row!.reward_cents:rewardCents(row?.best_score??0)}
}

async function examRequest(request:Request,env:Env,s:Session,action:string,ordinaryTask?:string){
  if(s.role!=='child')bad(403,'只有孩子可以参加考试')
  if(!action)return corsJson(request,env,await examState(env,s))
  const answers=action==='submit'?(await parse(request)).answers as number[]:undefined
  const key=idempotency(request), payload=ordinaryTask?{taskId:ordinaryTask,action:'submit'}:{exam:action,answers}
  const checked=await replay(env,s,key,payload)
  if(checked.response)return checked.response
  const exam=await examState(env,s)
  if(!exam.unlocked)bad(409,'请先完成所有练习')
  const at=iso(), batch:D1PreparedStatement[]=[]
  let result:unknown
  if(action==='submit'){
    const score=grade(answers!)
    if(score===null)bad(400,'请完整作答')
    batch.push(env.DB.prepare(`INSERT INTO learning_exam(family_id,child_user_id,best_score) VALUES(?,?,?)
      ON CONFLICT(family_id,child_user_id) DO UPDATE SET best_score=MAX(best_score,excluded.best_score)`).bind(s.family_id,s.id,score))
    exam.bestScore=Math.max(exam.bestScore??0,score)
    if(exam.status!=='completed'&&exam.status!=='submitted')exam.rewardCents=rewardCents(exam.bestScore)
    result={score,exam}
  }else{
    if(!exam.rewardCents||exam.status==='submitted'||exam.status==='completed')return corsJson(request,env,{error:'当前无法申请奖励',exam},409)
    const title='学习财商模块 · '+exam.bestScore+' 分', id=exam.taskId??uuid()
    if(!exam.taskId){
      batch.push(env.DB.prepare(`INSERT INTO tasks(id,family_id,child_user_id,created_by_user_id,origin,title,category,reward_cents,status,created_at,submitted_at)
        VALUES(?,?,?,?,'child',?,'study',?,'submitted',?,?)`).bind(id,s.family_id,s.id,s.id,title,exam.rewardCents,at,at))
    }else{
      batch.push(env.DB.prepare(`UPDATE tasks SET title=?,reward_cents=?,status='submitted',submitted_at=?,reject_reason=NULL,reviewed_at=NULL,reviewed_by_user_id=NULL
        WHERE id=? AND family_id=? AND child_user_id=? AND status=?`).bind(title,exam.rewardCents,at,id,s.family_id,s.id,exam.status),
        ...guard().map(q=>env.DB.prepare(q.sql)))
    }
    batch.push(env.DB.prepare('UPDATE learning_exam SET task_id=? WHERE family_id=? AND child_user_id=? AND best_score=? AND task_id IS ?')
      .bind(id,s.family_id,s.id,exam.bestScore,exam.taskId),...guard().map(q=>env.DB.prepare(q.sql)))
    result=ordinaryTask?{ok:true,id,status:'submitted'}:{...exam,taskId:id,status:'submitted'}
  }
  batch.push(env.DB.prepare('INSERT INTO idempotency_keys VALUES(?,?,?,?,?,?)')
    .bind(s.family_id,s.id,key,checked.requestHash,JSON.stringify(result),at))
  try{await env.DB.batch(batch)}catch(error){
    const retry=await replay(env,s,key,payload)
    if(retry.response)return retry.response
    if(isWriteConflict(error))return corsJson(request,env,{error:'考试状态已更新',exam:await examState(env,s)},409)
    throw error
  }
  return corsJson(request,env,result)
}
async function submitTask(request:Request,env:Env,s:Session,taskId:string){
  if(s.role!=='child')bad(403,'只有孩子可以提交任务')
  if(await env.DB.prepare('SELECT 1 FROM learning_exam WHERE family_id=? AND child_user_id=? AND task_id=?').bind(s.family_id,s.id,taskId).first())
    return examRequest(request,env,s,'claim',taskId)
  const key=idempotency(request), payload={taskId,action:'submit'}
  const checked=await replay(env,s,key,payload)
  if(checked.response)return checked.response
  const at=iso(), result={ok:true,id:taskId,status:'submitted'}
  const statements=[
    env.DB.prepare("UPDATE tasks SET status='submitted',submitted_at=? WHERE family_id=? AND id=? AND child_user_id=? AND status='pending'")
      .bind(at,s.family_id,taskId,s.id),
    ...guard().map(q=>env.DB.prepare(q.sql)),
    env.DB.prepare('INSERT INTO idempotency_keys VALUES(?,?,?,?,?,?)')
      .bind(s.family_id,s.id,key,checked.requestHash,JSON.stringify(result),at),
  ]
  await env.DB.batch(statements)
  return json(result)
}
async function reviewTask(request:Request,env:Env,s:Session,taskId:string,approve:boolean){
  parent(s)
  const today=await settleDue(env,s.family_id)
  const task=await env.DB.prepare('SELECT child_user_id,title,reward_cents,status FROM tasks WHERE family_id=? AND id=?')
    .bind(s.family_id,taskId).first<{child_user_id:string;title:string;reward_cents:number;status:string}>()
  if(!task)bad(404,'找不到这项任务')
  const input=approve?{}:await parse(request)
  const reason=approve?null:clean(input.reason)
  const key=idempotency(request), payload={taskId,approve,reason}
  const checked=await replay(env,s,key,payload)
  if(checked.response)return checked.response
  if(task.status!=='submitted')bad(409,'任务当前不在待验收状态')
  const at=iso(), status=approve?'completed':'pending'
  const result={ok:true,id:taskId,status,rewardCents:approve?task.reward_cents:0}
  const statements=[
    env.DB.prepare('UPDATE tasks SET status=?,reject_reason=?,reviewed_at=?,reviewed_by_user_id=? WHERE family_id=? AND id=? AND status=\'submitted\'')
      .bind(status,reason,at,s.id,s.family_id,taskId),
    ...guard().map(q=>env.DB.prepare(q.sql)),
  ]
  if(approve){
    const a=await account(env,s.family_id,task.child_user_id)
    if(a.principal_cents+a.earnings_cents+task.reward_cents>10_000_000_000)bad(409,'账户余额超出上限')
    statements.push(
      ...guardAccountingDate(env,s.family_id,today),
      env.DB.prepare('UPDATE child_accounts SET earnings_cents=earnings_cents+?,account_version=account_version+1,updated_at=? WHERE family_id=? AND child_user_id=? AND account_version=?')
        .bind(task.reward_cents,at,s.family_id,task.child_user_id,a.account_version),
      ...guard().map(q=>env.DB.prepare(q.sql)),
      env.DB.prepare('INSERT INTO ledger_events (id,family_id,child_user_id,event_type,earnings_delta_cents,title,occurred_at,effective_date,actor_user_id,related_task_id) VALUES (?,?,?,\'task_reward\',?,?,?,?,?,?)')
        .bind(uuid(),s.family_id,task.child_user_id,task.reward_cents,task.title,at,today,s.id,taskId),
    )
  }
  statements.push(env.DB.prepare('INSERT INTO idempotency_keys VALUES(?,?,?,?,?,?)')
    .bind(s.family_id,s.id,key,checked.requestHash,JSON.stringify(result),at))
  await env.DB.batch(statements)
  return json(result)
}
async function createWithdrawal(request:Request,env:Env,s:Session,childId:string){
  if(s.role!=='child'||s.id!==childId)bad(403,'只能申请自己的支取')
  const input=await parse(request)
  const goalId=input.goalId===undefined?null:clean(input.goalId,80)
  const key=idempotency(request)
  await settleDue(env,s.family_id)
  const goal=goalId?await env.DB.prepare("SELECT title,target_cents FROM goals WHERE family_id=? AND child_user_id=? AND id=?")
    .bind(s.family_id,childId,goalId).first<{title:string;target_cents:number}>():null
  if(goalId&&!goal)bad(404,'找不到这个心愿')
  const cents=goal?.target_cents??amount(input.amount), reason=goal?.title??clean(input.reason)
  const payload=goalId?{childId,goalId}:{childId,cents,reason}
  const checked=await replay(env,s,key,payload)
  if(checked.response)return checked.response
  if(goalId&&!(await env.DB.prepare("SELECT 1 FROM goals WHERE id=? AND status='active'").bind(goalId).first()))bad(409,'这个心愿已关闭')
  if(goalId&&await env.DB.prepare("SELECT 1 FROM withdrawal_requests WHERE goal_id=? AND status='pending'").bind(goalId).first())bad(409,'这个心愿已有待处理申请')
  const a=await account(env,s.family_id,childId)
  if(a.principal_cents+a.earnings_cents-a.held_cents<cents)bad(409,'可用余额不足')
  const requestId=uuid(), result={ok:true,id:requestId,heldCents:cents}
  const statements=[
    env.DB.prepare('UPDATE child_accounts SET held_cents=held_cents+?,account_version=account_version+1,updated_at=? WHERE family_id=? AND child_user_id=? AND account_version=? AND principal_cents+earnings_cents-held_cents>=?').bind(cents,iso(),s.family_id,childId,a.account_version,cents),
    ...guard().map(q=>env.DB.prepare(q.sql)),
    ...(goalId?[env.DB.prepare("INSERT INTO write_guard SELECT count(*) FROM goals WHERE id=? AND status='active' AND target_cents=?").bind(goalId,cents),env.DB.prepare('DELETE FROM write_guard')]:[]),
    env.DB.prepare("INSERT INTO withdrawal_requests(id,family_id,child_user_id,amount_cents,reason,goal_id,status,created_at) VALUES(?,?,?,?,?,?,'pending',?)").bind(requestId,s.family_id,childId,cents,reason,goalId,iso()),
    env.DB.prepare('INSERT INTO idempotency_keys VALUES(?,?,?,?,?,?)').bind(s.family_id,s.id,key,checked.requestHash,JSON.stringify(result),iso()),
  ]
  const results=await env.DB.batch(statements)
  if(results[0].meta.changes!==1)bad(409,'余额已更新，请刷新后重试')
  return json(result,201)
}
async function resolveWithdrawal(request:Request,env:Env,s:Session,id:string,accept:boolean,cancel=false){
  if(!cancel)parent(s)
  else if(s.role!=='child')bad(403,'只能撤回自己的申请')
  const today=await settleDue(env,s.family_id)
  const w=await env.DB.prepare('SELECT id,family_id,child_user_id,amount_cents,reason,goal_id,status FROM withdrawal_requests WHERE family_id=? AND id=?').bind(s.family_id,id).first<{id:string;family_id:string;child_user_id:string;amount_cents:number;reason:string;goal_id:string|null;status:string}>()
  if(!w||(cancel&&w.child_user_id!==s.id))bad(404,'找不到这笔申请')
  const key=idempotency(request), input=cancel?{id,cancel}:{id,accept}
  const checked=await replay(env,s,key,input)
  if(checked.response)return checked.response
  if(w.status!=='pending')bad(409,'这笔申请已处理')
  const a=await account(env,s.family_id,w.child_user_id)
  const held=w.amount_cents, takeEarnings=accept?Math.min(a.earnings_cents,held):0, takePrincipal=accept?held-takeEarnings:0
  if(accept&&takePrincipal>a.principal_cents)bad(409,'账户余额不足')
  const status=accept?'paid':cancel?'cancelled':'rejected'
  const result={ok:true,status}
  const statements=[
    env.DB.prepare('UPDATE child_accounts SET held_cents=held_cents-?,earnings_cents=earnings_cents-?,principal_cents=principal_cents-?,spent_cents=spent_cents+?,account_version=account_version+1,updated_at=? WHERE family_id=? AND child_user_id=? AND account_version=? AND held_cents>=? AND earnings_cents>=? AND principal_cents>=?')
      .bind(held,takeEarnings,takePrincipal,accept?held:0,iso(),s.family_id,w.child_user_id,a.account_version,held,takeEarnings,takePrincipal),
    ...guard().map(q=>env.DB.prepare(q.sql)),
    env.DB.prepare('UPDATE withdrawal_requests SET status=?,reviewed_at=?,reviewed_by_user_id=? WHERE family_id=? AND id=? AND status=\'pending\'').bind(status,iso(),s.id,s.family_id,id),
    ...guard().map(q=>env.DB.prepare(q.sql)),
    ...(accept&&w.goal_id?[env.DB.prepare("UPDATE goals SET status='redeemed',redeemed_at=?,updated_at=? WHERE id=? AND family_id=? AND child_user_id=? AND status='active'")
      .bind(iso(),iso(),w.goal_id,s.family_id,w.child_user_id),...guard().map(q=>env.DB.prepare(q.sql))]:[]),
    ...(accept?[...guardAccountingDate(env,s.family_id,today),env.DB.prepare('INSERT INTO ledger_events (id,family_id,child_user_id,event_type,principal_delta_cents,earnings_delta_cents,spent_delta_cents,title,occurred_at,effective_date,actor_user_id,related_withdrawal_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').bind(uuid(),s.family_id,w.child_user_id,'withdrawal',-takePrincipal,-takeEarnings,held,w.reason,iso(),today,s.id,id)]:[]),
    env.DB.prepare('INSERT INTO idempotency_keys VALUES(?,?,?,?,?,?)').bind(s.family_id,s.id,key,checked.requestHash,JSON.stringify(result),iso()),
  ]
  const results=await env.DB.batch(statements)
  if(results[0].meta.changes!==1)bad(409,'账户状态已改变，请刷新后重试')
  return json(result)
}
async function resolveRequest(request:Request,env:Env,s:Session,id:string,kind:'deposit'|'job',approve:boolean){
  parent(s)
  const today=await settleDue(env,s.family_id)
  const table=kind==='deposit'?'deposit_requests':'job_requests'
  const row=await env.DB.prepare(`SELECT id,child_user_id,${kind==='deposit'?'amount_cents AS amount,reason':'expected_reward_cents AS amount,title'},status FROM ${table} WHERE family_id=? AND id=?`)
    .bind(s.family_id,id).first<{id:string;child_user_id:string;amount:number;title?:string;reason?:string;status:string}>()
  if(!row)bad(404,'找不到这项申请')
  const key=idempotency(request), payload={id,kind,approve}
  const checked=await replay(env,s,key,payload)
  if(checked.response)return checked.response
  if(row.status!=='pending')bad(409,'这项申请已处理')
  const at=iso(), result={ok:true,id,status:approve?'approved':'rejected'}
  const statements=[]
  if(kind==='deposit'&&approve){
    const a=await account(env,s.family_id,row.child_user_id)
    statements.push(
      ...guardAccountingDate(env,s.family_id,today),
      env.DB.prepare('UPDATE child_accounts SET principal_cents=principal_cents+?,account_version=account_version+1,updated_at=? WHERE family_id=? AND child_user_id=? AND account_version=? AND principal_cents+earnings_cents+?<=10000000000')
        .bind(row.amount,at,s.family_id,row.child_user_id,a.account_version,row.amount),
      ...guard().map(q=>env.DB.prepare(q.sql)),
      env.DB.prepare("INSERT INTO ledger_events(id,family_id,child_user_id,event_type,principal_delta_cents,title,occurred_at,effective_date,actor_user_id,related_deposit_id) VALUES(?,?,?,'deposit',?,?,?,?,?,?)")
        .bind(uuid(),s.family_id,row.child_user_id,row.amount,row.reason,at,today,s.id,id),
    )
  }
  if(kind==='job'&&approve){
    const taskId=uuid()
    statements.push(
      env.DB.prepare("INSERT INTO tasks(id,family_id,child_user_id,created_by_user_id,origin,title,category,reward_cents,status,created_at) VALUES(?,?,?,?,'parent',?,'other',?,'pending',?)")
        .bind(taskId,s.family_id,row.child_user_id,s.id,row.title,row.amount,at),
      env.DB.prepare("UPDATE job_requests SET status='approved',reviewed_at=?,reviewed_by_user_id=?,created_task_id=? WHERE family_id=? AND id=? AND status='pending'")
        .bind(at,s.id,taskId,s.family_id,id),
      ...guard().map(q=>env.DB.prepare(q.sql)),
    )
  }else{
    statements.push(env.DB.prepare(`UPDATE ${table} SET status=?,reviewed_at=?,reviewed_by_user_id=? WHERE family_id=? AND id=? AND status='pending'`)
      .bind(approve?'approved':'rejected',at,s.id,s.family_id,id),...guard().map(q=>env.DB.prepare(q.sql)))
  }
  statements.push(env.DB.prepare('INSERT INTO idempotency_keys VALUES(?,?,?,?,?,?)').bind(s.family_id,s.id,key,checked.requestHash,JSON.stringify(result),at))
  await env.DB.batch(statements)
  return json(result)
}
async function testParent(env:Env,address:string){
  return env.DEPLOYMENT==='production'&&env.PUBLIC_SIGNUP==='false'&&env.RESEND_FROM_EMAIL==='onboarding@resend.dev'
    &&!!env.TEST_PARENT_EMAIL_SHA256&&env.TEST_PARENT_EMAIL_SHA256===await hash(address)
}
function consentVersion(env:Env,trial=false){
  const policy=privacyPolicy(env)
  if(env.DEPLOYMENT==='production'&&policy.draft&&!trial)bad(503,'隐私政策尚未发布')
  return policy.version
}
async function registrationVersion(env:Env,address:string){
  const trial=await testParent(env,address)
  if(env.DEPLOYMENT==='production'&&!trial&&(env.PUBLIC_SIGNUP!=='true'||!env.RESEND_FROM_EMAIL||env.RESEND_FROM_EMAIL.endsWith('@resend.dev')))
    bad(503,'邮箱注册暂不可用，请使用家庭账号创建家庭')
  return consentVersion(env,trial)
}
async function requestSignup(request:Request,env:Env,direct=false){
  if(direct&&env.DEPLOYMENT==='production'&&env.PUBLIC_SIGNUP!=='true')bad(503,'家庭注册暂未开放')
  const input=await parse(request), address=direct?familyLogin(input.account):email(input.email)
  const version=direct?consentVersion(env):await registrationVersion(env,address)
  const apiKey=env.RESEND_API_KEY
  const displayName=clean(input.displayName,40), userPin=pin(input.pin), userPassword=password(input.password)
  if(input.privacyVersion!==version)bad(400,'请阅读并同意当前版本的隐私政策')
  const timezone=input.timezone===undefined?'Asia/Shanghai':clean(input.timezone,80)
  let firstCursor:string
  try{firstCursor=shiftDay(familyDate(timezone),-1)}catch{bad(400,'家庭时区无效')}
  if(env.SIGNUP_LIMIT&&!(await env.SIGNUP_LIMIT.limit({key:request.headers.get('CF-Connecting-IP')??'unknown'})).success)
    bad(429,'创建家庭过于频繁，请稍后再试')
  const existing=await env.DB.prepare('SELECT id,family_id,is_active FROM users WHERE role=\'parent\' AND email_normalized=? LIMIT 1')
    .bind(address).first<{id:string;family_id:string;is_active:number}>()
  if(direct&&existing)bad(409,'这个家庭账号已被使用，请换一个或直接登录')
  if(existing?.is_active)return corsJson(request,env,{ok:true,expiresInSeconds:600})
  const recent=!direct&&await env.DB.prepare("SELECT id FROM email_action_tokens WHERE email_normalized=? AND purpose='signup' AND created_at>? ORDER BY created_at DESC LIMIT 1")
    .bind(address,new Date(Date.now()-60_000).toISOString()).first()
  if(recent)bad(429,'验证码发送过于频繁，请稍后再试')
  const at=iso(), userId=existing?.id||uuid(), familyId=existing?.family_id||uuid(), salt=credentialSalt(), pinDigest=await pinHash(userPin,salt)
  const passwordSalt=credentialSalt(), passwordDigest=await passwordHash(userPassword,passwordSalt)
  const statements=existing?[
    env.DB.prepare('UPDATE users SET display_name=?,pin_salt=?,pin_hash=?,updated_at=?,privacy_policy_version=?,privacy_accepted_at=?,privacy_accepted_by=? WHERE id=? AND family_id=? AND is_active=0').bind(displayName,salt,pinDigest,at,version,at,userId,userId,familyId),
    ...guard().map(q=>env.DB.prepare(q.sql)),
    env.DB.prepare("UPDATE email_action_tokens SET consumed_at=? WHERE user_id=? AND purpose='signup' AND consumed_at IS NULL").bind(at,userId),
  ]:[
    env.DB.prepare('INSERT INTO families(id,timezone,last_interest_date,created_at,updated_at) VALUES(?,?,?,?,?)').bind(familyId,timezone,firstCursor,at,at),
    env.DB.prepare("INSERT INTO users(id,family_id,role,display_name,email_normalized,pin_salt,pin_hash,is_active,created_at,updated_at,privacy_policy_version,privacy_accepted_at,privacy_accepted_by) VALUES(?,?,'parent',?,?,?,?,?,?,?,?,?,?)").bind(userId,familyId,displayName,address,salt,pinDigest,direct?1:0,at,at,version,at,userId),
  ]
  statements.push(env.DB.prepare(`INSERT INTO parent_credentials(user_id,password_salt,password_hash,updated_at)
    VALUES(?,?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET password_salt=excluded.password_salt,password_hash=excluded.password_hash,updated_at=excluded.updated_at`)
    .bind(userId,passwordSalt,passwordDigest,at))
  if(direct){
    const recoveryCode=token(16)
    statements.push(env.DB.prepare('INSERT INTO family_recovery VALUES(?,?)').bind(userId,await hash(recoveryCode)))
    try{await env.DB.batch(statements)}catch(error){
      if(String(error).includes('UNIQUE constraint failed: users.email_normalized'))bad(409,'这个家庭账号已被使用，请换一个或直接登录')
      throw error
    }
    const auth=await createSession(env,{id:userId,family_id:familyId,role:'parent'})
    return corsJson(request,env,{ok:true,...auth,unlock:await trustDevice(env,userId),recoveryCode,policy:privacyPolicy(env),user:{id:userId,familyId,role:'parent',displayName}},201)
  }
  if(!apiKey||(env.DEPLOYMENT==='production'&&!env.RESEND_FROM_EMAIL?.trim()))bad(503,'邮箱服务尚未配置')
  const tokenId=uuid(), verificationCode=code()
  statements.push(env.DB.prepare("INSERT INTO email_action_tokens(id,user_id,email_normalized,purpose,token_hash,expires_at,created_at) VALUES(?,?,?,'signup',?,?,?)")
    .bind(tokenId,userId,address,await hash(tokenId+':'+verificationCode),new Date(Date.now()+10*60_000).toISOString(),at))
  await env.DB.batch(statements)
  try{await sendVerificationCode({RESEND_API_KEY:apiKey,RESEND_FROM_EMAIL:env.RESEND_FROM_EMAIL},address,verificationCode)}catch(error){
    console.error('verification_email_failed',error instanceof Error?error.name:'unknown')
    bad(502,'验证码邮件发送失败，请稍后重试')
  }
  return corsJson(request,env,{ok:true,expiresInSeconds:600})
}
async function verifySignup(request:Request,env:Env){
  const input=await parse(request), address=email(input.email), verificationCode=pin(input.code)
  const version=await registrationVersion(env,address)
  const row=await env.DB.prepare("SELECT t.id,t.token_hash,t.attempts,u.id user_id,u.family_id,u.role,u.display_name FROM email_action_tokens t JOIN users u ON u.id=t.user_id WHERE t.email_normalized=? AND t.purpose='signup' AND t.consumed_at IS NULL AND t.expires_at>? AND u.is_active=0 AND u.privacy_policy_version=? ORDER BY t.created_at DESC LIMIT 1")
    .bind(address,iso(),version).first<{id:string;token_hash:string;attempts:number;user_id:string;family_id:string;role:'parent';display_name:string}>()
  if(!row||row.attempts>=10)bad(400,'验证码无效或已过期')
  const matches=row.token_hash===await hash(row.id+':'+verificationCode)
  if(!matches){
    await env.DB.prepare('UPDATE email_action_tokens SET attempts=attempts+1 WHERE id=? AND consumed_at IS NULL AND attempts<10').bind(row.id).run()
    bad(400,'验证码无效或已过期')
  }
  const at=iso(), raw=token(), expires=new Date(Date.now()+30*24*60*60*1000).toISOString()
  try{
    await env.DB.batch([
      env.DB.prepare('UPDATE email_action_tokens SET consumed_at=? WHERE id=? AND consumed_at IS NULL AND attempts<10 AND expires_at>?').bind(at,row.id,at),
      ...guard().map(q=>env.DB.prepare(q.sql)),
      env.DB.prepare('UPDATE users SET is_active=1,updated_at=? WHERE id=? AND is_active=0 AND privacy_policy_version=?').bind(at,row.user_id,version),
      ...guard().map(q=>env.DB.prepare(q.sql)),
      env.DB.prepare('INSERT INTO auth_sessions(id,family_id,user_id,token_hash,expires_at,created_at,last_seen_at) VALUES(?,?,?,?,?,?,?)').bind(uuid(),row.family_id,row.user_id,await hash(raw),expires,at,at),
    ])
  }catch(error){
    if(isWriteConflict(error))bad(400,'验证码无效或已过期')
    throw error
  }
  return corsJson(request,env,{ok:true,token:raw,unlock:await trustDevice(env,row.user_id),expiresAt:expires,policy:privacyPolicy(env),user:{id:row.user_id,familyId:row.family_id,role:row.role,displayName:row.display_name}},201)
}
async function limitPinAttempts(env:Env,id:string){
  const now=Date.now()
  const attempt=await env.DB.prepare(`INSERT INTO child_pin_attempts(child_user_id,window_end,attempts) VALUES(?,?,1)
    ON CONFLICT(child_user_id) DO UPDATE SET
      attempts=CASE WHEN window_end<=? THEN 1 ELSE attempts+1 END,
      window_end=CASE WHEN window_end<=? THEN excluded.window_end ELSE window_end END
    WHERE window_end<=? OR attempts<5 RETURNING window_end`)
    .bind(id,now+15*60_000,now,now,now).first<{window_end:number}>()
  if(!attempt)bad(429,'尝试次数过多，请稍后再试')
  return ()=>env.DB.prepare('UPDATE child_pin_attempts SET attempts=attempts-1 WHERE child_user_id=? AND window_end=? AND attempts>0')
    .bind(id,attempt.window_end).run()
}
async function login(request:Request,env:Env){
  const input=await parse(request), address=input.account===undefined?email(input.email):familyLogin(input.account)
  const row=await env.DB.prepare(`SELECT u.id,u.family_id,u.role,u.display_name,u.pin_salt,u.pin_hash,c.password_salt,c.password_hash
    FROM users u LEFT JOIN parent_credentials c ON c.user_id=u.id WHERE u.role='parent' AND u.email_normalized=? AND u.is_active=1 LIMIT 1`)
    .bind(address).first<{id:string;family_id:string;role:'parent';display_name:string;pin_salt:string;pin_hash:string;password_salt:string|null;password_hash:string|null}>()
  if(!row)bad(401,'账号或凭据不正确')
  const release=await limitPinAttempts(env,row.id)
  let unlock:string|undefined
  if(row.password_salt&&row.password_hash&&input.password!==undefined){
    if(row.password_hash!==await passwordHash(password(input.password),row.password_salt))bad(401,'账号或密码不正确')
    unlock=await trustDevice(env,row.id)
  }else{
    if(row.password_hash){
      const grant=typeof input.unlock==='string'&&input.unlock.length<=128?await env.DB.prepare('SELECT 1 FROM trusted_devices WHERE user_id=? AND token_hash=? AND expires_at>?')
        .bind(row.id,await hash(input.unlock),iso()).first():null
      if(!grant){await release();bad(403,'请先用账号和账户密码登录此设备')}
    }
    if(row.pin_hash!==await pinHash(pin(input.pin),row.pin_salt))bad(401,'账号或 PIN 不正确')
  }
  await release()
  const auth=await createSession(env,row)
  return corsJson(request,env,{ok:true,...auth,unlock,policy:privacyPolicy(env),user:{id:row.id,familyId:row.family_id,role:row.role,displayName:row.display_name}})
}
function avatarKey(value:unknown){
  if(value===undefined)return null
  if(typeof value!=='string'||!['mom','boy','girl','bear','robot','star','house','pig'].includes(value))bad(400,'请选择有效头像')
  return value
}
async function createChild(request:Request,env:Env,s:Session){
  parent(s)
  const input=await parse(request), displayName=clean(input.displayName,40), childPin=pin(input.pin), avatar=avatarKey(input.avatar)
  const key=idempotency(request)
  const findCreated=()=>env.DB.prepare('SELECT response_json FROM idempotency_keys WHERE family_id=? AND actor_user_id=? AND idempotency_key=?')
    .bind(s.family_id,s.id,key).first<{response_json:string}>()
  const id=uuid(), at=iso(), result={ok:true,id,displayName}
  // Use the newly created account's salted hash to compare retries without storing a second PIN verifier.
  const replayChild=async()=>{
    const previous=await findCreated()
    if(!previous)return null
    const original=JSON.parse(previous.response_json) as typeof result
    const accountRow=original.id&&await env.DB.prepare("SELECT pin_salt,pin_hash FROM users WHERE family_id=? AND id=? AND role='child'")
      .bind(s.family_id,original.id).first<{pin_salt:string;pin_hash:string}>()
    if(!accountRow||original.displayName!==displayName||accountRow.pin_hash!==await pinHash(childPin,accountRow.pin_salt))
      bad(409,'幂等键已用于另一项操作')
    return corsJson(request,env,original,201)
  }
  const previous=await replayChild()
  if(previous)return previous
  const owner=env.TEST_PARENT_EMAIL_SHA256&&env.PUBLIC_SIGNUP==='false'
    ?await env.DB.prepare("SELECT email_normalized FROM users WHERE id=? AND family_id=? AND role='parent'")
      .bind(s.id,s.family_id).first<{email_normalized:string}>():null
  const version=consentVersion(env,owner?await testParent(env,owner.email_normalized):false)
  if(input.guardianPrivacyVersion!==version)bad(400,'请先确认监护人身份并同意儿童个人信息保护规则')
  const salt=credentialSalt(), passwordHash=await pinHash(childPin,salt)
  const today=await settleDue(env,s.family_id)
  try{
    await env.DB.batch([
      ...guardAccountingDate(env,s.family_id,today),
      env.DB.prepare("INSERT INTO users(id,family_id,role,display_name,avatar_key,pin_salt,pin_hash,created_at,updated_at,privacy_policy_version,privacy_accepted_at,privacy_accepted_by) VALUES(?,?,'child',?,?,?,?,?,?,?,?,?)")
        .bind(id,s.family_id,displayName,avatar,salt,passwordHash,at,at,version,at,s.id),
      env.DB.prepare('INSERT INTO child_accounts(family_id,child_user_id,annual_rate_ppm,created_at,updated_at) SELECT id,?,default_annual_rate_ppm,?,? FROM families WHERE id=?')
        .bind(id,at,at,s.family_id),
      env.DB.prepare('INSERT INTO idempotency_keys VALUES(?,?,?,?,?,?)')
        .bind(s.family_id,s.id,key,await hash(JSON.stringify({action:'create_child',id})),JSON.stringify(result),at),
    ])
  }catch(error){
    const retried=await replayChild()
    if(retried)return retried
    throw error
  }
  return corsJson(request,env,result,201)
}
async function childLogin(request:Request,env:Env){
  const input=await parse(request), childId=clean(input.childId,128), childPin=pin(input.pin)
  const child=await env.DB.prepare("SELECT u.id,u.family_id,u.role,u.display_name,u.pin_salt,u.pin_hash FROM users u JOIN child_accounts a ON a.family_id=u.family_id AND a.child_user_id=u.id WHERE u.id=? AND u.role='child' AND u.is_active=1")
    .bind(childId).first<{id:string;family_id:string;role:'child';display_name:string;pin_salt:string;pin_hash:string}>()
  if(!child)bad(401,'孩子身份或 PIN 不正确')
  const release=await limitPinAttempts(env,child.id)
  if(child.pin_hash!==await pinHash(childPin,child.pin_salt))bad(401,'孩子身份或 PIN 不正确')
  await release()
  const auth=await createSession(env,child)
  return corsJson(request,env,{ok:true,...auth,user:{id:child.id,familyId:child.family_id,role:child.role,displayName:child.display_name}})
}
async function logout(request:Request,env:Env,s:Session){
  await env.DB.prepare('UPDATE auth_sessions SET revoked_at=? WHERE id=? AND revoked_at IS NULL').bind(iso(),s.session_id).run()
  return corsJson(request,env,{ok:true})
}
const cors=(request:Request,env:Env)=>{
  const headers=new Headers({'Vary':'Origin','Cache-Control':'no-store'})
  const origin=request.headers.get('Origin')
  if(origin===env.APP_ORIGIN)headers.set('Access-Control-Allow-Origin',origin)
  headers.set('Access-Control-Allow-Methods','GET,POST,PUT,OPTIONS')
  headers.set('Access-Control-Allow-Headers','Authorization,Content-Type,Idempotency-Key')
  return headers
}
function corsJson(request:Request,env:Env,value:unknown,status=200){
  return Response.json(value,{status,headers:cors(request,env)})
}
async function parentDashboard(request:Request,env:Env,s:Session){
  parent(s)
  await settleDue(env,s.family_id)
  const [family,children,inbox]=await env.DB.batch([
    env.DB.prepare(`SELECT f.id,f.timezone,f.default_annual_rate_ppm AS defaultAnnualRatePpm,
      f.last_interest_date AS lastInterestDate,u.id AS parentId,u.display_name AS parentDisplayName,u.avatar_key AS parentAvatarKey
      FROM families f JOIN users u ON u.family_id=f.id WHERE f.id=? AND u.id=?`)
      .bind(s.family_id,s.id),
    env.DB.prepare(`SELECT u.id,u.display_name AS displayName,u.avatar_key AS avatarKey,
      a.principal_cents AS principalCents,a.earnings_cents AS earningsCents,
      a.interest_carry_microcents/1000000.0 AS remainder,
      a.held_cents AS heldCents,a.spent_cents AS spentCents,a.annual_rate_ppm AS annualRatePpm,
      a.principal_cents+a.earnings_cents AS balanceCents,
      a.principal_cents+a.earnings_cents-a.held_cents AS availableCents
      FROM users u LEFT JOIN child_accounts a ON a.family_id=u.family_id AND a.child_user_id=u.id
      WHERE u.family_id=? AND u.role='child' AND u.is_active=1 ORDER BY u.created_at,u.id`)
      .bind(s.family_id),
    env.DB.prepare(`WITH pending AS (
      SELECT id,family_id,child_user_id,'task' AS kind,title AS description,
        reward_cents AS amount_cents,COALESCE(submitted_at,created_at) AS queued_at
      FROM tasks WHERE family_id=? AND status='submitted'
      UNION ALL
      SELECT id,family_id,child_user_id,'withdrawal',reason,amount_cents,created_at
      FROM withdrawal_requests WHERE family_id=? AND status='pending'
      UNION ALL
      SELECT id,family_id,child_user_id,'deposit',reason,amount_cents,created_at
      FROM deposit_requests WHERE family_id=? AND status='pending'
      UNION ALL
      SELECT id,family_id,child_user_id,'job',title,expected_reward_cents,created_at
      FROM job_requests WHERE family_id=? AND status='pending'
    )
    SELECT p.id,p.child_user_id AS childId,p.kind,p.description,p.amount_cents AS amountCents,p.queued_at AS queuedAt
    FROM pending p JOIN users u ON u.family_id=p.family_id AND u.id=p.child_user_id
    WHERE u.role='child' AND u.is_active=1 ORDER BY p.queued_at,p.kind,p.id`)
      .bind(s.family_id,s.family_id,s.family_id,s.family_id),
  ])
  return corsJson(request,env,{family:family.results[0],children:children.results,inbox:inbox.results})
}
async function childAccount(request:Request,env:Env,s:Session){
  if(s.role!=='child')bad(403,'请选择孩子账户')
  await settleDue(env,s.family_id)
  const row=await env.DB.prepare(`SELECT u.id,u.display_name AS displayName,u.avatar_key AS avatarKey,
    a.principal_cents AS principalCents,a.earnings_cents AS earningsCents,
    a.interest_carry_microcents/1000000.0 AS remainder,
    a.held_cents AS heldCents,a.spent_cents AS spentCents,a.annual_rate_ppm AS annualRatePpm,
    a.principal_cents+a.earnings_cents AS balanceCents,
    a.principal_cents+a.earnings_cents-a.held_cents AS availableCents
    FROM users u JOIN child_accounts a ON a.family_id=u.family_id AND a.child_user_id=u.id
    WHERE u.family_id=? AND u.id=? AND u.role='child' AND u.is_active=1`)
    .bind(s.family_id,s.id).first()
  if(!row)bad(404,'找不到孩子账户')
  return corsJson(request,env,{account:row})
}
async function childTasks(request:Request,env:Env,s:Session){
  if(s.role!=='child')bad(403,'请选择孩子账户')
  const tasks=await env.DB.prepare(`SELECT id,title,reward_cents AS rewardCents,status,reject_reason AS rejectReason
    FROM tasks WHERE family_id=? AND child_user_id=? AND status IN ('pending','submitted','completed')
    ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'submitted' THEN 1 ELSE 2 END, created_at DESC,id`)
    .bind(s.family_id,s.id).all()
  return corsJson(request,env,{tasks:tasks.results})
}
async function forecast(request:Request,env:Env,s:Session){
  if(s.role!=='child')bad(403,'只有孩子可以查看自己的试算')
  const input=await parse(request), rawDays=input.days
  if(typeof rawDays!=='number'||!Number.isInteger(rawDays)||rawDays<1||rawDays>3650)bad(400,'试算天数须为 1 至 3650 天')
  const extra=input.extra===undefined||input.extra===0?0:amount(input.extra)
  const today=await settleDue(env,s.family_id)
  const current=await env.DB.prepare('SELECT a.principal_cents,a.earnings_cents,a.annual_rate_ppm,a.next_annual_rate_ppm,a.interest_carry_microcents,f.last_interest_date FROM child_accounts a JOIN families f ON f.id=a.family_id WHERE a.family_id=? AND a.child_user_id=?')
    .bind(s.family_id,s.id).first<{principal_cents:number;earnings_cents:number;annual_rate_ppm:number;next_annual_rate_ppm:number|null;interest_carry_microcents:number;last_interest_date:string}>()
  if(!current)bad(404,'找不到孩子账户')
  if(current.last_interest_date>=today)bad(409,'账务日期已更新，请重新试算')
  const earnings=current.earnings_cents
  let principal=current.principal_cents+extra, carry=current.interest_carry_microcents, rate=current.annual_rate_ppm
  if(!Number.isSafeInteger(principal)||principal+earnings>10_000_000_000)bad(400,'试算金额超出账户上限')
  for(let index=0;index<rawDays;index++){
    const result=accrue(principal,rate,carry)
    principal+=result.paid
    carry=result.carry
    if(index===0&&current.next_annual_rate_ppm!==null)rate=current.next_annual_rate_ppm
  }
  return corsJson(request,env,{days:rawDays,targetDate:shiftDay(today,rawDays),annualRatePpm:current.annual_rate_ppm,nextAnnualRatePpm:current.next_annual_rate_ppm,extraPrincipalCents:extra,principalCents:principal,earningsCents:earnings,balanceCents:principal+earnings,assumptions:'假设额外金额今天存入本金，待支取金额尚未实付，之后无其他收支，并按已安排的利率计算。'})
}
async function scheduled(controller:ScheduledController,env:Env){
  const instant=new Date(controller.scheduledTime)
  const budget={remaining:16}
  const families=await env.DB.prepare('SELECT id,timezone,last_interest_date FROM families ORDER BY last_interest_date,id')
    .all<{id:string;timezone:string;last_interest_date:string}>()
  for(const family of families.results){
    if(budget.remaining===0)break
    try{
      const targetDate=shiftDay(familyDate(family.timezone,instant),-1)
      if(family.last_interest_date<targetDate)await settleFamily(env,family.id,targetDate,budget)
    }
    catch(error){console.error('daily_settlement_failed',family.id,error instanceof Error?error.name:'unknown')}
  }
}
async function book(request:Request,env:Env,s:Session){
  const today=await settleDue(env,s.family_id)
  const owner=s.role==='child'?s.id:null
  const scope=(sql:string)=>env.DB.prepare(sql).bind(s.family_id,owner,owner)
  const [ledger,goals,tasks,withdrawals,deposits,jobs,templates,progress]=await env.DB.batch([
    scope(`SELECT l.id,l.child_user_id AS childId,l.event_type AS kind,l.title,l.effective_date AS date,
      l.principal_delta_cents AS principal,l.earnings_delta_cents AS earnings,l.spent_delta_cents AS spent,
      g.image_ref AS image,g.image_kind AS imageKind,t.category
      FROM ledger_events l
      LEFT JOIN tasks t ON t.id=l.related_task_id AND t.family_id=l.family_id AND t.child_user_id=l.child_user_id
      LEFT JOIN withdrawal_requests w ON w.id=l.related_withdrawal_id AND w.family_id=l.family_id AND w.child_user_id=l.child_user_id
      LEFT JOIN goals g ON g.id=w.goal_id AND g.family_id=w.family_id AND g.child_user_id=w.child_user_id
      WHERE l.family_id=? AND (? IS NULL OR l.child_user_id=?) ORDER BY l.effective_date DESC,l.occurred_at DESC,l.id DESC`),
    scope(`SELECT g.id,g.child_user_id AS childId,g.title,g.target_cents AS targetCents,g.image_ref AS image,g.image_kind AS imageKind,g.status,
      (SELECT w.id FROM withdrawal_requests w WHERE w.goal_id=g.id AND w.status='pending') AS pending
      FROM goals g WHERE g.family_id=? AND (? IS NULL OR g.child_user_id=?) AND g.status!='archived' ORDER BY g.created_at DESC,g.id DESC`),
    scope(`SELECT id,child_user_id AS childId,title,category,origin,reward_cents AS rewardCents,status,reject_reason AS rejectReason
      FROM tasks WHERE family_id=? AND (? IS NULL OR child_user_id=?) ORDER BY created_at DESC,id`),
    scope(`SELECT w.id,w.child_user_id AS childId,'withdrawal' AS kind,w.reason AS title,w.amount_cents AS amountCents,
      w.status,w.created_at AS createdAt,g.image_ref AS image,g.image_kind AS imageKind
      FROM withdrawal_requests w LEFT JOIN goals g ON g.id=w.goal_id AND g.family_id=w.family_id AND g.child_user_id=w.child_user_id
      WHERE w.family_id=? AND (? IS NULL OR w.child_user_id=?)`),
    scope(`SELECT id,child_user_id AS childId,'deposit' AS kind,reason AS title,amount_cents AS amountCents,status,created_at AS createdAt
      FROM deposit_requests WHERE family_id=? AND (? IS NULL OR child_user_id=?)`),
    scope(`SELECT id,child_user_id AS childId,'job' AS kind,title,expected_reward_cents AS amountCents,status,created_at AS createdAt
      FROM job_requests WHERE family_id=? AND (? IS NULL OR child_user_id=?)`),
    env.DB.prepare(`SELECT id,title,category,reward_cents AS rewardCents FROM task_templates
      WHERE family_id=? AND ?='parent' ORDER BY created_at,id`).bind(s.family_id,s.role),
    env.DB.prepare(`SELECT course_item_id AS item,status FROM learning_progress
      WHERE family_id=? AND child_user_id=? AND ?='child'`).bind(s.family_id,s.id,s.role),
  ])
  return corsJson(request,env,{today,photoUploadEnabled:!!env.IMAGES,ledger:ledger.results,goals:goals.results,tasks:tasks.results,
    requests:([...withdrawals.results,...deposits.results,...jobs.results] as {createdAt:string}[]).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),
    templates:templates.results,progress:progress.results})
}

async function saveBookItem(request:Request,env:Env,s:Session,resource:string,id:string|undefined,action:string|undefined){
  const input=await parse(request), key=idempotency(request)
  const payload={resource,id,action,input}
  const checked=await replay(env,s,key,payload)
  if(checked.response)return checked.response
  const at=iso(), itemId=id??uuid()
  const batch:D1PreparedStatement[]=[]
  if(resource==='goals'){
    if(s.role!=='child')bad(403,'只有孩子可以管理自己的心愿')
    if(!id||action==='edit'){
      const title=clean(input.title,100), cents=amount(input.amount), image=clean(input.image,80)
      const imageKind=input.imageKind==='uploaded'?'uploaded':'builtin'
      if(imageKind==='uploaded'){
        if(!await env.DB.prepare('SELECT 1 FROM uploaded_assets WHERE id=? AND family_id=? AND owner_user_id=?').bind(image,s.family_id,s.id).first())
          bad(400,'找不到这张心愿图片')
      }else if(!/^[a-z]+$/.test(image))bad(400,'请选择内置心愿图标')
      batch.push(id?env.DB.prepare(`UPDATE goals SET title=?,target_cents=?,image_kind=?,image_ref=?,updated_at=? WHERE id=? AND family_id=? AND child_user_id=? AND status='active'
        AND NOT EXISTS(SELECT 1 FROM withdrawal_requests WHERE goal_id=goals.id AND status='pending')`).bind(title,cents,imageKind,image,at,id,s.family_id,s.id)
        :env.DB.prepare("INSERT INTO goals(id,family_id,child_user_id,title,target_cents,image_kind,image_ref,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)")
          .bind(itemId,s.family_id,s.id,title,cents,imageKind,image,at,at))
    }else if(action==='archive'){
      batch.push(env.DB.prepare(`UPDATE goals SET status='archived',updated_at=? WHERE id=? AND family_id=? AND child_user_id=? AND status='active'
        AND NOT EXISTS(SELECT 1 FROM withdrawal_requests WHERE goal_id=goals.id AND status='pending')`).bind(at,id,s.family_id,s.id))
    }else bad(404,'找不到此操作')
  }else if(resource==='learning'){
    if(s.role!=='child')bad(403,'只有孩子可以记录自己的学习')
    const item=clean(input.item,80)
    if(!/^(lesson-[0-9]+|[a-z]+)$/.test(item))bad(400,'学习项目无效')
    batch.push(env.DB.prepare(`INSERT INTO learning_progress(family_id,child_user_id,course_item_id,status,attempts,completed_at,updated_at)
      VALUES(?,?,?,'completed',1,?,?) ON CONFLICT(family_id,child_user_id,course_item_id)
      DO UPDATE SET status='completed',updated_at=excluded.updated_at,
      completed_at=COALESCE(learning_progress.completed_at,excluded.completed_at)`).bind(s.family_id,s.id,item,at,at))
  }else if(resource==='templates'){
    parent(s)
    if(action==='remove'&&id)batch.push(env.DB.prepare('DELETE FROM task_templates WHERE id=? AND family_id=?').bind(id,s.family_id))
    else{
      const title=clean(input.title,160), kind=category(input.category), reward=amount(input.reward)
      batch.push(id?env.DB.prepare('UPDATE task_templates SET title=?,category=?,reward_cents=?,updated_at=? WHERE family_id=? AND id=?')
        .bind(title,kind,reward,at,s.family_id,id):env.DB.prepare('INSERT INTO task_templates VALUES(?,?,?,?,?,?,?)')
        .bind(itemId,s.family_id,title,kind,reward,at,at))
    }
  }else if(resource==='tasks'&&id&&action==='revoke'){
    parent(s)
    batch.push(env.DB.prepare("UPDATE tasks SET status='withdrawn',reviewed_at=?,reviewed_by_user_id=? WHERE family_id=? AND id=? AND status IN ('pending','submitted')")
      .bind(at,s.id,s.family_id,id))
  }else if(resource==='settings'){
    if(action==='rate'){
      parent(s)
      const rate=input.ppm
      if(typeof rate!=='number'||!Number.isInteger(rate)||rate<0||rate>1_000_000)bad(400,'年利率须在 0% 至 100% 之间')
      const date=await settleDue(env,s.family_id)
      batch.push(...guardAccountingDate(env,s.family_id,date))
      if(!id&&input.all===1)batch.push(env.DB.prepare(`UPDATE child_accounts SET next_annual_rate_ppm=?,account_version=account_version+1,updated_at=?
        WHERE family_id=? AND child_user_id IN (SELECT id FROM users WHERE family_id=? AND is_active=1)`).bind(rate,at,s.family_id,s.family_id))
      batch.push(id?env.DB.prepare('UPDATE child_accounts SET next_annual_rate_ppm=?,account_version=account_version+1,updated_at=? WHERE family_id=? AND child_user_id=?')
        .bind(rate,at,s.family_id,id):env.DB.prepare('UPDATE families SET default_annual_rate_ppm=?,updated_at=? WHERE id=?').bind(rate,at,s.family_id))
    }else if(action==='name'){
      if(id&&s.role==='child')bad(403,'只能编辑自己的资料')
      batch.push(env.DB.prepare('UPDATE users SET display_name=?,avatar_key=COALESCE(?,avatar_key),updated_at=? WHERE family_id=? AND id=?')
        .bind(clean(input.title,40),avatarKey(input.avatar),at,s.family_id,id??s.id))
    }else bad(404,'找不到此操作')
  }else if(resource==='deposits'||resource==='jobs'){
    if(s.role!=='child')bad(403,'只有孩子可以提交或撤回申请')
    const table=resource==='deposits'?'deposit_requests':'job_requests'
    if(action==='cancel'&&id)batch.push(env.DB.prepare(`UPDATE ${table} SET status='cancelled',reviewed_at=?,reviewed_by_user_id=? WHERE id=? AND family_id=? AND child_user_id=? AND status='pending'`)
      .bind(at,s.id,id,s.family_id,s.id))
    else if(!id)batch.push(resource==='deposits'
      ?env.DB.prepare("INSERT INTO deposit_requests(id,family_id,child_user_id,amount_cents,reason,status,created_at) VALUES(?,?,?,?,?,'pending',?)")
        .bind(itemId,s.family_id,s.id,amount(input.amount),clean(input.reason),at)
      :env.DB.prepare("INSERT INTO job_requests(id,family_id,child_user_id,title,expected_reward_cents,status,created_at) VALUES(?,?,?,?,?,'pending',?)")
        .bind(itemId,s.family_id,s.id,clean(input.title,160),amount(input.amount),at))
    else bad(404,'找不到此操作')
  }else bad(404,'找不到此操作')
  const result={ok:true,id:itemId}
  try{
    await env.DB.batch([...batch,...guard().map(q=>env.DB.prepare(q.sql)),
      env.DB.prepare('INSERT INTO idempotency_keys VALUES(?,?,?,?,?,?)').bind(s.family_id,s.id,key,checked.requestHash,JSON.stringify(result),at)])
  }catch(error){
    const retried=await replay(env,s,key,payload)
    if(retried.response)return retried.response
    if(String(error).includes('CHECK constraint failed'))bad(409,'记录已更新或此操作不可用，请刷新后重试')
    throw error
  }
  return corsJson(request,env,result)
}

async function directSpend(request:Request,env:Env,s:Session,childId:string){
  parent(s)
  const input=await parse(request), cents=amount(input.amount), title=clean(input.title), key=idempotency(request)
  const payload={childId,cents,title,action:'spend'}
  const checked=await replay(env,s,key,payload)
  if(checked.response)return checked.response
  const today=await settleDue(env,s.family_id)
  const a=await account(env,s.family_id,childId)
  if(a.principal_cents+a.earnings_cents-a.held_cents<cents)bad(409,'可用余额不足')
  const earnings=Math.min(cents,a.earnings_cents), principal=cents-earnings, at=iso()
  const result={ok:true,amountCents:cents}
  await env.DB.batch([
    ...guardAccountingDate(env,s.family_id,today),
    env.DB.prepare('UPDATE child_accounts SET principal_cents=principal_cents-?,earnings_cents=earnings_cents-?,spent_cents=spent_cents+?,account_version=account_version+1,updated_at=? WHERE family_id=? AND child_user_id=? AND account_version=?')
      .bind(principal,earnings,cents,at,s.family_id,childId,a.account_version),
    ...guard().map(q=>env.DB.prepare(q.sql)),
    env.DB.prepare("INSERT INTO ledger_events(id,family_id,child_user_id,event_type,principal_delta_cents,earnings_delta_cents,spent_delta_cents,title,occurred_at,effective_date,actor_user_id) VALUES(?,?,?,'withdrawal',?,?,?,?,?,?,?)")
      .bind(uuid(),s.family_id,childId,-principal,-earnings,cents,title,at,today,s.id),
    env.DB.prepare('INSERT INTO idempotency_keys VALUES(?,?,?,?,?,?)').bind(s.family_id,s.id,key,checked.requestHash,JSON.stringify(result),at),
  ])
  return corsJson(request,env,result)
}
async function dispatchTasks(request:Request,env:Env,s:Session){
  parent(s)
  const input=await parse(request), title=clean(input.title,160), reward=amount(input.reward), kind=category(input.category)
  let selected:unknown
  try{selected=typeof input.children==='string'?JSON.parse(input.children):input.children}catch{bad(400,'孩子名单无效')}
  if(!Array.isArray(selected)||!selected.length||selected.length>20)bad(400,'请选择 1 至 20 个孩子')
  const children=[...new Set(selected.map(id=>clean(id,128)))].sort()
  const key=idempotency(request), payload={children,title,reward,kind}
  const checked=await replay(env,s,key,payload)
  if(checked.response)return checked.response
  const at=iso()
  const ids=children.map(()=>uuid())
  const statements=children.flatMap((child,index)=>[
    env.DB.prepare(`INSERT INTO tasks(id,family_id,child_user_id,created_by_user_id,origin,title,category,reward_cents,status,created_at)
      SELECT ?,a.family_id,a.child_user_id,?,'parent',?,?,?,'pending',?
      FROM child_accounts a JOIN users u ON u.family_id=a.family_id AND u.id=a.child_user_id
      WHERE a.family_id=? AND a.child_user_id=? AND u.is_active=1`)
      .bind(ids[index],s.id,title,kind,reward,at,s.family_id,child),
    ...guard().map(q=>env.DB.prepare(q.sql)),
  ])
  const result={ok:true,ids}
  try{
    await env.DB.batch([...statements,env.DB.prepare('INSERT INTO idempotency_keys VALUES(?,?,?,?,?,?)').bind(s.family_id,s.id,key,checked.requestHash,JSON.stringify(result),at)])
  }catch(error){
    const retried=await replay(env,s,key,payload)
    if(retried.response)return retried.response
    if(String(error).includes('CHECK constraint failed'))bad(409,'有孩子账户不可用，未派发任何任务')
    throw error
  }
  return corsJson(request,env,result,201)
}

async function reverseEntry(request:Request,env:Env,s:Session,id:string){
  parent(s)
  const key=idempotency(request), payload={id,action:'reverse'}
  const checked=await replay(env,s,key,payload)
  if(checked.response)return checked.response
  const today=await settleDue(env,s.family_id)
  const event=await env.DB.prepare(`SELECT child_user_id,title,event_type,principal_delta_cents AS p,earnings_delta_cents AS e,spent_delta_cents AS spent
    FROM ledger_events WHERE family_id=? AND id=?`).bind(s.family_id,id)
    .first<{child_user_id:string;title:string;event_type:string;p:number;e:number;spent:number}>()
  if(!event)bad(404,'找不到这条流水')
  if(!['deposit','task_reward','withdrawal','transfer_to_principal','opening_balance'].includes(event.event_type))bad(409,'此流水不能冲正')
  if(await env.DB.prepare('SELECT 1 FROM ledger_events WHERE reverses_event_id=?').bind(id).first())bad(409,'此流水已冲正')
  const a=await account(env,s.family_id,event.child_user_id)
  const p=a.principal_cents-event.p,e=a.earnings_cents-event.e,spent=a.spent_cents-event.spent
  if(p<0||e<0||spent<0||p+e<a.held_cents||p+e>10_000_000_000)bad(409,'冲正会影响现有余额或占用预扣，无法处理')
  const at=iso(), result={ok:true,id:uuid()}
  await env.DB.batch([
    ...guardAccountingDate(env,s.family_id,today),
    env.DB.prepare('UPDATE child_accounts SET principal_cents=?,earnings_cents=?,spent_cents=?,account_version=account_version+1,updated_at=? WHERE family_id=? AND child_user_id=? AND account_version=?').bind(p,e,spent,at,s.family_id,event.child_user_id,a.account_version),
    ...guard().map(q=>env.DB.prepare(q.sql)),
    env.DB.prepare("INSERT INTO ledger_events(id,family_id,child_user_id,event_type,principal_delta_cents,earnings_delta_cents,spent_delta_cents,title,occurred_at,effective_date,actor_user_id,reverses_event_id) VALUES(?,?,?,'reversal',?,?,?,?,?,?,?,?)")
      .bind(result.id,s.family_id,event.child_user_id,-event.p,-event.e,-event.spent,'撤销记账 · '+event.title,at,today,s.id,id),
    env.DB.prepare('INSERT INTO idempotency_keys VALUES(?,?,?,?,?,?)').bind(s.family_id,s.id,key,checked.requestHash,JSON.stringify(result),at),
  ])
  return corsJson(request,env,result)
}

async function requestRecovery(request:Request,env:Env){
  if(!env.RESEND_API_KEY||(env.DEPLOYMENT==='production'&&!env.RESEND_FROM_EMAIL?.trim()))bad(503,'邮箱服务尚未配置')
  const input=await parse(request),address=email(input.email)
  const user=await env.DB.prepare("SELECT id FROM users WHERE role='parent' AND email_normalized=? AND is_active=1")
    .bind(address).first<{id:string}>()
  const response=()=>corsJson(request,env,{ok:true,expiresInSeconds:600})
  if(!user)return response()
  const recent=await env.DB.prepare("SELECT 1 FROM email_action_tokens WHERE email_normalized=? AND purpose='pin_reset' AND created_at>?")
    .bind(address,new Date(Date.now()-60_000).toISOString()).first()
  if(recent)return response()
  const id=uuid(), verificationCode=code(), at=iso()
  await env.DB.batch([
    env.DB.prepare("UPDATE email_action_tokens SET consumed_at=? WHERE user_id=? AND purpose='pin_reset' AND consumed_at IS NULL").bind(at,user.id),
    env.DB.prepare("INSERT INTO email_action_tokens(id,user_id,email_normalized,purpose,token_hash,expires_at,created_at) VALUES(?,?,?,'pin_reset',?,?,?)")
      .bind(id,user.id,address,await hash(id+':'+verificationCode),new Date(Date.now()+600_000).toISOString(),at),
  ])
  try{await sendVerificationCode({RESEND_API_KEY:env.RESEND_API_KEY,RESEND_FROM_EMAIL:env.RESEND_FROM_EMAIL},address,verificationCode)}
  catch{bad(502,'验证码邮件发送失败，请稍后重试')}
  return response()
}

async function verifyRecovery(request:Request,env:Env){
  const input=await parse(request),nextPin=pin(input.pin),nextPassword=password(input.password)
  const direct=input.account!==undefined
  const address=direct?familyLogin(input.account):email(input.email)
  const verificationCode=direct?clean(input.code,64):pin(input.code)
  const invalid=direct?'家庭账号或恢复码不正确':'验证码无效或已过期'
  const query=direct?env.DB.prepare(`SELECT u.id,t.code_hash AS token_hash,u.id AS user_id,u.family_id,u.display_name,u.role
    FROM family_recovery t JOIN users u ON u.id=t.user_id WHERE u.email_normalized=? AND u.is_active=1 AND u.role='parent'`).bind(address)
    :env.DB.prepare(`SELECT t.id,t.token_hash,u.id AS user_id,u.family_id,u.display_name,u.role FROM email_action_tokens t
    JOIN users u ON u.id=t.user_id WHERE t.email_normalized=? AND t.purpose='pin_reset' AND t.consumed_at IS NULL
    AND t.expires_at>? AND t.attempts<10 AND u.is_active=1 AND u.role='parent' ORDER BY t.created_at DESC LIMIT 1`).bind(address,iso())
  const row=await query.first<{id:string;token_hash:string;user_id:string;family_id:string;display_name:string;role:'parent'}>()
  if(!row)bad(400,invalid)
  if(row.token_hash!==await hash(direct?verificationCode:row.id+':'+verificationCode)){
    if(!direct)await env.DB.prepare('UPDATE email_action_tokens SET attempts=attempts+1 WHERE id=? AND consumed_at IS NULL AND attempts<10').bind(row.id).run()
    bad(400,invalid)
  }
  const recoveryCode=direct?token(16):undefined
  const salt=credentialSalt(), digest=await pinHash(nextPin,salt), at=iso(), raw=token()
  const passwordSalt=credentialSalt(), passwordDigest=await passwordHash(nextPassword,passwordSalt)
  const expires=new Date(Date.now()+30*24*60*60_000).toISOString()
  try{
    await env.DB.batch([
      recoveryCode?env.DB.prepare('UPDATE family_recovery SET code_hash=? WHERE user_id=? AND code_hash=?').bind(await hash(recoveryCode),row.user_id,row.token_hash)
        :env.DB.prepare('UPDATE email_action_tokens SET consumed_at=? WHERE id=? AND consumed_at IS NULL AND attempts<10 AND expires_at>?').bind(at,row.id,at),
      ...guard().map(q=>env.DB.prepare(q.sql)),
      env.DB.prepare('UPDATE users SET pin_salt=?,pin_hash=?,updated_at=? WHERE id=? AND family_id=?').bind(salt,digest,at,row.user_id,row.family_id),
      env.DB.prepare('UPDATE auth_sessions SET revoked_at=? WHERE user_id=? AND family_id=? AND revoked_at IS NULL').bind(at,row.user_id,row.family_id),
      env.DB.prepare('DELETE FROM trusted_devices WHERE user_id=?').bind(row.user_id),
      env.DB.prepare(`INSERT INTO parent_credentials VALUES(?,?,?,?) ON CONFLICT(user_id)
        DO UPDATE SET password_salt=excluded.password_salt,password_hash=excluded.password_hash,updated_at=excluded.updated_at`)
        .bind(row.user_id,passwordSalt,passwordDigest,at),
      env.DB.prepare('DELETE FROM child_pin_attempts WHERE child_user_id=?').bind(row.user_id),
      env.DB.prepare('INSERT INTO auth_sessions(id,family_id,user_id,token_hash,expires_at,created_at,last_seen_at) VALUES(?,?,?,?,?,?,?)')
        .bind(uuid(),row.family_id,row.user_id,await hash(raw),expires,at,at),
    ])
  }catch(error){
    if(String(error).includes('CHECK constraint failed'))bad(400,invalid)
    throw error
  }
  return corsJson(request,env,{ok:true,token:raw,recoveryCode,unlock:await trustDevice(env,row.user_id),expiresAt:expires,policy:privacyPolicy(env),user:{id:row.user_id,familyId:row.family_id,role:row.role,displayName:row.display_name}})
}

async function updatePin(request:Request,env:Env,s:Session){
  const input=await parse(request),oldPin=pin(input.oldPin),nextPin=pin(input.newPin)
  const current=await env.DB.prepare('SELECT pin_salt,pin_hash FROM users WHERE id=? AND family_id=? AND is_active=1')
    .bind(s.id,s.family_id).first<{pin_salt:string;pin_hash:string}>()
  if(!current)bad(401,'需要登录')
  const release=await limitPinAttempts(env,s.id)
  if(current.pin_hash!==await pinHash(oldPin,current.pin_salt))bad(400,'当前 PIN 不正确')
  await release()
  const salt=credentialSalt(), digest=await pinHash(nextPin,salt), at=iso()
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET pin_salt=?,pin_hash=?,updated_at=? WHERE id=? AND family_id=? AND pin_hash=?').bind(salt,digest,at,s.id,s.family_id,current.pin_hash),
    ...guard().map(q=>env.DB.prepare(q.sql)),
    env.DB.prepare('UPDATE auth_sessions SET revoked_at=? WHERE user_id=? AND family_id=? AND id<>? AND revoked_at IS NULL').bind(at,s.id,s.family_id,s.session_id),
  ])
  return corsJson(request,env,{ok:true})
}
async function uploadWishImage(request:Request,env:Env,s:Session){
  if(s.role!=='child')bad(403,'只能上传自己的心愿图片')
  if(!env.IMAGES)bad(503,'图片服务尚未配置')
  const allowed=['image/jpeg','image/png','image/webp']
  const sizeLimit=5*1024*1024
  if(!allowed.includes(request.headers.get('Content-Type')??''))bad(400,'请选择 JPEG、PNG 或 WebP 图片')
  if(!request.body||Number(request.headers.get('Content-Length'))>sizeLimit)bad(400,'图片最大 5 MB')
  const reader=request.body.getReader()
  const chunks:Uint8Array[]=[]
  let size=0
  while(true){
    const next=await reader.read()
    if(next.done)break
    size+=next.value.byteLength
    if(size>sizeLimit){await reader.cancel();bad(400,'图片最大 5 MB')}
    chunks.push(next.value)
  }
  const source=new Blob(chunks)
  let thumbnail:Blob, width:number, height:number
  try{
    const meta=await env.IMAGES.info(source.stream())
    if(!('width' in meta)||!allowed.includes(meta.format)||meta.width<1||meta.height<1||meta.width>4096||meta.height>4096)
      bad(400,'请选择边长为 1 至 4096 像素的图片')
    const rendered=await env.IMAGES.input(source.stream()).transform({width:512,height:512,fit:'scale-down'}).output({format:'image/webp',quality:82,anim:false})
    thumbnail=await rendered.response().blob()
    const resized=await env.IMAGES.info(thumbnail.stream())
    if(!('width' in resized)||resized.format!=='image/webp'||!thumbnail.size||thumbnail.size>512*1024)bad(400,'图片缩放失败')
    width=resized.width
    height=resized.height
  }catch(error){
    if(error instanceof HttpError)throw error
    bad(400,'图片损坏或无法读取')
  }
  const id=uuid(), storageKey=`wishes/${s.family_id}/${s.id}/${id}.webp`
  if(env.WISH_IMAGES)await env.WISH_IMAGES.put(storageKey,thumbnail,{httpMetadata:{contentType:'image/webp'}})
  try{
    await env.DB.prepare('INSERT INTO uploaded_assets(id,family_id,owner_user_id,storage_key,mime_type,byte_size,width,height,created_at,thumbnail) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .bind(id,s.family_id,s.id,storageKey,'image/webp',thumbnail.size,width,height,iso(),env.WISH_IMAGES?null:await thumbnail.arrayBuffer()).run()
  }catch(error){
    if(env.WISH_IMAGES)await env.WISH_IMAGES.delete(storageKey)
    throw error
  }
  return corsJson(request,env,{id},201)
}

async function wishImage(request:Request,env:Env,s:Session,id:string){
  const row=await env.DB.prepare('SELECT storage_key,thumbnail FROM uploaded_assets WHERE id=? AND family_id=? AND (? OR owner_user_id=?)')
    .bind(id,s.family_id,s.role==='parent'?1:0,s.id).first<{storage_key:string;thumbnail:number[]|null}>()
  if(!row)bad(404,'找不到图片')
  const headers=cors(request,env)
  headers.set('Content-Type','image/webp')
  headers.set('X-Content-Type-Options','nosniff')
  if(row.thumbnail)return new Response(new Uint8Array(row.thumbnail),{headers})
  const object=await env.WISH_IMAGES?.get(row.storage_key)
  if(!object)bad(404,'找不到图片')
  object.writeHttpMetadata(headers)
  return new Response(object.body,{headers})
}

async function privacyRequest(request:Request,env:Env,s:Session){
  parent(s)
  const input=await parse(request)
  const contact=email(input.contact), message=clean(input.message,500)
  await env.DB.prepare('INSERT INTO privacy_requests(id,parent_id,contact,message,created_at) VALUES(?,?,?,?,?)')
    .bind(uuid(),s.id,contact,message,iso()).run()
  return corsJson(request,env,{ok:true},201)
}
// Account credentials and authentication tables never enter the backup format.
const backupTables=[
  {table:'families', scope:'id', key:'id', cols:'id,timezone,default_annual_rate_ppm,last_interest_date,created_at,updated_at'},
  {table:'users', scope:'family_id', key:'id', cols:'id,family_id,display_name,avatar_key'},
  {table:'child_accounts', scope:'family_id', key:'family_id,child_user_id', cols:'family_id,child_user_id,principal_cents,earnings_cents,held_cents,spent_cents,annual_rate_ppm,interest_carry_microcents,next_annual_rate_ppm,created_at,updated_at'},
  {table:'goals', scope:'family_id', key:'id', cols:'id,family_id,child_user_id,title,target_cents,image_kind,image_ref,status,redeemed_at,created_at,updated_at'},
  {table:'tasks', scope:'family_id', key:'id', cols:'id,family_id,child_user_id,created_by_user_id,origin,title,category,reward_cents,status,reject_reason,created_at,submitted_at,reviewed_at,reviewed_by_user_id'},
  {table:'withdrawal_requests', scope:'family_id', key:'id', cols:'id,family_id,child_user_id,goal_id,amount_cents,reason,status,created_at,reviewed_at,reviewed_by_user_id'},
  {table:'deposit_requests', scope:'family_id', key:'id', cols:'id,family_id,child_user_id,amount_cents,reason,status,created_at,reviewed_at,reviewed_by_user_id'},
  {table:'job_requests', scope:'family_id', key:'id', cols:'id,family_id,child_user_id,title,expected_reward_cents,status,created_at,reviewed_at,reviewed_by_user_id,created_task_id'},
  {table:'task_templates', scope:'family_id', key:'id', cols:'id,family_id,title,category,reward_cents,created_at,updated_at'},
  {table:'daily_accruals', scope:'family_id', key:'family_id,child_user_id,accrual_date', cols:'family_id,child_user_id,accrual_date,principal_basis_cents,rate_ppm,interest_paid_cents,carry_microcents,created_at,carry_in_microcents'},
  {table:'ledger_events', scope:'family_id', key:'id', cols:'id,family_id,child_user_id,event_type,principal_delta_cents,earnings_delta_cents,spent_delta_cents,title,occurred_at,effective_date,actor_user_id,related_task_id,related_withdrawal_id,related_deposit_id,related_accrual_date,reverses_event_id'},
  {table:'learning_exam', scope:'family_id', key:'family_id,child_user_id', cols:'family_id,child_user_id,best_score,task_id'},
  {table:'learning_progress', scope:'family_id', key:'family_id,child_user_id,course_item_id', cols:'family_id,child_user_id,course_item_id,status,attempts,completed_at,updated_at'},
] as const
type BackupRow=(string|number|null)[]
type BackupData={ version:1; familyId:string; createdAt:string; data:Record<string,BackupRow[]> }
const backupLimit=850_000
const backupQuery=(entry:typeof backupTables[number])=>`SELECT JSON_GROUP_ARRAY(JSON(v)) AS data FROM
  (SELECT JSON_ARRAY(${entry.cols}) AS v FROM ${entry.table} WHERE ${entry.scope}=? ORDER BY ${entry.table==='ledger_events'?'rowid':entry.key})`

async function backupRows(env:Env,s:Session){
  const results=await env.DB.batch<{data:string}>(backupTables.map(entry=>env.DB.prepare(backupQuery(entry)).bind(s.family_id)))
  return Object.fromEntries(backupTables.map((entry,i)=>[entry.table,results[i].results[0].data]))
}

async function exportBackup(request:Request,env:Env,s:Session){
  parent(s)
  await settleDue(env,s.family_id)
  const rows=await backupRows(env,s)
  const snapshot:BackupData={version:1,familyId:s.family_id,createdAt:iso(),data:Object.fromEntries(Object.entries(rows).map(([table,value])=>[table,JSON.parse(value)]))}
  const content=JSON.stringify(snapshot)
  if(new TextEncoder().encode(content).byteLength>backupLimit)bad(409,'账本太大，暂不能在设备上导出')
  await env.DB.prepare('INSERT OR IGNORE INTO family_backup_exports(family_id,digest,created_at) VALUES(?,?,?)')
    .bind(s.family_id,await hash(content),snapshot.createdAt).run()
  return corsJson(request,env,{content})
}

async function restoreBackup(request:Request,env:Env,s:Session,preview:boolean){
  parent(s)
  if(Number(request.headers.get('Content-Length'))>backupLimit*3)bad(400,'备份文件太大')
  const input=await parse(request), content=input.content
  if(typeof content!=='string'||new TextEncoder().encode(content).byteLength>backupLimit)bad(400,'备份文件无效或太大')
  const digest=await hash(content)
  if(!await env.DB.prepare('SELECT 1 FROM family_backup_exports WHERE family_id=? AND digest=?').bind(s.family_id,digest).first())
    bad(400,'这不是本家庭保存的原始备份，或文件已经改动')
  const snapshot=JSON.parse(content) as BackupData
  if(snapshot.version!==1||snapshot.familyId!==s.family_id)bad(400,'此备份不属于当前家庭')
  snapshot.data.learning_exam??=[]
  const current=await backupRows(env,s)
  const keys=(table:typeof backupTables[number],row:BackupRow)=>{
    const cols=table.cols.split(',')
    return JSON.stringify(table.key.split(',').map(key=>row[cols.indexOf(key)]))
  }
  const immutable=['ledger_events','daily_accruals']
  const stable=['users','families','child_accounts']
  const inserted:Record<string,number>={}
  for(const table of backupTables){
    const stored=JSON.parse(current[table.table]) as BackupRow[]
    const prior=snapshot.data[table.table]
    const desired=new Map(prior.map(row=>[keys(table,row),row]))
    if(stored.some(row=>!desired.has(keys(table,row))))bad(409,'当前家庭有备份之后的记录，导入会遗漏这些记录')
    if(immutable.includes(table.table)&&stored.some(row=>JSON.stringify(row)!==JSON.stringify(desired.get(keys(table,row)))))
      bad(409,'备份与已入账的历史不一致')
    if(stable.includes(table.table)&&stored.length!==prior.length)bad(409,'家庭成员或账户与备份不一致')
    inserted[table.table]=prior.length-stored.length
  }
  // Restore only against a compatible history. A backup never replaces any posted entry.
  const revision=await hash(JSON.stringify(current))
  const result={ok:true,createdAt:snapshot.createdAt,revision,children:snapshot.data.child_accounts.length,
    entries:snapshot.data.ledger_events.length,missingEntries:inserted.ledger_events,digest}
  if(preview)return corsJson(request,env,result)
  if(input.digest!==digest)bad(400,'请先预览并确认同一份备份')
  if(input.revision!==revision)bad(409,'家庭资料已变化，请重新预览')
  const batch:D1PreparedStatement[]=backupTables.flatMap(entry=>[
    env.DB.prepare(`INSERT INTO write_guard SELECT CASE WHEN (${backupQuery(entry)})=? THEN 1 ELSE 0 END`).bind(s.family_id,current[entry.table]),
    env.DB.prepare('DELETE FROM write_guard'),
  ])
  for(const entry of backupTables){
    const cols=entry.cols.split(',')
    const keyCols=entry.key.split(',')
    const source=cols.map((_,index)=>`json_extract(value, '$[${index}]')`)
    const encoded=JSON.stringify(snapshot.data[entry.table])
    const mutable=cols.filter(col=>!keyCols.includes(col)&&col!==entry.scope)
    if(entry.table==='users'){
      batch.push(env.DB.prepare(`UPDATE users AS u
        SET display_name=json_extract(data.value,'$[2]'),avatar_key=json_extract(data.value,'$[3]')
        FROM json_each(?) AS data WHERE u.id=json_extract(data.value,'$[0]') AND u.family_id=?`).bind(encoded,s.family_id))
    }else if(entry.table==='child_accounts'){
      const updates=mutable.map(col=>`${col} = json_extract(data.value, '$[${cols.indexOf(col)}]')`)
      batch.push(env.DB.prepare(`UPDATE child_accounts AS a SET ${updates.join(',')},account_version=account_version+1
        FROM json_each(?) AS data WHERE a.family_id=? AND a.child_user_id=json_extract(data.value,'$[1]')`).bind(encoded,s.family_id))
    }else{
      const replace=immutable.includes(entry.table)?'DO NOTHING':`DO UPDATE SET ${mutable.map(col=>`${col}=excluded.${col}`).join(',')}`
      batch.push(env.DB.prepare(`INSERT INTO ${entry.table}(${entry.cols}) SELECT ${source.join(',')} FROM json_each(?) WHERE true
        ON CONFLICT(${entry.key}) ${replace}`).bind(encoded))
    }
  }
  batch.push(env.DB.prepare("INSERT INTO audit_events(id,family_id,actor_user_id,action,entity_type,entity_id,occurred_at) VALUES(?,?,?,'restore','family_backup',?,?)")
    .bind(uuid(),s.family_id,s.id,digest,iso()))
  await env.DB.batch(batch)
  return corsJson(request,env,result)
}
type SnapshotMeta={id:string;createdAt:string;digest:string;parts:number}
async function legacySnapshot(env:Env,familyId:string){
  const names=Object.keys(columns)
  const batch=await env.DB.batch<Row>(names.map(name=>env.DB.prepare(
    'SELECT '+columns[name]+(name==='uploaded_assets'?',storage_key,thumbnail':'')+
    ' FROM '+name+' WHERE '+(name==='families'?'id':'family_id')+'=?'+
    (name==='ledger_events'?' ORDER BY effective_date DESC,occurred_at DESC,id DESC':'')
  ).bind(familyId)))
  const tables:SnapshotV2['tables']=Object.fromEntries(names.map((name,i)=>[name,batch[i].results]))
  if(!tables.families.length)bad(404,'没有旧账本')
  const images:Record<string,string>={}
  for(const asset of tables.uploaded_assets){
    const bytes=asset.thumbnail??await (await env.WISH_IMAGES?.get(asset.storage_key))?.arrayBuffer()
    if(!bytes)bad(409,'旧账本缺少照片，迁移已停止')
    let binary=''
    for(const byte of new Uint8Array(bytes))binary+=String.fromCharCode(byte)
    images[asset.id]=btoa(binary)
    delete asset.thumbnail
    delete asset.storage_key
  }
  return validateSnapshot({version:2,familyId,createdAt:iso(),tables,images},familyId)
}
async function snapshots(request:Request,env:Env,s:Session,path:string){
  parent(s)
  const db=env.DB,f=s.family_id,method=request.method
  const reply=(v:unknown)=>corsJson(request,env,v)
  const select='SELECT id,created_at AS createdAt,digest,parts FROM family_snapshots WHERE family_id=?'
  const now=iso(),expires=new Date(Date.now()+3600000).toISOString()
  if(path===''&&method==='GET'){
    return reply((await db.prepare(select+' AND sequence IS NOT NULL ORDER BY sequence DESC LIMIT 3').bind(f).all()).results)
  }
  if(path==='/start'&&method==='POST'||path==='/legacy'&&method==='GET'){
    await db.prepare('DELETE FROM family_snapshots WHERE expires_at<=?').bind(now).run()
    const id=uuid()
    const insert=db.prepare('INSERT INTO family_snapshots(id,family_id,created_at,digest,parts,expected_id,state,expires_at) VALUES(?,?,?,?,?,?,?,?)')
    if(path==='/legacy'){
      const data=new TextEncoder().encode(JSON.stringify(await legacySnapshot(env,f)))
      const parts=Math.ceil(data.length/chunkSize),sum=await digest(data)
      await db.batch([insert.bind(id,f,now,sum,parts,null,'legacy',expires),
        ...Array.from({length:parts},(_,i)=>db.prepare('INSERT INTO snapshot_parts VALUES(?,?,?)').bind(id,i,data.slice(i*chunkSize,(i+1)*chunkSize).buffer))])
      return reply({id,parts,createdAt:now,digest:sum})
    }
    const input=await parse(request)
    if(typeof input.parts!=='number'||!Number.isInteger(input.parts)||input.parts<1||input.parts>maxBackupParts||
       typeof input.digest!=='string'||!/^[a-f0-9]{64}$/.test(input.digest))bad(400,'备份参数错误')
    const head=await db.prepare('SELECT latest FROM snapshot_heads WHERE family_id=?').bind(f).first()
    if((head?.latest??null)!==input.expectedId)bad(409,'备份列表已变化，请刷新')
    await insert.bind(id,f,now,input.digest,input.parts,input.expectedId,'pending',expires).run()
    return reply({id})
  }
  const match=path.match(/^\/([^/]+)\/(finish|parts\/(\d+))$/)
  if(!match)bad(404,'备份不存在')
  const id=match[1]
  const row=await db.prepare('SELECT id,created_at AS createdAt,digest,parts,state FROM family_snapshots WHERE family_id=? AND id=? AND (expires_at IS NULL OR expires_at>?)')
    .bind(f,id,now).first<SnapshotMeta&{state:string}>()
  if(!row)bad(404,'备份已失效，请刷新')
  const part=(i:number)=>db.prepare('SELECT data FROM snapshot_parts WHERE snapshot_id=? AND part=?').bind(id,i).first<{data:number[]}>()
  if(match[3]){
    const i=Number(match[3])
    if(i>=row.parts)bad(400,'分块编号错误')
    if(method==='GET'&&row.state!=='pending'){
      const result=await part(i)
      if(!result)bad(404,'备份分块不存在')
      return new Response(new Uint8Array(result.data),{headers:cors(request,env)})
    }
    if(method!=='PUT'||row.state!=='pending')bad(409,'此备份不可修改')
    const bytes=await request.arrayBuffer()
    if(!bytes.byteLength||bytes.byteLength>chunkSize||(i<row.parts-1&&bytes.byteLength!==chunkSize))bad(400,'分块长度错误')
    const inserted=await db.prepare('INSERT OR IGNORE INTO snapshot_parts VALUES(?,?,?)').bind(id,i,bytes).run()
    if(!inserted.meta.changes&&!await db.prepare('SELECT 1 FROM snapshot_parts WHERE snapshot_id=? AND part=? AND data=?')
      .bind(id,i,bytes).first())bad(409,'同一分块的内容不一致')
    return reply({ok:true})
  }
  if(method!=='POST'||row.state==='legacy')bad(409,'此备份不可修改')
  if(row.state==='pending'){
    const bytes=new Uint8Array(row.parts*chunkSize)
    let length=0
    for(let i=0;i<row.parts;i++){
      const result=await part(i)
      if(!result)bad(409,'备份尚未上传完整')
      const data=new Uint8Array(result.data)
      bytes.set(data,length)
      length+=data.length
    }
    const data=bytes.subarray(0,length)
    if(await digest(data)!==row.digest)bad(409,'备份校验失败')
    try{validateSnapshot(JSON.parse(new TextDecoder().decode(data)),f)}catch{bad(400,'备份内容无效')}
    await db.prepare(`UPDATE family_snapshots SET state='ready',created_at=?,expires_at=NULL,
      sequence=1+coalesce((SELECT sequence FROM snapshot_heads WHERE family_id=?),0)
      WHERE id=? AND family_id=? AND state='pending' AND expires_at>? AND expected_id IS (SELECT latest FROM snapshot_heads WHERE family_id=?)`).bind(iso(),f,id,f,iso(),f).run()
  }
  const meta=await db.prepare(select+' AND id=? AND sequence IS NOT NULL').bind(f,id).first()
  if(!meta)bad(409,'备份列表已变化，请刷新')
  return reply(meta)
}

async function handle(request:Request,env:Env){
  const url=new URL(request.url)
  if(url.pathname==='/privacy'&&request.method==='GET')return privacyPage(privacyPolicy(env))
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors(request,env)})
  try{
    if(request.method==='GET'&&url.pathname==='/api/privacy')return corsJson(request,env,{...privacyPolicy(env),
      emailSignup:env.DEPLOYMENT!=='production'||(env.PUBLIC_SIGNUP==='true'&&!!env.RESEND_FROM_EMAIL&&!env.RESEND_FROM_EMAIL.endsWith('@resend.dev'))})
    if(request.method==='GET'&&url.pathname==='/api/health'){
      try{await env.DB.prepare('SELECT privacy_policy_version,thumbnail,code_hash,message FROM users,uploaded_assets,family_recovery,privacy_requests LIMIT 0').all()}
      catch{console.error('database_health_check_failed');return corsJson(request,env,{ok:false,database:'unavailable'},503)}
      return corsJson(request,env,{ok:true,database:'ready',deployment:env.DEPLOYMENT??'local'})
    }
    if(request.method==='POST'&&url.pathname==='/api/auth/signup/family')return await requestSignup(request,env,true)
    if(request.method==='POST'&&url.pathname==='/api/auth/signup/request')return await requestSignup(request,env)
    if(request.method==='POST'&&url.pathname==='/api/auth/signup/verify')return await verifySignup(request,env)
    if(request.method==='POST'&&url.pathname==='/api/auth/login')return await login(request,env)
    if(request.method==='POST'&&url.pathname==='/api/auth/child/login')return await childLogin(request,env)
    if(request.method==='POST'&&url.pathname==='/api/auth/recover/request')return await requestRecovery(request,env)
    if(request.method==='POST'&&url.pathname==='/api/auth/recover/verify')return await verifyRecovery(request,env)
    const s=await session(request,env)
    if(url.pathname.startsWith('/api/snapshots'))return await snapshots(request,env,s,url.pathname.slice(14))
    if(request.method==='POST'&&url.pathname==='/api/privacy/requests')return await privacyRequest(request,env,s)
    if(request.method==='POST'&&url.pathname==='/api/auth/logout')return await logout(request,env,s)
    if(request.method==='POST'&&url.pathname==='/api/children')return await createChild(request,env,s)
    if(request.method==='GET'&&url.pathname==='/api/parent/dashboard')return await parentDashboard(request,env,s)
    if(request.method==='GET'&&url.pathname==='/api/backup')return await exportBackup(request,env,s)
    if(request.method==='POST'&&url.pathname==='/api/backup/preview')return await restoreBackup(request,env,s,true)
    if(request.method==='POST'&&url.pathname==='/api/backup/restore')return await restoreBackup(request,env,s,false)
    if(request.method==='POST'&&url.pathname==='/api/wish-images')return await uploadWishImage(request,env,s)
    const art=url.pathname.match(/^\/api\/wish-images\/([^/]+)$/)
    if(request.method==='GET'&&art)return await wishImage(request,env,s,art[1])
    if(request.method==='POST'&&url.pathname==='/api/tasks/dispatch')return await dispatchTasks(request,env,s)
    if(request.method==='POST'&&url.pathname==='/api/auth/pin')return await updatePin(request,env,s)
    const reversal=url.pathname.match(/^\/api\/ledger\/([^/]+)\/reverse$/)
    if(request.method==='POST'&&reversal)return await reverseEntry(request,env,s,reversal[1])
    if(request.method==='GET'&&url.pathname==='/api/book')return await book(request,env,s)
    if(request.method==='GET'&&url.pathname==='/api/exam')return await examRequest(request,env,s,'')
    if(request.method==='POST'&&['/api/exam/submit','/api/exam/claim'].includes(url.pathname))
      return await examRequest(request,env,s,url.pathname.slice(10))
    let extra=url.pathname.match(/^\/api\/book\/(goals|learning|templates|tasks|settings|deposits|jobs)(?:\/([^/]+))?(?:\/([^/]+))?$/)
    if(request.method==='POST'&&extra)return await saveBookItem(request,env,s,extra[1],extra[2]==='_'?undefined:extra[2],extra[3])
    extra=url.pathname.match(/^\/api\/withdrawals\/([^/]+)\/cancel$/)
    if(request.method==='POST'&&extra)return await resolveWithdrawal(request,env,s,extra[1],false,true)
    extra=url.pathname.match(/^\/api\/children\/([^/]+)\/spend$/)
    if(request.method==='POST'&&extra)return await directSpend(request,env,s,extra[1])
    let m=url.pathname.match(/^\/api\/children\/([^/]+)\/deposits$/)
    if(request.method==='POST'&&m)return await deposit(request,env,s,m[1])
    m=url.pathname.match(/^\/api\/children\/([^/]+)\/transfers$/)
    if(request.method==='POST'&&m)return await transferToPrincipal(request,env,s,m[1])
    m=url.pathname.match(/^\/api\/children\/([^/]+)\/tasks$/)
    if(request.method==='POST'&&m)return await createTask(request,env,s,m[1])
    m=url.pathname.match(/^\/api\/tasks\/([^/]+)\/submit$/)
    if(request.method==='POST'&&m)return await submitTask(request,env,s,m[1])
    m=url.pathname.match(/^\/api\/tasks\/([^/]+)\/(approve|reject)$/)
    if(request.method==='POST'&&m)return await reviewTask(request,env,s,m[1],m[2]==='approve')
    m=url.pathname.match(/^\/api\/children\/([^/]+)\/withdrawals$/)
    if(request.method==='POST'&&m)return await createWithdrawal(request,env,s,m[1])
    m=url.pathname.match(/^\/api\/withdrawals\/([^/]+)\/(approve|reject)$/)
    if(request.method==='POST'&&m)return await resolveWithdrawal(request,env,s,m[1],m[2]==='approve')
    m=url.pathname.match(/^\/api\/(deposits|jobs)\/([^/]+)\/(approve|reject)$/)
    if(request.method==='POST'&&m)return await resolveRequest(request,env,s,m[2],m[1]==='deposits'?'deposit':'job',m[3]==='approve')
    if(request.method==='GET'&&url.pathname==='/api/child/account')return await childAccount(request,env,s)
    if(request.method==='GET'&&url.pathname==='/api/child/tasks')return await childTasks(request,env,s)
    if(request.method==='POST'&&url.pathname==='/api/child/forecast')return await forecast(request,env,s)
    if(request.method==='GET'&&url.pathname==='/api/account'){
      if(s.role!=='child')bad(400,'请选择孩子账户')
      await settleDue(env,s.family_id)
      const a=await account(env,s.family_id,s.id)
      return corsJson(request,env,{account:a,balance:a.principal_cents+a.earnings_cents,available:a.principal_cents+a.earnings_cents-a.held_cents})
    }
    return json({error:'not_found'},404)
  }catch(error){
    if(error instanceof HttpError)return corsJson(request,env,{error:error.message},error.status)
    if(isWriteConflict(error))return corsJson(request,env,{error:'账本已更新，请刷新后重试'},409)
    console.error('request_failed',error)
    return corsJson(request,env,{error:'服务器暂时无法处理请求'},500)
  }
}
export default {fetch:handle,scheduled}
export {handle}

