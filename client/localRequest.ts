import {ApiError,type ApiOptions,type Dashboard,type Book} from './api'
import {identity,logout,changePin,createChildPin,verifyPin} from './localIdentity'
import {commitFamily,readFamily,revision} from './localDb'
import {digest,familyDay,shift,type Row,type SnapshotV2} from './snapshot'
import {grade,rewardCents,unlocked} from './exam'

function bad(status:number,message:string):never{throw new ApiError(status,message)}
function allowed(ok:unknown){if(!ok)bad(403,'此身份无权执行该操作')}
function check(ok:unknown){if(!ok)bad(409,'余额不足或记录状态已变化，请刷新后重试')}
function find(rows:Row[],id:string){return rows.find(r=>r.id===id)??bad(404,'找不到记录')}
const avatar=(v:unknown)=>v===undefined?null:typeof v==='string'&&['mom','boy','girl','bear','robot','star','house','pig'].includes(v)?v:bad(400,'请选择有效头像')
function dayRate(ppm:number){
  return BigInt(Math.floor((Math.pow(1+ppm/1_000_000,1/365)-1)*1e15))
}
function accrue(principal:number,ppm:number,carry:number){
  const micro=BigInt(principal)*dayRate(ppm)/1_000_000_000n+BigInt(carry)
  return {paid:Number(micro/1_000_000n),carry:Number(micro%1_000_000n)}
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
const uuid=()=>crypto.randomUUID()
const balance=(a:Row)=>a.principal_cents+a.earnings_cents
function account(t:SnapshotV2['tables'],id:string){
  return t.child_accounts.find(a=>a.child_user_id===id)??bad(404,'找不到孩子账户')
}
function view(t:SnapshotV2['tables'],a:Row){
  const u=find(t.users,a.child_user_id)
  return {id:u.id,displayName:u.display_name,avatarKey:u.avatar_key??null,annualRatePpm:a.annual_rate_ppm,
    nextAnnualRatePpm:a.next_annual_rate_ppm??undefined,remainder:a.interest_carry_microcents/1e6,
    principalCents:a.principal_cents,earningsCents:a.earnings_cents,heldCents:a.held_cents,spentCents:a.spent_cents,
    balanceCents:balance(a),availableCents:balance(a)-a.held_cents}
}

function book(t:SnapshotV2['tables'],u:Row,today:string):Book{
  const parent=u.role==='parent'
  const visible=(r:Row)=>parent||r.child_user_id===u.id
  const recent=(a:Row,b:Row)=>b.created_at.localeCompare(a.created_at)
  const image=(id:string)=>{
    const g=t.goals.find(g=>g.id===id)
    return {image:g?.image_ref,imageKind:g?.image_kind}
  }
  const requests:Book['requests']=[]
  for(const kind of ['deposit','withdrawal','job'] as const){
    for(const r of t[kind+'_requests'].filter(visible))requests.push({kind,id:r.id,childId:r.child_user_id,
      title:r.reason??r.title,amountCents:r.amount_cents??r.expected_reward_cents,createdAt:r.created_at,status:r.status,...image(r.goal_id)})
  }
  return {today,photoUploadEnabled:true,requests:requests.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),
    ledger:t.ledger_events.filter(visible).sort((a,b)=>b.effective_date.localeCompare(a.effective_date)||
      b.occurred_at.localeCompare(a.occurred_at)||b.id.localeCompare(a.id)).map(e=>({
      id:e.id,childId:e.child_user_id,kind:e.event_type,title:e.title,date:e.effective_date,principal:e.principal_delta_cents,
      earnings:e.earnings_delta_cents,spent:e.spent_delta_cents,category:t.tasks.find(r=>r.id===e.related_task_id)?.category,
      ...image(t.withdrawal_requests.find(r=>r.id===e.related_withdrawal_id)?.goal_id)})),
    tasks:t.tasks.filter(visible).sort(recent).map(r=>({id:r.id,childId:r.child_user_id,title:r.title,category:r.category,
      origin:r.origin,rewardCents:r.reward_cents,status:r.status,rejectReason:r.reject_reason??null})),
    goals:t.goals.filter(g=>visible(g)&&g.status!=='archived').sort(recent).map(g=>({id:g.id,childId:g.child_user_id,
      title:g.title,targetCents:g.target_cents,status:g.status,...image(g.id),
      pending:t.withdrawal_requests.find(w=>w.goal_id===g.id&&w.status==='pending')?.id??null})),
    templates:parent?t.task_templates.map(r=>({id:r.id,title:r.title,category:r.category,rewardCents:r.reward_cents})):[],
    progress:t.learning_progress.filter(r=>r.child_user_id===u.id).map(r=>({item:r.course_item_id,status:r.status}))}
}
function dashboard(t:SnapshotV2['tables'],u:Row):Dashboard{
  const f=t.families[0],inbox:Dashboard['inbox']=[]
  for(const kind of ['task','withdrawal','deposit','job'] as const){
    const task=kind==='task'
    for(const r of t[task?'tasks':kind+'_requests'])if(r.status===(task?'submitted':'pending'))
      inbox.push({kind,id:r.id,childId:r.child_user_id,description:r.reason??r.title,queuedAt:r.submitted_at??r.created_at,
        amountCents:r.reward_cents??r.amount_cents??r.expected_reward_cents})
  }
  return {family:{timezone:f.timezone,lastInterestDate:f.last_interest_date,parentDisplayName:u.display_name,
    parentAvatarKey:u.avatar_key??null,defaultAnnualRatePpm:f.default_annual_rate_ppm},
    children:t.child_accounts.map(a=>view(t,a)),inbox:inbox.sort((a,b)=>a.queuedAt.localeCompare(b.queuedAt)||a.kind.localeCompare(b.kind)||a.id.localeCompare(b.id))}
}

function forecast(a:Row,today:string,input:Row){
  const days=input.days
  if(!Number.isInteger(days)||days<1||days>3650)bad(400,'试算天数须为 1 至 3650 天')
  const extraPrincipalCents=input.extra===undefined||input.extra===0?0:amount(input.extra)
  let principalCents=a.principal_cents+extraPrincipalCents,carry=a.interest_carry_microcents
  const annualRatePpm=a.annual_rate_ppm,nextAnnualRatePpm=a.next_annual_rate_ppm??null
  const earningsCents=a.earnings_cents
  if(principalCents+earningsCents>1e10)bad(400,'试算金额超出账户上限')
  for(let i=0;i<days;i++){
    const result=accrue(principalCents,i?nextAnnualRatePpm??annualRatePpm:annualRatePpm,carry)
    principalCents+=result.paid
    carry=result.carry
  }
  return {days,targetDate:shift(today,days),annualRatePpm,nextAnnualRatePpm,extraPrincipalCents,principalCents,earningsCents,
    balanceCents:principalCents+earningsCents,assumptions:'额外金额今天存入本金，收益不自动转存，预扣尚未实付，按已安排的利率计算。'}
}

let queue:Promise<unknown>=Promise.resolve()
function serial<T>(fn:()=>Promise<T>){
  const result=queue.then(fn)
  queue=result.catch(()=>{})
  return result
}
async function context(token?:string){
  const session=identity(token)??bad(401,'请重新解锁')
  const {family,user}=session,rev=await revision(family)
  const snapshot=await readFamily(family)??bad(401,'请重新选择家庭')
  const u=snapshot.tables.users.find(r=>r.id===user)??bad(401,'请重新选择身份')
  async function save(){
    if(identity(token)!==session)bad(401,'请重新解锁')
    snapshot.createdAt=new Date().toISOString()
    try{await commitFamily(family,rev,snapshot)}catch(e){
      if(await revision(family)!==rev)bad(409,'账本变更，请刷新')
      throw e
    }
  }
  return {snapshot,u,save}
}

export function localRequest<T>(path:string,options:ApiOptions):Promise<T>{
  return serial(()=>execute(path,options)) as Promise<T>
}
async function execute(path:string,{method='GET',token,key,body={}}:ApiOptions){
  const {snapshot,u,save}=await context(token)
  const {familyId:family_id,tables:t}=snapshot,f=t.families[0],actor=u.id,parent=u.role==='parent'
  const input:Row=body,post=method==='POST'
  if(post&&path==='/api/auth/logout'){logout(token!);return {ok:true}}
  if(post&&path==='/api/auth/pin'){
    await changePin(token!,input.oldPin,input.newPin)
    return {ok:true}
  }
  const today=familyDay(f.timezone),at=new Date().toISOString(),yesterday=shift(today,-1)
  const base={family_id,created_at:at},review={reviewed_at:at,reviewed_by_user_id:actor}
  function entry(a:Row,event_type:string,title:string,p:number,e:number,spent=0,links:Row={}){
    a.principal_cents+=p
    a.earnings_cents+=e
    a.spent_cents+=spent
    a.updated_at=at
    check(a.principal_cents>=0&&a.earnings_cents>=0&&a.spent_cents>=0&&Number.isSafeInteger(a.spent_cents)
      &&balance(a)>=a.held_cents&&balance(a)<=1e10)
    const id=uuid()
    t.ledger_events.push({id,family_id,child_user_id:a.child_user_id,event_type,title,principal_delta_cents:p,
      earnings_delta_cents:e,spent_delta_cents:spent,occurred_at:at,effective_date:today,actor_user_id:actor,...links})
    return id
  }
  function spend(a:Row,cents:number,title:string,related_withdrawal_id?:string){
    const earnings=Math.min(a.earnings_cents,cents)
    entry(a,'withdrawal',title,earnings-cents,-earnings,cents,{related_withdrawal_id})
  }
  const due=f.last_interest_date<yesterday
  check(f.last_interest_date<=yesterday)
  while(f.last_interest_date<yesterday){
    const day=shift(f.last_interest_date,1)
    for(const a of t.child_accounts){
      const interest=accrue(a.principal_cents,a.annual_rate_ppm,a.interest_carry_microcents)
      t.daily_accruals.push({...base,child_user_id:a.child_user_id,accrual_date:day,principal_basis_cents:a.principal_cents,
        rate_ppm:a.annual_rate_ppm,interest_paid_cents:interest.paid,carry_microcents:interest.carry,carry_in_microcents:a.interest_carry_microcents})
      if(interest.paid)entry(a,'interest','每日利息',interest.paid,0,0,{effective_date:shift(day,1),actor_user_id:null,related_accrual_date:day})
      a.interest_carry_microcents=interest.carry
      a.annual_rate_ppm=a.next_annual_rate_ppm??a.annual_rate_ppm
      a.next_annual_rate_ppm=null
      a.updated_at=at
    }
    f.last_interest_date=day
    f.updated_at=at
  }
  const own=(r:Row)=>allowed(!parent&&r.child_user_id===actor)
  const exam=()=>t.learning_exam.find(r=>r.child_user_id===actor)
  function examState(){
    allowed(!parent)
    const row=exam(),task=row?.task_id?find(t.tasks,row.task_id):null,status=task?.status??'none'
    return {unlocked:unlocked(t.learning_progress.filter(r=>r.child_user_id===actor&&r.status==='completed').map(r=>r.course_item_id)),
      bestScore:row?.best_score??null,taskId:row?.task_id??null,status,
      rewardCents:status==='submitted'||status==='completed'?task!.reward_cents:rewardCents(row?.best_score??0)}
  }
  function read(){
    if(post){allowed(!parent);return forecast(account(t,actor),today,input)}
    if(path==='/api/book')return book(t,u,today)
    if(path==='/api/parent/dashboard'){allowed(parent);return dashboard(t,u)}
    if(path==='/api/exam')return examState()
    if(path==='/api/child/account'||path==='/api/account'){
      allowed(!parent)
      const a=account(t,actor)
      return path==='/api/account'?{account:a,balance:balance(a),available:balance(a)-a.held_cents}:{account:view(t,a)}
    }
    if(path==='/api/child/tasks'){
      allowed(!parent)
      const order=['pending','submitted','completed']
      return {tasks:book(t,u,today).tasks.filter(r=>order.includes(r.status)).sort((a,b)=>order.indexOf(a.status)-order.indexOf(b.status))
        .map(({id,title,rewardCents,status,rejectReason})=>({id,title,rewardCents,status,rejectReason}))}
    }
    bad(404,'未知本地操作')
  }
  if(!post||path==='/api/child/forecast'){
    const result=read()
    if(due)await save()
    return result
  }
  if(!key||key.length>128)bad(400,'缺少幂等键')
  // Only hash business fields. A PIN never participates in a backup fingerprint.
  const fields=['displayName','guardianPrivacyVersion','avatar','title','category','amount','reward','reason','children',
    'goalId','image','imageKind','ppm','all','item','answers']
  const request_hash=await digest(new TextEncoder().encode(JSON.stringify([path,fields.map(k=>input[k])])))
  const previous=t.idempotency_keys.find(r=>r.actor_user_id===actor&&r.idempotency_key===key)
  if(previous){
    check(previous.request_hash===request_hash)
    const result=JSON.parse(previous.response_json)
    if(path==='/api/children'){
      try{await verifyPin(family_id,result.id,input.pin)}catch(e){
        if(e instanceof ApiError&&e.status===401)bad(409,'重复请求的 PIN 不匹配')
        throw e
      }
    }
    if(due)await save()
    return result
  }

  function task(child_user_id:string,title:string,reward_cents:number,kind:string){
    account(t,child_user_id)
    const id=uuid()
    t.tasks.push({...base,id,child_user_id,created_by_user_id:actor,origin:u.role,title,reward_cents,category:kind,status:'pending'})
    return id
  }
  function claim(){
    const state=examState()
    check(state.unlocked&&state.rewardCents&&state.status!=='completed'&&state.status!=='submitted')
    const title='学习财商模块 · '+state.bestScore+' 分'
    const id=state.taskId??task(actor,title,state.rewardCents,'study')
    Object.assign(find(t.tasks,id),{title,reward_cents:state.rewardCents,status:'submitted',submitted_at:at,
      reject_reason:null,reviewed_at:null,reviewed_by_user_id:null})
    exam()!.task_id=id
    return examState()
  }
  function availableGoal(id:string){
    const g=find(t.goals,id)
    own(g)
    check(g.status==='active'&&!t.withdrawal_requests.some(r=>r.goal_id===id&&r.status==='pending'))
    return g
  }
  async function write():Promise<Row>{
    if(path==='/api/children'){
      allowed(parent)
      clean(input.guardianPrivacyVersion,128)
      const id=uuid(),displayName=clean(input.displayName,40)
      t.users.push({family_id,id,display_name:displayName,avatar_key:avatar(input.avatar),role:'child'})
      t.child_accounts.push({...base,child_user_id:id,principal_cents:0,earnings_cents:0,spent_cents:0,held_cents:0,
        interest_carry_microcents:0,annual_rate_ppm:f.default_annual_rate_ppm,updated_at:at})
      return {ok:true,id,displayName}
    }
    if(path==='/api/tasks/dispatch'){
      allowed(parent)
      let list=input.children
      if(typeof list==='string')try{list=JSON.parse(list)}catch{bad(400,'孩子名单无效')}
      if(!Array.isArray(list)||!list.length||list.length>20)bad(400,'请选择 1 至 20 个孩子')
      const ids=[...new Set(list.map(id=>clean(id,128)))].sort().map(id=>task(id,clean(input.title,160),amount(input.reward),category(input.category)))
      return {ok:true,ids}
    }
    if(path==='/api/exam/claim')return claim()
    if(path==='/api/exam/submit'){
      check(examState().unlocked)
      const score=grade(input.answers)??bad(400,'请完整作答')
      const row=exam()
      if(row)row.best_score=Math.max(row.best_score,score)
      else t.learning_exam.push({family_id,child_user_id:actor,best_score:score})
      return {score,exam:examState()}
    }
    const match=path.match(/^\/api\/(children|tasks|ledger|withdrawals|deposits|jobs)\/([^/]+)\/([^/]+)$/)
    if(match){
      const [,resource,id,action]=match
      if(resource==='children'){
        if(action==='tasks'){
          allowed(parent||actor===id)
          return {ok:true,id:task(id,clean(input.title,160),amount(input.reward),category(input.category)),status:'pending'}
        }
        allowed(action==='withdrawals'||action==='transfers'?!parent&&actor===id:parent)
        const a=account(t,id)
        if(action==='withdrawals'){
          const g=input.goalId===undefined?null:availableGoal(clean(input.goalId,80))
          const cents=g?.target_cents??amount(input.amount),requestId=uuid()
          a.held_cents+=cents
          a.updated_at=at
          check(balance(a)>=a.held_cents)
          t.withdrawal_requests.push({...base,id:requestId,child_user_id:id,goal_id:g?.id,amount_cents:cents,
            reason:g?.title??clean(input.reason),status:'pending'})
          return {ok:true,id:requestId,heldCents:cents}
        }
        const cents=amount(input.amount)
        if(action==='deposits')entry(a,'deposit',clean(input.title),cents,0)
        else if(action==='spend')spend(a,cents,clean(input.title))
        else if(action==='transfers')entry(a,'transfer_to_principal','转存收益',cents,-cents)
        else bad(404,'未知操作')
        return {ok:true,amountCents:cents}
      }
      if(resource==='ledger'&&action==='reverse'){
        allowed(parent)
        const e=find(t.ledger_events,id)
        check(['opening_balance','deposit','withdrawal','transfer_to_principal','task_reward'].includes(e.event_type)
          &&!t.ledger_events.some(r=>r.reverses_event_id===id))
        return {ok:true,id:entry(account(t,e.child_user_id),'reversal','撤销记账 · '+e.title,
          -e.principal_delta_cents,-e.earnings_delta_cents,-e.spent_delta_cents,{reverses_event_id:id})}
      }
      if(resource==='tasks'&&action==='submit'){
        const r=find(t.tasks,id)
        own(r)
        if(exam()?.task_id===id)claim()
        else{
          check(r.status==='pending')
          Object.assign(r,{status:'submitted',submitted_at:at,reject_reason:null})
        }
        return {ok:true,id,status:'submitted'}
      }
      const cancel=action==='cancel'&&resource==='withdrawals',approve=action==='approve'
      if(!cancel&&!approve&&action!=='reject'||resource==='ledger')bad(404,'未知操作')
      allowed(cancel?!parent:parent)
      if(resource==='tasks'){
        const r=find(t.tasks,id)
        check(r.status==='submitted')
        if(approve)entry(account(t,r.child_user_id),'task_reward',r.title,0,r.reward_cents,0,{related_task_id:id})
        Object.assign(r,review,{status:approve?'completed':'pending',reject_reason:approve?null:clean(input.reason)})
        return {ok:true,id,status:r.status,rewardCents:approve?r.reward_cents:0}
      }
      const r=find(t[resource.slice(0,-1)+'_requests'],id)
      if(cancel)own(r)
      check(r.status==='pending')
      Object.assign(r,review,{status:approve?'approved':cancel?'cancelled':'rejected'})
      const a=account(t,r.child_user_id)
      if(resource==='withdrawals'){
        a.held_cents-=r.amount_cents
        a.updated_at=at
        if(approve){
          r.status='paid'
          spend(a,r.amount_cents,r.reason,id)
          if(r.goal_id)Object.assign(find(t.goals,r.goal_id),{status:'redeemed',redeemed_at:at,updated_at:at})
        }
        return {ok:true,status:r.status}
      }
      if(approve&&resource==='deposits')entry(a,'deposit',r.reason,r.amount_cents,0,0,{related_deposit_id:id})
      if(approve&&resource==='jobs')r.created_task_id=task(r.child_user_id,r.title,r.expected_reward_cents,'other')
      return {ok:true,id,status:r.status}
    }
    const extra=path.match(/^\/api\/book\/(goals|learning|templates|tasks|settings|deposits|jobs)(?:\/([^/]+)\/([^/]+))?$/)
    if(!extra)bad(404,'未知操作')
    const [,resource,target,action]=extra,id=target??uuid()
    if(resource==='settings'&&action==='rate'){
      allowed(parent)
      const rate=input.ppm
      if(!Number.isInteger(rate)||rate<0||rate>1e6)bad(400,'年利率须在 0% 至 100% 之间')
      if(target==='_')Object.assign(f,{default_annual_rate_ppm:rate,updated_at:at})
      const rows=target==='_'?(input.all===1?t.child_accounts:[]):[account(t,id)]
      for(const a of rows)Object.assign(a,{next_annual_rate_ppm:rate,updated_at:at})
    }else if(resource==='settings'&&action==='name'){
      allowed(parent||target==='_')
      const r=target==='_'?u:find(t.users,id)
      r.display_name=clean(input.title,40)
      r.avatar_key=avatar(input.avatar)??r.avatar_key
    }else if(resource==='tasks'&&action==='revoke'){
      allowed(parent)
      const r=find(t.tasks,id)
      check(['submitted','pending'].includes(r.status))
      Object.assign(r,review,{status:'withdrawn'})
    }else if(resource==='templates'&&(!target||action==='remove'||action==='edit')){
      allowed(parent)
      const r=target?find(t.task_templates,id):{...base,id}
      if(action==='remove')t.task_templates.splice(t.task_templates.indexOf(r),1)
      else{
        Object.assign(r,{title:clean(input.title,160),category:category(input.category),reward_cents:amount(input.reward),updated_at:at})
        if(!target)t.task_templates.push(r)
      }
    }else if(resource==='goals'&&(!target||action==='edit'||action==='archive')){
      allowed(!parent)
      const g=target?availableGoal(id):{...base,id,child_user_id:actor,status:'active'}
      g.updated_at=at
      if(action==='archive')g.status='archived'
      else{
        const image=clean(input.image,80),uploaded=input.imageKind==='uploaded'
        if(uploaded?!t.uploaded_assets.some(a=>a.id===image&&a.owner_user_id===actor):!/^[a-z]+$/.test(image))
          bad(400,'无效心愿图片')
        Object.assign(g,{title:clean(input.title,100),target_cents:amount(input.amount),image_ref:image,image_kind:uploaded?'uploaded':'builtin'})
        if(!target)t.goals.push(g)
      }
    }else if(resource==='learning'&&!target){
      allowed(!parent)
      const item=clean(input.item,80)
      if(!/^(lesson-[0-9]+|[a-z]+)$/.test(item))bad(400,'学习项目无效')
      const r=t.learning_progress.find(r=>r.child_user_id===actor&&r.course_item_id===item)
      const progress={status:'completed',completed_at:r?.completed_at??at,updated_at:at}
      if(r)Object.assign(r,progress)
      else t.learning_progress.push({family_id,child_user_id:actor,course_item_id:item,attempts:1,...progress})
    }else if((resource==='jobs'||resource==='deposits')&&(!target||action==='cancel')){
      allowed(!parent)
      const rows=resource==='jobs'?t.job_requests:t.deposit_requests
      if(target){
        const r=find(rows,id)
        own(r)
        check(r.status==='pending')
        Object.assign(r,review,{status:'cancelled'})
      }else{
        const cents=amount(input.amount)
        rows.push({...base,id,child_user_id:actor,status:'pending',...resource==='jobs'?
          {title:clean(input.title,160),expected_reward_cents:cents}:{reason:clean(input.reason),amount_cents:cents}})
      }
    }else bad(404,'未知操作')
    return {ok:true,id}
  }
  const result=await write()
  t.idempotency_keys.push({...base,actor_user_id:actor,idempotency_key:key,request_hash,response_json:JSON.stringify(result)})
  t.audit_events.push({id:uuid(),family_id,actor_user_id:actor,action:path,entity_type:path.split('/')[2],
    entity_id:result.id??path.split('/')[3]??actor,occurred_at:at})
  if(familyDay(f.timezone)!==today)bad(409,'日期已变化，请重试')
  const rollback=path==='/api/children'?await createChildPin(family_id,result.id,input.pin):undefined
  try{await save()}catch(error){
    if(rollback)await rollback()
    throw error
  }
  return result
}

function dimensions(bytes:Uint8Array,type:string){
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  const tag=(i:number)=>String.fromCharCode(...bytes.slice(i,i+4))
  if(type==='image/png'&&bytes.length>=33&&v.getUint32(0)===0x89504e47&&v.getUint32(4)===0x0d0a1a0a&&tag(12)==='IHDR')
    return [v.getUint32(16),v.getUint32(20)]
  if(type==='image/webp'&&bytes.length>=30&&tag(0)==='RIFF'&&tag(8)==='WEBP'){
    if(tag(12)==='VP8X')return [1+(v.getUint32(24,true)&0xffffff),1+(v.getUint32(26,true)>>>8)]
    if(tag(12)==='VP8L'&&bytes[20]===47)return [1+(v.getUint16(21,true)&16383),1+((v.getUint32(21,true)>>>14)&16383)]
    if(tag(12)==='VP8 '&&v.getUint16(23)===0x9d01&&bytes[25]===42)return [v.getUint16(26,true)&16383,v.getUint16(28,true)&16383]
  }
  if(type==='image/jpeg'&&bytes[0]===255&&bytes[1]===216){
    for(let i=2;i+8<bytes.length&&bytes[i]===255;){
      const marker=bytes[i+1],length=v.getUint16(i+2)
      if(length<2||i+2+length>bytes.length||marker===218)break
      if([192,193,194,195].includes(marker))return [v.getUint16(i+7),v.getUint16(i+5)]
      i+=2+length
    }
  }
  bad(400,'请选择有效的 PNG、JPEG 或 WebP 图片')
}
export function storeImage(file:File,token:string){
  return serial(async()=>{
    const {snapshot,u,save}=await context(token)
    allowed(u.role==='child')
    if(file.size>5242880)bad(400,'图片最大 5 MB')
    const bytes=new Uint8Array(await file.arrayBuffer())
    if(bytes.length>5242880)bad(400,'图片最大 5 MB')
    const [width,height]=dimensions(bytes,file.type)
    if(!width||!height||width>4096||height>4096)bad(400,'图片尺寸应在 1 至 4096 像素之间')
    const id=uuid()
    let binary=''
    for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192))
    snapshot.images[id]=btoa(binary)
    snapshot.tables.uploaded_assets.push({family_id:snapshot.familyId,id,owner_user_id:u.id,mime_type:file.type,
      byte_size:bytes.length,width,height,created_at:new Date().toISOString()})
    await save()
    return id
  })
}
export async function loadImage(id:string,token:string){
  const {snapshot,u}=await context(token)
  const asset=find(snapshot.tables.uploaded_assets,id)
  allowed(u.role==='parent'||asset.owner_user_id===u.id)
  return 'data:'+asset.mime_type+';base64,'+snapshot.images[id]
}
