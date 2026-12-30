import {Storage} from 'nsh'
import {requiredLabs} from './exam'
import {test,expect,open} from 'nsh/test'
import {api,ApiError,uploadWishImage,readWishImage,type ApiOptions,type Book} from './api'
import {commitFamily,readFamily,revision} from './localDb'
import {emptyFamily,familyDay,shift} from './snapshot'
import {setupLocalPins,unlock,lookupAccount} from './localIdentity'

async function denied(action:Promise<unknown>,status:number){
  let code=0
  try{await action}catch(error){if(error instanceof ApiError)code=error.status;else throw error}
  expect(code).toBe(status)
}
const post=(token:string,path:string,body:ApiOptions['body']={},key=crypto.randomUUID())=>
  api<any>('/api/'+path,{method:'POST',token,key,body})

async function reopen(){
  const storage:Record<string,string>={}
  for(const key of await Storage.keys())storage[key]=(await Storage.getItem(key))!
  await open('./App.tsx',{platform:'ios',storage})
}

test('offline family: settlement, approvals, holds, reversal, persistence and PIN limits',async()=>{
  await open('./App.tsx',{platform:'ios'})
  const original=globalThis.fetch
  let calls=0
  globalThis.fetch=async()=>{calls++;throw new Error('offline')}
  try{
    const f=crypto.randomUUID(),zone='+14:00'
    await commitFamily(f,0,emptyFamily(f,'p','家长',zone))
    await setupLocalPins('Test'+f,f,'p',{p:'123456'})
    expect((await lookupAccount('test'+f))?.familyId).toBe(f)
    const p=await unlock(f,'p','123456')
    const {id}=await post(p,'children',{displayName:'Child',pin:'654321',guardianPrivacyVersion:'v1'})
    const c=await unlock(f,id,'654321'),path='children/'+id+'/'
    await denied(post(c,path+'deposits',{amount:100,title:'Cash'}),403)
    await denied(api('/api/parent/dashboard',{token:c}),403)
    await denied(api('/api/book',{token:'expired'}),401)
    await denied(api('/api/unknown',{token:p}),404)
    await post(p,path+'deposits',{amount:100,title:'Cash'})
    const task=await post(p,path+'tasks',{title:'Read a book',reward:5,category:'study'})
    await post(c,'tasks/'+task.id+'/submit')
    const approve='tasks/'+task.id+'/approve'
    await denied(post(c,approve),403)
    await Promise.all([post(p,approve,{},'approve'),post(p,approve,{},'approve')])
    await denied(post(p,approve),409)
    expect((await post(c,'child/forecast',{days:2})).balanceCents).toBe(10503)
    expect((await post(c,'child/forecast',{days:2})).principalCents).toBe(10003)
    const rev=await revision(f),s=(await readFamily(f))!
    s.tables.families[0].last_interest_date=shift(familyDay(zone),-3)
    await commitFamily(f,rev,s)
    const account=async()=> (await api<any>('/api/child/account',{token:c})).account
    const settled=await account()
    expect(settled.principalCents).toBe(10003)
    expect(settled.earningsCents).toBe(500)
    expect(settled.remainder).toBe(0.707851)
    const hold=await post(c,path+'withdrawals',{amount:12.34,reason:'Pocket money'})
    expect((await account()).heldCents).toBe(1234)
    await denied(post(p,path+'spend',{amount:100,title:'Over'}),409)
    await post(c,'withdrawals/'+hold.id+'/cancel')
    expect((await account()).heldCents).toBe(0)
    await post(p,path+'spend',{amount:1,title:'Pencil'})
    const book=()=>api<Book>('/api/book',{token:c})
    const pencil=(await book()).ledger.find(e=>e.title==='Pencil')!
    await post(p,'ledger/'+pencil.id+'/reverse')
    await denied(post(p,'ledger/'+pencil.id+'/reverse'),409)
    expect((await account()).balanceCents).toBe(10503)
    await post(c,'book/learning',{item:'lesson-1'})
    const data='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
    const file={type:'image/png',arrayBuffer:async()=>Uint8Array.from(atob(data),x=>x.charCodeAt(0)).buffer} as File
    const img=await uploadWishImage(file,c)
    await post(c,'book/goals',{title:'New book',amount:1.25,image:img,imageKind:'uploaded'})
    await post(c,'auth/logout')
    await denied(book(),401)
    await reopen()
    const again=await unlock(f,id,'654321')
    expect(await readWishImage(img,again)).toBe('data:image/png;base64,'+data)
    expect((await api<Book>('/api/book',{token:again})).progress[0].item).toBe('lesson-1')
    expect((await readFamily(f))!.tables.daily_accruals.length).toBe(2)
    for(let i=0;i<5;i++)await denied(unlock(f,id,'000000'),401)
    await reopen()
    await setupLocalPins('Test'+f,f,'p',{})
    await denied(unlock(f,id,'654321'),429)
    expect(calls).toBe(0)
  }finally{globalThis.fetch=original}
})

test('Worker cash, transfer, withdrawal and reward vectors on Android',async()=>{
  await open('./App.tsx',{platform:'android'})
  const original=globalThis.fetch
  let calls=0
  globalThis.fetch=async()=>{calls++;throw new Error('offline')}
  try{
    const f='vectors',s=emptyFamily(f,'p','家长','UTC')
    s.tables.families[0].default_annual_rate_ppm=0
    await commitFamily(f,0,s)
    await setupLocalPins(f,f,'p',{p:'132465'})
    const p=await unlock(f,'p','132465')
    const child={displayName:'Child',pin:'654321',guardianPrivacyVersion:'v1'}
    const {id}=await post(p,'children',child,'create')
    expect((await post(p,'children',child,'create')).id).toBe(id)
    await denied(post(p,'children',{...child,pin:'543210'},'create'),409)
    const c=await unlock(f,id,child.pin),path='children/'+id+'/'
    const account=async()=> (await api<any>('/api/child/account',{token:c})).account
    await post(p,path+'deposits',{amount:100,title:'Opening'})
    const reward=async(amount:number)=>{
      const task=await post(p,path+'tasks',{title:'Read a book',reward:amount,category:'study'})
      await post(c,'tasks/'+task.id+'/submit')
      await post(p,'tasks/'+task.id+'/approve')
    }
    await reward(20)
    for(let i=0;i<2;i++)await post(p,path+'deposits',{amount:100.25,title:'Cash received'},'deposit-1')
    await denied(post(p,path+'deposits',{amount:100,title:'Cash received'},'deposit-1'),409)
    const deposit=await post(c,'book/deposits',{amount:2.5,reason:'Save cash'})
    for(let i=0;i<2;i++)await post(p,'deposits/'+deposit.id+'/approve',{},'deposit-request-approve')
    expect((await account()).principalCents).toBe(20275)
    for(let i=0;i<2;i++)await post(c,path+'transfers',{amount:3},'transfer-1')
    await denied(post(c,path+'transfers',{amount:17.01}),409)
    const hold=(amount:number)=>post(c,path+'withdrawals',{amount,reason:'Pocket money'})
    await denied(hold(250.26),409)
    await post(p,'withdrawals/'+(await hold(50)).id+'/reject')
    const first=await hold(50),second=await hold(30)
    for(let i=0;i<2;i++)await post(p,'withdrawals/'+first.id+'/approve',{},'approve-1')
    const paid=await account()
    expect([paid.principalCents,paid.earningsCents,paid.heldCents,paid.spentCents].join()).toBe('17275,0,3000,5000')
    await post(p,'withdrawals/'+second.id+'/reject')
    const pending=await hold(12.34)
    expect((await account()).availableCents).toBe(16041)
    await reward(5)
    await post(p,'withdrawals/'+pending.id+'/reject')
    expect((await account()).availableCents).toBe(17775)
    const goal=await post(c,'book/goals',{title:'New book',amount:1.25,image:'books'})
    const wish=await post(c,path+'withdrawals',{goalId:goal.id})
    await denied(post(c,'book/goals/'+goal.id+'/archive'),409)
    await post(p,'withdrawals/'+wish.id+'/approve')
    expect((await api<Book>('/api/book',{token:c})).goals[0].status).toBe('redeemed')
    const template={title:'Read ten pages',category:'study',reward:4}
    await post(p,'book/templates',template)
    const dispatch=(children:string[])=>post(p,'tasks/dispatch',{...template,children:JSON.stringify(children)})
    await denied(dispatch([id,'missing']),404)
    expect((await dispatch([id,id])).ids.length).toBe(1)
    const job=await post(c,'book/jobs',{title:'Wash dishes',amount:3})
    await post(p,'jobs/'+job.id+'/approve')
    expect((await api<Book>('/api/book',{token:c})).templates.length).toBe(0)
    for(const item of requiredLabs)await post(c,'book/learning',{item})
    const answers=[1,0,2,1,2,0,1,2,0,1,0,2,1,0,2,0,1,2,1,0]
    expect((await post(c,'exam/submit',{answers})).score).toBe(100)
    const claim=await post(c,'exam/claim')
    await denied(post(c,'exam/claim'),409)
    expect((await post(p,'tasks/'+claim.taskId+'/approve')).rewardCents).toBe(50000)
    const raw=JSON.stringify(await readFamily(f))
    expect(/pin_hash|pin_salt|"654321"|"132465"|local:/.test(raw)).toBe(false)
    expect(calls).toBe(0)
  }finally{globalThis.fetch=original}
})

test('restored credentials, family isolation, scheduled rate and atomic write failure',async()=>{
  await open('./App.tsx',{platform:'ios'})
  const original=globalThis.fetch
  let calls=0
  globalThis.fetch=async()=>{calls++;throw new Error('offline')}
  try{
    const f='alpha'
    for(const family of [f,'beta']){
      const s=emptyFamily(family,'p','家长','UTC')
      await commitFamily(family,0,s)
      await denied(setupLocalPins(family,family,'other',{p:'111111'}),403)
      await setupLocalPins(family,family,'p',{p:family===f?'111111':'222222'})
    }
    await denied(unlock('beta','p','111111'),401)
    const p=await unlock(f,'p','111111'),other=await unlock('beta','p','222222')
    const {id}=await post(p,'children',{displayName:'A',pin:'123123',guardianPrivacyVersion:'v1'})
    const {id:second}=await post(p,'children',{displayName:'B',pin:'321321',guardianPrivacyVersion:'v1'})
    const c=await unlock(f,id,'123123'),path='children/'+id+'/'
    await denied(post(c,'children/'+second+'/transfers',{amount:3}),403)
    await denied(post(other,path+'deposits',{amount:100,title:'Cash'}),404)
    await denied(post(c,'book/settings/'+id+'/rate',{ppm:0}),403)
    await denied(post(c,'auth/pin',{oldPin:'123123',newPin:123456}),400)
    const stale=await unlock(f,id,'123123')
    await denied(post(c,'auth/pin',{oldPin:'000000',newPin:'321123'}),400)
    await post(c,'auth/pin',{oldPin:'123123',newPin:'321123'})
    await denied(api('/api/book',{token:stale}),401)
    await denied(unlock(f,id,'123123'),401)
    await unlock(f,id,'321123')
    const before=await revision(f),write=Storage.setItem
    let failure=''
    Storage.setItem=async()=>{throw new Error('quota')}
    try{await post(p,path+'deposits',{amount:100,title:'Cash'},'retry')}
    catch(e){failure=(e as Error).message}finally{Storage.setItem=write}
    expect(failure).toBe('quota')
    expect(await revision(f)).toBe(before)
    await post(p,path+'deposits',{amount:100,title:'Cash'},'retry')
    await post(p,'book/settings/'+id+'/rate',{ppm:0})
    expect((await post(c,'child/forecast',{days:30})).balanceCents).toBe(10001)
    const s=(await readFamily(f))!
    s.tables.families[0].last_interest_date=shift(familyDay('UTC'),-3)
    await commitFamily(f,await revision(f),s)
    const held=await post(c,path+'withdrawals',{amount:30,reason:'Hold'})
    const b=await api<Book>('/api/book',{token:c})
    const deposit=b.ledger.find(e=>e.kind==='deposit')!
    await denied(post(p,'ledger/'+deposit.id+'/reverse'),409)
    await denied(post(p,'ledger/'+b.ledger.find(e=>e.kind==='interest')!.id+'/reverse'),409)
    await post(p,'withdrawals/'+held.id+'/reject')
    await post(p,'ledger/'+deposit.id+'/reverse')
    const a=(await api<any>('/api/child/account',{token:c})).account
    expect([a.principalCents,a.earningsCents,a.annualRatePpm,a.remainder].join()).toBe('1,0,0,0.853833')
    await setupLocalPins(f,f,'p',{p:'222222'})
    await denied(api('/api/book',{token:p}),401)
    await unlock(f,'p','111111')
    expect(calls).toBe(0)
  }finally{globalThis.fetch=original}
})
