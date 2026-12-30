const $ = s => document.querySelector(s)
const main = $('main'), dialog = $('dialog')
const icons = {
  learn:'M12 6Q8 3 3 4v15q5-1 9 2 4-3 9-2V4q-5-1-9 2zm0 0v15M6 8l3 1m-3 4 3 1m6-5 3-1m-3 6 3-1',
  home:'M3 10 12 3l9 7v9a2 2 0 0 1-2 2h-4v-7H9v7H5a2 2 0 0 1-2-2z',
  tasks:'M9 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3M9 3h6v4H9zM8 14l3 3 5-6',
  wishes:'M4 11v10h16V11M3 7h18v4H3zM12 7v14M12 7C10-1 3 2 6 6q1 1 6 1C14-1 21 2 18 6q-1 1-6 1',
  ledger:'M20 7H6a2 2 0 0 1 0-4h11v4M4 5v13a2 2 0 0 0 2 2h14V7M20 11h-4a2.5 2.5 0 0 0 0 5h4',
  bell:'M5 10a7 7 0 1 1 14 0q0 4 2 6v1H3v-1q2-2 2-6M10 20q2 3 4 0',
  switch:'M3 7h17l-4-4M21 17H4l4 4',next:'m9 6 6 6-6 6',down:'m6 9 6 6 6-6',
  calendar:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M7 3v4M17 3v4M3 11h18',
  plus:'M12 4v16M4 12h16',out:'M5 19 19 5M6 5h13v13',in:'M19 5 5 19M18 19H5V6',
  eye:'M2 12Q12-4 22 12 12 28 2 12z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  hide:'M2 2l20 20M4 9l-2 3q6 9 14 7M8 5q8-3 14 7l-2 3',
  check:'m5 12 5 5L20 6',x:'M6 6l12 12M6 18 18 6',up:'M2 18l7-7 4 4 8-9M15 6h6v6',
  lock:'M7 10V7a5 5 0 0 1 10 0v3M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2M12 14v3',
  camera:'M4 6h3l2-3h6l2 3h3q2 0 2 2v11q0 2-2 2H4q-2 0-2-2V8q0-2 2-2M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  photo:'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2M3 18l6-6 4 4 3-3 5 5M16 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  family:'M15 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 21q0-7 8-7t8 7M18 4q5 4 0 8M20 15q3 2 3 5'
}
const icon = name => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]}"/></svg>`
const art = (name,cls='') => name.startsWith("data:image/jpeg;base64,")?`<img src="${name}" class="${cls} photo" alt="">`:`<img src="assets/${name}.webp" class="${cls}" alt="">`
const thumb = name => `<div class="thumb ${name.startsWith("data:image/jpeg;base64,")?"custom":name}">${art(name)}</div>`
const face = name => `<div class="avatar ${name}">${art(name)}</div>`
const esc = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const money = n => '¥' + (n/100).toFixed(2)
const short = n => money(n).replace(/\.00$/,'')
const action = (go,label,cls='primary') => `<button type="button" class="${cls}" data-go="${go}">${label}</button>`
const more = (go,label='查看全部') => action(go,label+icon('next'),'more')
const empty = s => `<p class="empty">${s}</p>`
const count = n => `<span class="count">${n}</span>`
const segment = (list,selected,cmd) => `<div class="segment">${list.map((s,i)=>action(cmd+':'+i,s,i===selected?'on':'')).join('')}</div>`
const levels = ['小管家','小蜜蜂','小能手','超级大富翁','家庭首富','至尊宝']
const types = {clean:'家务',books:'学习',ball:'运动',plant:'习惯',star:'其他'}
const avatars={mom:'妈妈',boy:'男孩',girl:'女孩',bear:'小熊',robot:'机器人',star:'星星',house:'小屋',pig:'小猪'}
const limits=[0,1,500_000,1_000_000,5_000_001,10_000_000]
const defaults=()=>[
  {title:'整理房间',img:'clean',reward:1000},{title:'阅读 30 分钟',img:'books',reward:500},
  {title:'练习跳绳',img:'ball',reward:600},{title:'给花浇水',img:'plant',reward:300}
]
const storageKey='richman-demo-v3'
const uid=()=>crypto.randomUUID()
const today=()=>new Date().toLocaleDateString('sv-SE')
let date=new Date(), adult, kids, config, households=[], storageWarning=''
function day(ago=0){
  const d=new Date(date)
  d.setDate(d.getDate()-ago)
  return d.toLocaleDateString('sv-SE')
}
const friendly=s=>s.slice(5).replace('-','/')
const time=()=>day()+' '+new Date().toTimeString().slice(0,5)
const demoPin=u=>u===adult?'123456':'000000'
async function pinHash(pin,salt){
  const bytes=new TextEncoder()
  const key=await crypto.subtle.importKey('raw',bytes.encode(pin),'PBKDF2',false,['deriveBits'])
  const hash=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',iterations:120000,salt:bytes.encode(salt)},key,256)
  return btoa(String.fromCharCode(...new Uint8Array(hash)))
}
async function setPin(u,pin){
  const salt=uid()
  const hash=await pinHash(pin,salt)
  Object.assign(u,{salt,hash,demo:false})
}
const matches=async(u,pin)=>u.demo?pin===demoPin(u):u.hash===await pinHash(pin,u.salt)
function child(name,avatar,balance){
  return {name,avatar,base:balance,earned:0,spent:0,rate:config.rate,carry:0,ledger:[],requests:[],tasks:[],goals:[]}
}
function makeFamily(profile){
  adult=profile||{name:'妈妈',avatar:'mom',demo:true}
  config={rate:7,last:today(),templates:defaults()}
  date=new Date()
  kids=profile?[]:demo()
  return {adult,config,kids}
}
function activate(f){
  ;({adult,config,kids}=f)
  selected=0
  date=new Date(config.last+'T12:00:00')
  settleUntil(today())
}
function save(){
  try{
    localStorage.setItem(storageKey,JSON.stringify({households,current:households.findIndex(f=>f.adult===adult)}))
    storageWarning=''
  }catch{storageWarning='浏览器存储不可用或已满。本次修改仅在当前页面有效，请导出备份。'}
}
function load(){
  try{
    const raw=localStorage.getItem(storageKey)
    if(raw){
      const data=JSON.parse(raw)
      if(!data.households.every(validFamily)||!data.households[data.current])throw Error()
      households=data.households
      const before=households[data.current].config.last
      activate(households[data.current])
      if(config.last!==before)save()
      return
    }
  }catch{storageWarning='本地数据读取失败，已打开演示家庭。'}
  households=[makeFamily()]
}
function validFamily(f){
  const cents=n=>Number.isSafeInteger(n)&&n>=0
  const text=v=>typeof v==='string'&&v.trim().length>0
  const person=u=>text(u.name)&&Object.hasOwn(avatars,u.avatar)&&(u.demo===true||text(u.salt)&&text(u.hash))
  const rate=n=>Number.isFinite(n)&&n>=0&&n<=100
  const picture=v=>text(v)&&(/^[a-z]+$/.test(v)||/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(v))
  const task=t=>text(t.title)&&Object.hasOwn(types,t.img)&&cents(t.reward)&&t.reward>0
  const cfg=f.config
  if(!person(f.adult)||!rate(cfg.rate)||!/^20\d\d-\d\d-\d\d$/.test(cfg.last)||new Date(cfg.last).toISOString().slice(0,10)!==cfg.last||!cfg.templates.every(task))return false
  return f.kids.every(c=>person(c)&&[c.base,c.earned,c.spent].every(cents)&&rate(c.rate)&&Number.isFinite(c.carry)&&c.carry>=0&&c.carry<1&&
    c.tasks.every(t=>task(t)&&[0,1,2,3].includes(t.state))&&
    new Set(c.goals.map(g=>g.id)).size===c.goals.length&&c.goals.every(g=>text(g.title)&&text(g.id)&&picture(g.img)&&cents(g.cost)&&g.cost>0)&&
    c.requests.every(r=>text(r.title)&&Object.hasOwn(requestNames,r.kind)&&cents(r.amount)&&r.amount>0&&(!r.img||picture(r.img))&&
      (!r.goal||r.status||c.goals.some(g=>g.id===r.goal&&g.cost===r.amount)))&&available(c)>=0&&
    c.ledger.every(l=>text(l.title)&&text(l.day)&&picture(l.img)&&Number.isSafeInteger(l.amount))&&
    c.ledger.reduce((n,l)=>n+l.amount,0)===total(c)&&c.ledger.reduce((n,l)=>n-Math.min(l.amount,0),0)===c.spent)
}
function yieldFor(c,base=c.base){
  return base*Math.expm1(Math.log1p(c.rate/100)/365)+c.carry
}
function creditInterest(c){
  const exact=yieldFor(c), paid=Math.floor(exact)
  c.carry=exact-paid
  c.base+=paid
  return paid
}
function transfer(c,amount,auto=false){
  c.base+=amount
  c.earned-=amount
  c.ledger.unshift({day:day(),clock:auto?'00:00':time().slice(-5),title:auto?'收益自动转本金':'收益转本金',amount:0,transfer:amount,img:'wallet'})
}
function settleUntil(target){
  while(config.last<target){
    date.setDate(date.getDate()+1)
    config.last=day()
    for(const c of kids){
      const paid=creditInterest(c)
      if(paid){
        c.ledger.unshift({day:day(),clock:'00:00',title:'每日利息',amount:paid,interest:true,img:'wallet'})
      }
      if(c.earned>0)transfer(c,c.earned,true)
    }
  }
}
function refreshDay(){
  if(config.last>=today())return
  settleUntil(today())
  save()
  if(page!=='locked')render()
}
function demo(){
  const a = child('乐乐','boy',30000), b = child('小满','girl',13500)
  a.goals = [{title:'无线耳机',cost:50000,img:'phones'},{title:'拍立得相机',cost:68000,img:'camera'},{title:'我的第一块滑板',cost:32000,img:'skate'}]
  a.tasks = [
    {title:'打扫自己的房间',img:'clean',reward:1000,state:0},
    {title:'阅读 30 分钟',img:'books',reward:500,state:0},
    {title:'篮球练习 20 分钟',img:'ball',reward:800,state:1},
    {title:'给阳台的花浇水',img:'plant',reward:300,state:2}
  ]
  const records = [
    ['家长存入',21000,'wallet',9],['整理书架',1200,'books',7],['完成阅读计划',2500,'books',6],
    ['家长存入',9000,'wallet',5],['购买文具',-1800,'gift',4],['连续运动打卡',3000,'ball',3],
    ['购买图书',-1300,'books',2],['周末大扫除',2944,'clean',1],['每日利息',6,'wallet',0],['给阳台的花浇水',300,'plant',0]
  ]
  a.base+=6
  a.earned=6844
  a.spent=3100
  a.ledger=records.map(([title,amount,img,ago])=>({title,amount,img,day:day(ago),deposit:title==='家长存入',interest:title==='每日利息'})).reverse()
  b.ledger=[{title:'家长存入',amount:13500,day:day(3),img:'wallet',deposit:true}]
  b.goals=[{title:'拍立得相机',cost:68000,img:'camera'}]
  b.tasks=[{title:'整理书桌',img:'clean',reward:500,state:0}]
  for(const user of [a,b]){
    user.demo=true
    for(const goal of user.goals)goal.id=uid()
  }
  return [a,b]
}
let inbox=0, period=0, taskFilter=0, origin=0, queue=0, selected=0, parent=false, page='locked', filter=0, trend=0, goalIndex=0, hidden=false
const kid=()=>kids[selected]
const total=c=>c.base+c.earned
const frozen=c=>c.requests.reduce((s,r)=>s+(r.kind==='withdraw'&&!r.status?r.amount:0),0)
const available=c=>total(c)-frozen(c)
const income=c=>c.ledger.reduce((s,l)=>s+(l.amount>0&&!l.deposit?l.amount:0),0)
const level=c=>levels[limits.filter(n=>n<=total(c)).length-1]
const todo=c=>c.tasks.filter(t=>t.state===1).length+c.requests.filter(r=>!r.status).length
const allTodo=()=>kids.reduce((n,c)=>n+todo(c),0)
function banner(c){
  const today=dailyIncome(c,0)
  const note=frozen(c)?'可用 '+money(available(c))+' · 预扣 '+short(frozen(c)):'今日收入　+'+money(today)
  return `<section class="hero">
    ${art('pig','pig')}
    <div><div class="flex hero-label">我的余额<button data-go="hide" aria-label="切换余额显示">${icon(hidden?'hide':'eye')}</button><span class="rate">年利率 ${c.rate}%</span></div>
    <div class="amount"><small>¥</small>${hidden?'••••':money(total(c)).slice(1)}</div>
    <div class="flex balanceNote">${hidden?'金额已隐藏':esc(note)}</div></div>
    <div class="actions">${action('deposit',icon('plus')+'存入','')}${action('withdraw',icon('out')+'支取','')}</div>
  </section>`
}
function dream(c,g,i,home){
  const pct=g.done?100:Math.min(100,Math.floor(total(c)*1000/g.cost)/10)
  const saved=g.done?g.cost:Math.min(total(c),g.cost)
  const request=c.requests.find(r=>r.goal===g.id&&!r.status)
  let right=home?more('wishes'):action('redeem:'+i,'申请兑换','primary')
  if(!home && (request||available(c)<g.cost||g.done)) right=`<span class="sub">${g.done?'已兑换':request?'待家长给钱':pct===100?'可用余额不足':'积攒中'}</span>`
  return `<section class="dream tone${i%4} ${home?'':'goal-card'}">
    <div class="title"><h2>${home?'我的心愿':esc(g.title)}</h2>${right}</div>
    ${art(g.img,'wishart')}
    ${!home&&!request&&!g.done?'<div class="goal-tools">'+action('editgoal:'+i,'编辑','more')+action('deletegoal:'+i,'删除','more')+'</div>':''}
    <div class="wishbody">${home?`<h3>${esc(g.title)}</h3>`:''}<p>${g.done?'已兑换':request?'待家长确认给钱':saved>=g.cost?'已达成目标！':'还差 <strong>'+money(g.cost-total(c))+'</strong>'}</p></div>
    <div><div class="between"><span><b class="number">${money(saved)}</b> / ${short(g.cost)}</span><b class="percent number">${pct}%</b></div>
    <div class="progress"><i style="width:${pct}%"></i></div>
    ${home?'<div class="dots">'+c.goals.map((goal,j)=>`<button aria-label="${esc(goal.title)}" class="${j===i?'on':''}" data-go="goal:${j}"></button>`).join('')+'</div>':''}</div>
  </section>`
}
function dailyIncome(c,i){
  return c.ledger.reduce((sum,l)=>sum+(l.day===day(i)&&!l.deposit&&l.amount>0?l.amount:0),0)
}
function chart(c){
  const daily=trend===0, cumulative=trend===2
  const sum=daily?dailyIncome(c,0):cumulative?income(c):total(c)
  let value=sum
  const vals=Array.from({length:7},(_,i)=>{
    if(daily)return dailyIncome(c,i)
    const current=value
    for(const l of c.ledger) if(l.day===day(i)&&(!cumulative||(l.amount>0&&!l.deposit))) value-=l.amount
    return current
  }).reverse()
  const max=Math.max(...vals), min=daily?0:Math.min(...vals)
  const step=Math.max(100,Math.ceil((max-min)/300)*100)
  const floor=Math.max(0,Math.floor(min/step)*step)
  const coords=vals.map((v,i)=>[36+i*59,161-((v-floor)/(4*step))*150])
  let d='M'+coords[0]
  coords.slice(1).forEach(([x,y],i)=>{const mid=x-29.5; d+=' C'+mid+' '+coords[i][1]+' '+mid+' '+y+' '+x+' '+y})
  const change=daily?vals.reduce((a,b)=>a+b,0):sum-value
  const tabs=['每日收入','余额','累计收入']
  const bars=coords.map(([x,y],i)=>`<rect x="${x-11}" y="${Math.min(y,158)}" width="22" height="${Math.max(3,161-y)}" fill="${i===6?'#7352e6':'#b5a6ff'}" rx="6"><title>${day(6-i)} · ${money(vals[i])}</title></rect>
    <text x="${x}" y="${y-7}" text-anchor="middle">${vals[i]/100}</text>`).join('')
  return `<section class="card history">
    <div class="title wrap"><h2>财富走势</h2>${segment(tabs,trend,'trend')}</div>
    <div class="flex charthead wrap">${daily?'<span class="sub">今日</span>':''}<strong class="number">${money(sum)}</strong>
    <span class="up">${change>=0?icon('up'):''}近 7 天 ${change>=0?'+':'−'}${short(Math.abs(change))}</span></div>
    <div class="chart"><svg viewBox="-4 -8 418 204" role="img" aria-label="近七天${tabs[trend]}走势">
      <defs><linearGradient id="shade" x2="0" y2="1"><stop stop-color="#9d8aff" stop-opacity=".32"/><stop offset="1" stop-color="#a597ff" stop-opacity=".02"/></linearGradient></defs>
      ${Array.from({length:5},(_,i)=>`<text x="0" y="${165-i*37.5}">${(floor+i*step)/100}</text><path d="M36 ${161-i*37.5}h354" stroke="#e5e6f2" stroke-dasharray="4 4"/>`).join('')}
      ${daily?bars:`<path d="${d} L390 161 H36 Z" fill="url(#shade)"/><path d="${d}" stroke="#8a72f3" stroke-width="3.5" fill="none" stroke-linecap="round"/>`}
      ${coords.map(([x,y],i)=>`<text x="${x}" y="188" text-anchor="middle">${i===6?'今天':friendly(day(6-i))}</text>${daily?'':`<circle cx="${x}" cy="${y}" r="${i===6?5:3.8}" fill="white" stroke="#866cf5" stroke-width="2.6"><title>${day(6-i)} · ${money(vals[i])}</title></circle>`}`).join('')}
    </svg></div>
  </section>`
}
function tasks(c,home=false){
  const list=c.tasks.map((t,i)=>{
    if(home?t.state>1:filter&&filter!==t.state+1)return ''
    const state=[action('submit:'+i,'去完成','secondary'),'<span class="muted">待验收</span>','<span class="done">'+icon('check')+'已完成</span>','<span class="sub">已撤销</span>'][t.state]
    return `<div class="row">${thumb(t.img)}<div class="desc"><h3>${esc(t.title)}</h3>
      <p>${types[t.img]} · ${t.self?'自己发起':'家长发布'}</p>${reason(t)}</div>
      <b class="reward">${t.state===3?'':'+'}${short(t.reward)}</b><div class="status">${state}</div></div>`
  }).filter(Boolean)
  const top=home?`<div class="title"><h2>我的任务${count(list.length)}</h2>${more('tasks')}</div>`:segment(['全部','进行中','待验收','已完成','已撤销'],filter,'filter')
  return `<section class="card tasks">${top}${(home?list.slice(0,3):list).join('')||empty(home?'今天的任务都完成了':'暂无任务')}</section>`
}
const reason=t=>t.reason?'<p class="reason">'+esc(t.state===0?'重做 · '+t.reason:t.reason)+'</p>':''
function records(c){
  const entries=c.ledger.filter(l=>(!period||l.day>=day(period===1?6:29))&&
    [true,l.amount>0&&!l.deposit,l.amount<0,l.deposit,l.transfer,l.interest][filter])
  return `<section class="card records"><div class="title wrap"><h2>收支明细</h2>${segment(['全部时间','7 天','30 天'],period,'period')}</div>
  <div class="categories flow">${['全部','收入','支出','存入','转本金','利息'].map((s,i)=>action('filter:'+i,s,filter===i?'chosen':'')).join('')}</div>
  ${entries.map(l=>`<div class="row">${thumb(l.img)}<div class="desc"><h3>${esc(l.title)}</h3><p>${esc(l.day)} ${esc(l.clock||'')} · ${l.transfer?'内部划转':l.deposit?'存入':l.interest?'利息':l.amount>0?'奖励':'支出'}</p></div>
  <b class="number ${l.amount>0?'green':''}">${l.transfer?'↔ '+money(l.transfer):(l.amount>0?'+':'−')+money(Math.abs(l.amount))}</b></div>`).join('')||empty('所选范围暂无记录')}</section>`
}
function metrics(c){
  return `<section class="card"><div class="title"><h2>${parent?esc(c.name)+'的账户':'账户详情'}</h2>${action('requests','申请记录','more')}</div>
  ${parent?'':action('forecast',art('plant')+'<span>未来能攒多少钱？</span><b>算一算</b>'+icon('next'),'forecast-link wide')}
  <div class="cols metrics spaced">${[['总余额',total(c)],['可用余额',available(c)],['本金',c.base],['收益',c.earned],['预扣中',frozen(c)],['累计支出',c.spent]].map(([k,v])=>`<div class="metric"><span class="sub">${k}</span><b>${money(v)}</b></div>`).join('')}</div>
  <div class="interest"><div class="between wrap"><b>年利率 ${c.rate}%</b>${parent?action('rate:'+selected,'调整利率','more'):action('transfer','收益转本金','more')}</div>
  <p>明日预计入账 <b>${money(Math.floor(yieldFor(c)))}</b> · 不足一分继续累计</p>
  <p>每天先按本金计息，再将收益自动转为本金。预扣中的本金继续计息。</p></div>
  <div class="flex gap mt">${action('deposit',parent?'存入':'申请存入')}${action('withdraw',parent?'记支出':'申请支取','secondary')}</div></section>`
}
function growth(c){
  const rank=levels.indexOf(level(c))
  return `<section class="card growth"><div class="flex gap">${thumb('trophy')}<div class="desc"><h2>${level(c)}</h2>
  <p>${rank===levels.length-1?'已达到最高称号':'再攒 '+money(limits[rank+1]-total(c))+' 升级为'+levels[rank+1]}</p></div></div>
  ${levels.map((s,i)=>`<div class="step ${rank===i?'current':''}"><span>${rank>=i?icon('check'):i+1}</span>${s}<b>${short(limits[i])}</b></div>`).join('')}</section>`
}
const requestNames={deposit:'存入',withdraw:'支取',job:'找工作'}
function decision(t,j,i,task){
  const id=(task?'task':'req')+':'+j+':'+i
  const btn=t.kind==='withdraw'?'已给钱，确认扣账':task?'验收发奖':'同意'
  return action('reject:'+id,task?'打回':'拒绝','danger')+action('accept:'+id,btn)
}
function approvals(single=false){
  const rows=[]
  kids.forEach((c,j)=>{
    if(single&&selected!==j)return
    function add(t,i,task){
      if(!single&&inbox&&inbox!==(task?2:1))return
      const label=task?'任务验收':requestNames[t.kind]+'申请'
      rows.push(`<div class="row wrap approval">${thumb(t.img||'wallet')}<div class="desc"><h3>${esc(t.title)}</h3><p>${esc(c.name)} · ${label} · ${money(task?t.reward:t.amount)}</p></div>
      <div class="flex gap">${decision(t,j,i,task)}</div></div>`)
    }
    c.requests.forEach((r,i)=>{if(!r.status)add(r,i,false)})
    c.tasks.forEach((t,i)=>{if(t.state===1)add(t,i,true)})
  })
  return `<section class="card"><div class="title wrap"><h2>待我处理${count(rows.length)}</h2>${page==='tasks'?segment(['全部','申请','验收'],inbox,'inbox'):''}</div>${rows.join('')||empty('全部处理完了')}</section>`
}
function manageTasks(single=false){
  const rows=[]
  kids.forEach((c,j)=>{
    if(single&&selected!==j)return
    c.tasks.forEach((t,i)=>{
      if((origin&&origin!==(t.self?2:1))||(taskFilter&&taskFilter!==t.state+1))return
      rows.push(`<div class="row wrap approval">${thumb(t.img)}<div class="desc"><h3>${esc(t.title)} <b class="reward">${short(t.reward)}</b></h3>
      <p>${esc(c.name)} · ${t.self?'孩子自发':'家长发布'} · ${['进行中','待验收','已完成','已撤销'][t.state]}</p>${reason(t)}</div>
      ${t.state<2?`<div class="flex gap">${action('revoke:'+j+':'+i,'撤销','more')}${t.state===1?decision(t,j,i,true):''}</div>`:''}</div>`)
    })
  })
  return `<section class="card"><div class="title wrap"><h2>任务管理</h2>${segment(['全部','家长发布','孩子自发'],origin,'origin')}</div>
  <div class="categories flow">${['全部','进行中','待验收','已完成','已撤销'].map((s,i)=>action('taskFilter:'+i,s,taskFilter===i?'chosen':'')).join('')}</div>
  ${rows.join('')||empty('这里还没有任务')}</section>`
}
function parentHome(){
  const tasks=kids.flatMap(c=>c.tasks)
  const counts=[kids.flatMap(c=>c.requests).filter(r=>!r.status).length,tasks.filter(t=>t.state===1).length,tasks.filter(t=>t.state===0).length]
  return `<div class="grid top"><div class="stack">
    <section class="hero">${art('pig','pig')}<div><div class="hero-label">家庭总余额（元）</div><div class="amount"><small>¥</small>${money(kids.reduce((s,c)=>s+total(c),0)).slice(1)}</div><div>${kids.length} 个孩子 · ${allTodo()} 项待处理</div></div>
    <div class="actions">${kids.length?action('newtask',icon('plus')+'发任务',''):''}${action('newkid','添加孩子','')}</div></section>
    <div class="summary">${['待审批申请','待验收任务','进行中任务'].map((s,i)=>action('queue:'+i,'<span>'+s+'</span><b>'+counts[i]+'</b>','')).join('')}</div>
    ${approvals()}</div><div class="stack">${familyList()}${settingsPanel()}</div></div>`
}
function settingsPanel(){
  return `<section class="card"><div class="title"><h2>家庭设置</h2>${action('profile','家长资料','more')}</div>
    <div class="settings">${action('rates',art('plant')+'年利率 '+config.rate+'%','')}${action('templates',art('books')+'任务模板','')}${action('backup',art('house')+'数据管理','')}</div>
    <div class="between wrap"><span class="sub">已结息至 ${config.last}</span>${action('nextday','演示下一天'+icon('next'),'more')}</div></section>`
}
function familyList(){
 return `<section class="card"><div class="title"><h2>孩子账户${count(kids.length)}</h2>${action('newkid',icon('plus')+'添加','more')}</div>
 ${kids.map((c,i)=>{
   let v=total(c)
   const points=Array.from({length:7},(_,n)=>{
     const current=v
     c.ledger.filter(l=>l.day===day(n)).forEach(l=>v-=l.amount)
     return current
   }).reverse()
   const min=Math.min(...points),range=Math.max(...points)-min
   return `<div class="member">
    <button class="flex wide gap member-link" data-go="detail:${i}">${face(c.avatar)}<span class="desc"><b>${esc(c.name)}</b><small>${level(c)}</small></span>
    <svg viewBox="0 0 90 40" class="spark" aria-label="七天余额"><polyline stroke="#8872eb" stroke-width="3" stroke-linejoin="round" fill="none" points="${points.map((p,x)=>[x*15,35-30*(p-min)/(range||1)].join(',')).join(' ')}"/></svg>
    <b class="number">${money(total(c))}</b>${icon('next')}</button>
    <div class="progress"><i style="width:${100*c.base/(total(c)||1)}%"></i></div>
    <div class="between sub wrap"><span>本金 ${short(c.base)} · 收益 ${short(c.earned)}</span><span>年利率 ${c.rate}%</span></div>
    <div class="between wrap mt"><span class="sub">累计支出 ${short(c.spent)}</span><div class="flex gap">${action('quickin:'+i,'存入','more')}${action('quickout:'+i,'记支出','more')}${action('member:'+i,'管理','secondary')}</div></div></div>`
 }).join('')||empty('添加孩子，开始记录第一笔零花钱')}</section>`
}
function childPanel(c){
  if(!c)return familyList()
  return `<div class="grid top"><div class="stack">${metrics(c)}${chart(c)}${growth(c)}</div><div class="stack">${records(c)}</div></div>`
}
function detail(c){
  return `<div class="stack"><div class="flex gap wrap">${action('child:'+selected,'查看账本')}${action('newtask:'+selected,'给 TA 发任务','secondary')}${action('member:'+selected,'管理资料','secondary')}</div>
  <div class="grid top"><div class="stack">${metrics(c)}${chart(c)}${growth(c)}</div><div class="stack">${approvals(true)}${manageTasks(true)}
  <section class="card"><h2>心愿进度</h2>${c.goals.map(g=>`<div class="row">${thumb(g.img)}<div class="desc"><h3>${esc(g.title)}</h3><p>${g.done?'已兑换':short(total(c))+' / '+short(g.cost)}</p><div class="progress"><i style="width:${g.done?100:Math.min(total(c)*100/g.cost,100)}%"></i></div></div></div>`).join('')||empty('暂无心愿')}</section></div></div></div>`
}
function render(){
  const locked=page==='locked'
  document.body.classList.toggle('locked',locked)
  $('.brand').disabled=locked
  if(locked){parent=false;selected=0;showEntry();return}
  const c=kid(), home=page==='home'
  const tabs=parent?{home:'首页',tasks:'任务管理',family:'家庭成员',ledger:'家庭账本'}:{home:'首页',tasks:'任务大厅',wishes:'心愿单',ledger:'我的账本',learn:'财商'}
  $('nav').innerHTML=Object.entries(tabs).map(([id,s])=>action(id,icon(id)+s,(page==='detail'?'family':page)===id?'on':'')).join('')
  const n=parent?allTodo():c.requests.filter(r=>!r.status||r.unread).length+c.tasks.filter(t=>t.unread||t.state===1).length
  $('#user').innerHTML='<button class="switch" aria-label="切换身份" data-go="switch">'+icon('switch')+'<span>切换身份</span></button>'+`<button aria-label="消息" class="bell" data-go="notices">${icon('bell')}${n?'<b></b>':''}</button><button aria-label="个人资料" data-go="profile">${face(parent?adult.avatar:c.avatar)}${icon('down')}</button>`
  let left=home?`<h1>嗨，${esc(parent?adult.name:c.name)}！</h1>${art('wave','wave')}`+(parent?'':`<button class="badge" data-go="growth">${art('trophy')}${level(c)}</button>`):`<h1>${page==='detail'?esc(c.name)+'的成长档案':tabs[page]}</h1>`
  let right=`<div class="flex date">${icon('calendar')}${date.toLocaleDateString('zh-CN',{month:'long',day:'numeric'})}　星期${'日一二三四五六'[date.getDay()]}</div>`
  if(page==='tasks'&&(!parent||kids.length))right=action('newtask',icon('plus')+(parent?'发任务':'新建任务'))
  if(page==='wishes')right=action('newgoal',icon('plus')+'添加心愿')
  if(parent&&page==='ledger')right='<div class="flex gap wrap">'+kids.map((k,i)=>action('child:'+i,esc(k.name),i===selected?'secondary':'muted')).join('')+'</div>' 
  let body=''
  if(home)body=parent?parentHome():`<div class="grid">${banner(c)}${c.goals.length?dream(c,c.goals[goalIndex],goalIndex,true):'<section class="dream"><h2>我的心愿</h2>'+empty('还没有心愿')+action('newgoal','添加心愿')+'</section>'}${tasks(c,true)}${chart(c)}</div>`
  if(page==='tasks')body=parent?`<div class="stack"><div class="between wrap gap">${segment(['待处理 '+allTodo(),'全部任务','申请记录'],queue,'work')}${action('templates','任务模板','more')}</div>${[approvals,manageTasks,requestHistory][queue]()}</div>`:`<div class="stack">${tasks(c)}<section class="card between"><h3>想接新任务？</h3>${action('job','申请找工作','secondary')}</section></div>`
  if(page==='wishes')body='<div class="cols wishlist">'+(c.goals.map((g,i)=>dream(c,g,i,false)).join('')||empty('添加你的第一个心愿吧'))+'</div>'
  if(page==='family')body='<div class="grid top">'+familyList()+settingsPanel()+'</div>'
  if(page==='detail'){body=detail(c);right=action('family','返回家庭成员','more')}
  if(page===(parent?'family':'ledger')) right=action('editpin',icon('lock')+'修改 PIN','secondary')
  if(page==='ledger')body=childPanel(c)
  if(page==='learn'&&!parent){body=learningPage(c);right=''}
  if(config.last>today())body='<div class="preview-date">演示日期 · '+config.last+'</div>'+body
  main.innerHTML=`${warning()}<div class="heading wrap"><div class="flex">${left}</div>${right}</div>${body}`
}
const warning=()=>storageWarning?'<div class="error">'+storageWarning+'</div>':''
let toastTimer
function notify(s){
  clearTimeout(toastTimer)
  $('#toast').textContent=s
  $('#toast').className='show'
  toastTimer=setTimeout(()=>$('#toast').className='',2300)
}
function go(to){
  dialog.close()
  inbox=period=taskFilter=origin=queue=0
  page=to; filter=0; goalIndex=0; trend=0; hidden=false
  render()
  window.scrollTo(0,0)
}
function modal(title,body,button,handler){
  dialog.innerHTML=`<div class="title"><h2 id="heading">${title}</h2><button class="close" data-go="close" aria-label="关闭">${icon('x')}</button></div>
   ${button?`<form>${body}<div class="error" role="alert"></div><button class="primary wide">${button}</button></form>`:body}`
  if(button)dialog.querySelector('form').onsubmit=async e=>{
    e.preventDefault()
    const data=Object.fromEntries(new FormData(e.target))
    for(const k in data)data[k]=data[k].trim()
    const err=dialog.querySelector('.error')
    if(Object.values(data).some(v=>!v)){err.textContent='请填写完整';return}
    if(data.amount){
      data.amount=Math.round(Number(data.amount)*100)
      if(!Number.isSafeInteger(data.amount)||data.amount<=0){err.textContent='请输入有效金额';return}
    }
    const submit=e.target.querySelector('button.primary.wide')
    if(submit.disabled)return
    submit.disabled=true
    const error=await handler(data)
    submit.disabled=false
    if(error){err.textContent=error;return}
    save()
    dialog.close();render()
  }
  if(!dialog.open)dialog.showModal()
  dialog.scrollTop=0
}
const field=(label,content)=>`<label>${label}</label>${content}`
const titleField=(label,example)=>field(label,`<input name="title" aria-label="${label}" required maxlength="36" placeholder="${example}">`)
const amountField=label=>field(label+'（元）',`<input aria-label="${label}" name="amount" type="number" step=".01" min=".01" max="999999" required placeholder="0.00" inputmode="decimal">`)
const select=(label,name,opts)=>field(label,`<select name="${name}" aria-label="${label}">${Object.entries(opts).map(([k,v])=>`<option value="${k}">${esc(v)}</option>`).join('')}</select>`)
function showEntry(){
  $('nav').replaceChildren()
  $('#user').replaceChildren()
  $('#toast').className=''
  $('#toast').textContent=''
  dialog.replaceChildren()
  const profiles=[adult,...kids]
  main.innerHTML=`${warning()}<div class="entry">
    <div class="scene" aria-hidden="true">${art('pig','mascot')}</div>
    <section class="login-card">
      <h1>欢迎回家${art('wave','wave')}</h1>
      <p>选择你的身份，输入 6 位 PIN</p>
      <div class="profiles">${profiles.map((p,i)=>`<button type="button" class="profile ${p.avatar}" aria-pressed="false">
        ${face(p.avatar)}<strong>${esc(p.name)}</strong><small>${i?'孩子':'家长'}</small>${icon('check')}</button>`).join('')}</div>
      <form id="signin">
        <div class="slots"><input type="password" id="pin" aria-label="6 位 PIN" autocomplete="off" inputmode="numeric" maxlength="6" disabled>
        ${'<span></span>'.repeat(6)}</div>
        <div class="entry-message" role="status"></div>
        <button class="primary wide" disabled>进入家庭${icon('next')}</button>
      </form>
      <div class="login-links">${action('families','切换家庭','more')}${action('register','创建家庭','more')}${adult.email?action('recover','忘记 PIN','more'):''}</div>
    </section>
  </div>`
  const input=$('#pin'), form=$('#signin'), msg=$('.entry-message')
  const choices=main.querySelectorAll('.profile')
  let choice
  function update(){
    input.value=input.value.replace(/\D/g,'')
    main.querySelectorAll('.slots span').forEach((el,i)=>{
      el.textContent=i<input.value.length?'●':''
      el.classList.toggle('current',i===input.value.length&&!input.disabled)
    })
    form.querySelector('button').disabled=input.value.length!==6
    msg.classList.remove('wrong')
    msg.textContent=choice?.demo?'演示 PIN　'+demoPin(choice):''
  }
  choices.forEach((button,i)=>button.onclick=()=>{
    choices.forEach(el=>el.setAttribute('aria-pressed',el===button))
    choice=profiles[i]
    input.disabled=false
    input.value=''
    update()
    input.focus()
  })
  input.oninput=update
  form.onsubmit=async e=>{
    e.preventDefault()
    if(!choice||input.value.length!==6)return
    const user=choice, attempt=input.value
    const passed=await matches(user,attempt)
    if(!input.isConnected||choice!==user||input.value!==attempt)return
    if(!passed){
      input.value=''
      update()
      msg.classList.add('wrong')
      msg.textContent='PIN 不正确，请重新输入'
      input.focus()
      return
    }
    refreshDay()
    parent=choice===adult
    selected=parent?0:kids.indexOf(choice)
    go('home')
  }
}
function pinField(label,name){
  return field(label,`<input type="password" aria-label="${label}" name="${name}" pattern="[0-9]{6}" required maxlength="6" inputmode="numeric" autocomplete="off" placeholder="6 位数字">`)
}
function editPin(){
  const user=parent?adult:kid()
  modal('修改 PIN',pinField('当前 PIN','current')+pinField('新 PIN','next')+pinField('确认新 PIN','repeatPin'),'保存 PIN',async data=>{
    if(!await matches(user,data.current))return '当前 PIN 不正确'
    if(data.next!==data.repeatPin)return '两次输入的新 PIN 不一致'
    await setPin(user,data.next)
    notify('PIN 已修改')
  })
}
function log(c,title,amount,img,deposit=false){
  if(amount<0){
    const use=Math.min(-amount,c.earned)
    c.earned-=use; c.base+=amount+use; c.spent-=amount
  }else if(deposit)c.base+=amount
  else c.earned+=amount
  c.ledger.unshift({day:day(),clock:time().slice(-5),amount,title,img,deposit})
}
function apply(kind,goal,c=kid()){
  const withdraw=kind==='withdraw',job=kind==='job',g=c.goals[goal]
  const label=job?'申请找工作':parent?(withdraw?'记一笔支出':'存入本金'):'申请'+requestNames[kind]
  const fields=g?`<div class="row">${thumb(g.img)}<h3 class="desc">${esc(g.title)}</h3><b>${money(g.cost)}</b></div>`:amountField(job?'期望报酬':'金额')+titleField(job?'工作内容':withdraw?'用途':'来源',job?'例如，给小狗洗澡':withdraw?'例如，购买文具':'例如，压岁钱')
  const notice=withdraw?'可用余额 '+money(available(c))+(parent?'':'。提交后立即预扣，家长给钱后正式扣账。'):job?'家长同意后会生成一项待完成的任务。':parent?'存入金额将计入本金。':'将交给家长的现金存入本金，家长确认后入账。'
  modal(g?'申请兑换':parent?esc(c.name)+' · '+label:label,'<p class="sub">'+notice+'</p>'+fields,parent?'确认记账':'提交申请',data=>{
    const amount=g?g.cost:data.amount,title=g?'兑换'+g.title:data.title
    if(withdraw&&amount>available(c))return '可用余额不足'
    if(parent)log(c,title,withdraw?-amount:amount,'wallet',!withdraw)
    else c.requests.unshift({kind,amount,title,created:time(),goal:g?.id,img:g?.img})
    if(parent)filter=period=0
    notify(parent?'已记入账本':withdraw?'已申请，预扣 '+money(amount):'已提交给家长')
  })
}
function review(approve,type,j,i){
  const c=kids[j],isTask=type==='task',t=(isTask?c.tasks:c.requests)[i]
  const label=approve?(isTask?'验收发奖':t.kind==='withdraw'?'已给钱，确认扣账':'同意申请'):(isTask?'打回重做':'拒绝申请')
  let body=`<p class="sub">${esc(c.name)} · ${isTask?'任务':requestNames[t.kind]}</p><div class="between spaced gap"><b class="desc">${esc(t.title)}</b><b class="reward">${money(isTask?t.reward:t.amount)}</b></div>`
  if(!approve)body+=titleField('原因','告诉孩子原因')
  if(approve&&t.kind==='withdraw')body+='<p class="sub">请在实际给钱后确认，预扣金额将计入累计支出。</p>'
  modal(label,body,label,data=>{
    if(isTask?t.state!==1:t.status)return '这条记录已处理'
    if(isTask){
      if(approve)log(c,t.title,t.reward,t.img)
      t.state=approve?2:0;t.reason=data.title;t.unread=true
    }else{
      if(approve){
        if(t.kind==='job')c.tasks.unshift({title:t.title,reward:t.amount,img:'star',state:0})
        else log(c,t.title,t.kind==='withdraw'?-t.amount:t.amount,t.img||'wallet',t.kind==='deposit')
        if(t.goal)c.goals.find(g=>g.id===t.goal).done=true
      }
      t.reviewed=time();t.unread=true
      t.status=approve?'已同意':'已拒绝';t.reason=data.title
    }
    notify(approve?(isTask?'奖励已到账':'已确认'):'已反馈给孩子')
  })
}
const library={
  '运动':{ball:'篮球',soccer:'足球',tennis:'网球',volleyball:'排球',baseball:'棒球',football:'橄榄球',shuttle:'羽毛球',paddle:'乒乓球拍',bike:'自行车',roller:'轮滑鞋',scooter:'滑板车',racket:'网球拍',goggles:'泳镜',skate:'滑板'},
  '数码':{phones:'耳机',camera:'相机',phone:'手机',laptop:'笔记本电脑',tablet:'平板电脑',watch:'智能手表',console:'游戏机',speaker:'音箱'},
  '穿搭':{hoodie:'卫衣',shirt:'T 恤',dress:'连衣裙',jacket:'羽绒服',shoes:'运动鞋',cap:'棒球帽',backpack:'背包',boots:'雨靴',beanie:'毛线帽',glasses:'墨镜',scarf:'围巾',jeans:'牛仔裤'},
  '玩乐':{gift:'礼物',bear:'小熊',car:'赛车',blocks:'积木',robot:'机器人',guitar:'吉他',palette:'调色盘',books:'书本'}
}
function newGoal(i){
  const c=kid(), old=c.goals[i]
  let img=old?.img||'ball'
  const picker=`<div class="goal-form">
    <div id="chosen"></div><div>${titleField('心愿名称','例如，一个新篮球')}${amountField('目标金额')}</div>
    </div>
    <div class="between spaced"><b>心愿图片</b><div class="flex gap">
      <label class="media">${icon('camera')}拍照<input type="file" accept="image/*" capture="environment"></label>
      <label class="media">${icon('photo')}选图<input type="file" accept="image/*"></label>
    </div></div>
    <div class="categories">${Object.keys(library).map(k=>`<button type="button">${k}</button>`).join('')}</div>
    <div class="gallery"></div>`
  modal(old?'编辑心愿':'添加心愿',picker,'保存心愿',data=>{
    const values={title:data.title,cost:data.amount,img}
    if(old)Object.assign(old,values)
    else c.goals.unshift({...values,id:uid()})
    goalIndex=0
    notify(old?'已保存修改':'心愿已添加')
  })
  if(old){
    dialog.querySelector('[name=title]').value=old.title
    dialog.querySelector('[name=amount]').value=old.cost/100
  }
  function choose(name){
    img=name
    $('#chosen').innerHTML=art(name)
    dialog.querySelectorAll('.gallery button').forEach(b=>b.setAttribute('aria-pressed',b.value===name))
  }
  const cats=dialog.querySelectorAll('.categories button')
  function show(cat){
    cats.forEach(el=>el.setAttribute('aria-pressed',el===cat))
    $('.gallery').innerHTML=Object.entries(library[cat.textContent]).map(([key,title])=>
      `<button value="${key}" type="button" title="${title}" aria-label="${title}">${art(key)}</button>`).join('')
    choose(img)
  }
  cats.forEach(cat=>cat.onclick=()=>show(cat))
  show(cats[0])
  $('.gallery').onclick=e=>{
    const b=e.target.closest('button')
    if(b)choose(b.value)
  }
  for(const input of dialog.querySelectorAll('input[type=file]'))input.onchange=async()=>{
    const file=input.files[0]
    if(!file)return
    const tmp=URL.createObjectURL(file), test=new Image(), save=dialog.querySelector('form>.primary')
    save.disabled=true
    test.src=tmp
    try{
      await test.decode()
      if(!input.isConnected||!dialog.open)return
      const canvas=document.createElement('canvas')
      const ratio=Math.min(1,480/Math.max(test.width,test.height))
      canvas.width=Math.max(1,Math.round(test.width*ratio))
      canvas.height=Math.max(1,Math.round(test.height*ratio))
      canvas.getContext('2d').drawImage(test,0,0,canvas.width,canvas.height)
      choose(canvas.toDataURL('image/jpeg',.86))
      dialog.querySelector('.error').textContent=''
    }catch{
      if(input.isConnected)dialog.querySelector('.error').textContent='无法读取图片，请换一张照片'
    }finally{
      URL.revokeObjectURL(tmp)
      save.disabled=false
      input.value=''
    }
  }
}
function requestRows(c,j){
  return c.requests.map((r,i)=>`<div class="row wrap approval">${thumb(r.img||'wallet')}<div class="desc"><h3>${esc(r.title)}</h3>
    <p>${parent?esc(c.name)+' · ':''}${requestNames[r.kind]} · ${money(r.amount)}</p>
    <p>${esc(r.created||'')} · ${esc(r.status||(r.kind==='withdraw'?'已预扣':'待审批'))}</p>${reason(r)}</div>
    ${!r.status?'<div class="flex gap">'+(parent?decision(r,j,i,false):action('cancelreq:'+i,'撤回','secondary'))+'</div>':''}</div>`).join('')
}
function requestHistory(){
  return '<section class="card"><h2>申请记录</h2>'+ (kids.map(requestRows).join('')||empty('还没有申请'))+'</section>'
}
function notices(){
  const c=kid()
  if(!parent){
    for(const item of [...c.tasks,...c.requests])item.unread=false
    save();render()
  }
  let content=requestRows(c,selected)
  if(!parent)for(const t of c.tasks)if(t.reason||t.state)content+=`<div class="row">${thumb(t.img)}<div class="desc"><h3>${esc(t.title)}</h3><p>${t.reason?'请重做 · '+esc(t.reason):['','已提交，等待验收','已发奖 +'+money(t.reward),'家长已撤销'][t.state]}</p></div></div>`
  modal(parent?'申请记录':'我的消息',content||empty('暂时没有消息'))
}
function manageMember(user,removeIndex){
  const isChild=removeIndex!==undefined
  const picker=Object.entries(avatars).map(([k,v])=>`<label><input type="radio" name="avatar" value="${k}" ${user.avatar===k?'checked':''}>${face(k)}${v}</label>`).join('')
  modal(isChild?'管理孩子':'个人资料',`<div class="profile-actions">${isChild?action('resetpin:'+removeIndex,'重设孩子 PIN','secondary')+action('remove:'+removeIndex,'移除孩子','danger'):action('editpin',icon('lock')+'修改 PIN','secondary')}</div>
    ${field('昵称',`<input name="title" value="${esc(user.name)}" maxlength="12" required aria-label="昵称">`)}
    <label>头像</label><div class="avatar-picker">${picker}</div>`,'保存资料',data=>{
    user.name=data.title;user.avatar=data.avatar
    notify('资料已更新')
  })
}
function rateDialog(index){
  const single=Number.isInteger(index), c=kids[index]
  const hint=single?'只调整 '+esc(c.name)+' 的利率，下一次结息生效。':'默认利率用于新增孩子。保留现有孩子的专属利率，或勾选下方选项统一调整。'
  modal(single?'调整个人利率':'家庭利率',`<p class="sub">${hint}</p>${field('有效年利率（%）',`<input name="rate" type="number" inputmode="decimal" aria-label="年利率" min="0" max="100" step="0.01" required value="${single?c.rate:config.rate}">`)}
    <p class="sub mt" id="daily-rate"></p>${single?'':'<label class="choice"><input type="checkbox" name="all">同时覆盖所有孩子的利率</label>'}`,'保存利率',data=>{
      const rate=Number(data.rate)
      if(single)c.rate=rate
      else{
        config.rate=rate
        if(data.all)kids.forEach(k=>k.rate=rate)
      }
      notify('年利率已保存')
    })
  const rate=dialog.querySelector('[name=rate]')
  rate.oninput=()=>$('#daily-rate').textContent=rate.validity.valid?'折合日利率 '+(100*Math.expm1(Math.log1p(rate.value/100)/365)).toFixed(6)+'%':'请输入 0 至 100 之间的数值'
  rate.oninput()
}
function forecast(c,days,extra){
  const sim={base:c.base+extra,rate:c.rate,carry:c.carry}
  for(let i=0;i<days;i++){
    creditInterest(sim)
    if(i===0)sim.base+=c.earned
    if(!Number.isSafeInteger(sim.base))return null
  }
  return {balance:sim.base,gain:sim.base-total(c)-extra}
}
function forecastDialog(c){
  const start=day()
  modal('未来能攒多少钱？',`<div class="forecast">
    <div class="forecast-now">${art('plant')}<div>现在有 <b>${money(total(c))}</b><p>本金 ${money(c.base)} · 年利率 ${c.rate}%</p></div></div>
    <label for="target-date">想算到哪一天？</label>
    <input id="target-date" type="date" required min="${day(-1)}" max="9999-12-31" value="${day(-365)}">
    <div class="horizons">${[30,90,365].map(n=>`<button type="button" value="${day(-n)}">${n} 天后</button>`).join('')}</div>
    <label for="extra">假如今天再存入（元）</label>
    <input id="extra" type="number" inputmode="decimal" min="0" max="999999" step="0.01" value="100" placeholder="0.00">
    <div id="forecast-result" aria-live="polite"></div>
    <p class="sub">从 ${start} 起按当前利率每日计息，假设没有其他收支。试算不会改变账本。</p>
  </div>`)
  const target=$('#target-date'), extra=$('#extra'), result=$('#forecast-result')
  const buttons=dialog.querySelectorAll('.horizons button')
  function update(){
    buttons.forEach(b=>b.setAttribute('aria-pressed',b.value===target.value))
    if(!target.validity.valid){result.innerHTML='<p class="error">请选择今天之后的日期</p>';return}
    if(!extra.validity.valid){result.innerHTML='<p class="error">请输入 0 至 999999 元，最多两位小数</p>';return}
    const days=(target.valueAsNumber-Date.parse(start))/86400000
    const amount=Math.round(Number(extra.value)*100)
    const current=forecast(c,days,0), added=forecast(c,days,amount)
    if(!current||!added){result.innerHTML='<p class="error">预计金额过大，请选择近一些的日期</p>';return}
    const row=(label,v)=>`<tr><th scope="row">${label}</th><td>${money(v.balance)}</td><td>+${money(v.gain)}</td></tr>`
    result.innerHTML=`<table><thead><tr><th>${days} 天后</th><th>预计总资产</th><th>新增利息</th></tr></thead>
      <tbody>${row('不再存入',current)}${amount?row('多存 '+short(amount),added):''}</tbody></table>
      ${amount?`<p>多存 ${short(amount)}，预计多赚 <b>${money(added.gain-current.gain)}</b> 利息。</p>`:''}`
  }
  target.oninput=extra.oninput=update
  buttons.forEach(b=>b.onclick=()=>{target.value=b.value;update()})
  update()
}
function transferDialog(c){
  modal('收益转本金',`<p>可转入 ${money(c.earned)}　${action('allin','全部转入','more')}</p>${amountField('转入金额')}<p class="interest mt" id="estimate"></p>`,'确认转入',data=>{
    if(data.amount>c.earned)return '转入金额不能超过当前收益'
    transfer(c,data.amount)
    notify('转存成功，总余额不变')
  })
  const input=dialog.querySelector('[name=amount]')
  input.oninput=()=>{
    const n=Math.round(input.value*100)
    $('#estimate').textContent=n>c.earned?'可转收益不足':'转入后本金 '+money(c.base+n)+'，明日预计入账 '+money(Math.floor(yieldFor(c,c.base+n)))+'。未转入的收益将在次日结息后自动转存。'
  }
  input.oninput()
  dialog.querySelector('[data-go=allin]').onclick=e=>{e.stopPropagation();input.value=(c.earned/100).toFixed(2);input.oninput()}
}
function templates(){
  modal('任务模板',config.templates.map((t,i)=>`<div class="row">${thumb(t.img)}<div class="desc"><h3>${esc(t.title)}</h3><p>${types[t.img]} · ${money(t.reward)}</p></div>
  ${kids.length?action('use:'+i,'使用','secondary'):''}${action('drop:'+i,'删除','danger')}</div>`).join('')||empty('发布任务时可以保存新模板'))
}
function makeTask(index,template){
  if(parent&&!kids.length){notify('请先添加孩子');return}
  const preset=parent?`<div class="between"><b>任务模板</b>${action('templates','管理模板','more')}</div>
    <div class="presets">${config.templates.map((t,i)=>`<button type="button" value="${i}">${art(t.img)}${esc(t.title)}</button>`).join('')}</div>`:''
  const recipients=parent?`<div class="between mt"><b>接收人</b><button type="button" id="everyone" class="more">全选</button></div>
  <div class="recipients">${kids.map((k,j)=>`<label class="choice"><input type="checkbox" value="${j}" ${index===j?'checked':''}>${face(k.avatar)}${esc(k.name)}</label>`).join('')}</div>
  <button type="button" class="more mt" id="save-template">＋ 将当前内容存为模板</button>`:'<p class="sub mt">完成后交给家长验收，验收通过后发奖。</p>'
  modal(parent?'发布任务':'新建任务',preset+titleField('任务内容','例如，整理自己的书架')+select('任务类型','img',types)+amountField('任务奖励')+recipients,parent?'发布任务':'创建任务',data=>{
    const targets=parent?[...dialog.querySelectorAll('.recipients input:checked')].map(el=>kids[el.value]):[kid()]
    if(!targets.length)return '请选择至少一位孩子'
    targets.forEach(k=>k.tasks.unshift({title:data.title,img:data.img,state:0,reward:data.amount,self:!parent,created:time()}))
    filter=taskFilter=origin=queue=0
    notify(parent?'已发布给 '+targets.length+' 位孩子':'任务已创建')
  })
  if(!parent)return
  const form=dialog.querySelector('form')
  function use(t){
    form.elements.title.value=t.title
    form.elements.img.value=t.img
    form.elements.amount.value=(t.reward/100).toFixed(2)
  }
  if(template)use(template)
  const presets=[...config.templates]
  $('.presets').onclick=e=>{
    const btn=e.target.closest('button')
    if(btn)use(presets[btn.value])
  }
  $('#everyone').onclick=e=>{
    const boxes=[...form.querySelectorAll('.recipients input')]
    const checked=!boxes.every(b=>b.checked)
    boxes.forEach(b=>b.checked=checked)
    e.target.textContent=checked?'取消全选':'全选'
  }
  $('#save-template').onclick=e=>{
    if(!form.reportValidity())return
    const data=Object.fromEntries(new FormData(form))
    if(!data.title.trim()){dialog.querySelector('.error').textContent='请输入任务内容';return}
    config.templates.unshift({title:data.title.trim(),img:data.img,reward:Math.round(data.amount*100)})
    save()
    e.target.textContent='已保存到模板'
    e.target.disabled=true
    dialog.querySelector('.error').textContent=storageWarning
  }
}
function dataPanel(){
  modal('数据管理',`<p class="sub">备份包含孩子账户、账本、任务、心愿照片和演示 PIN 校验信息。请妥善保管，只导入本原型导出的文件。</p>
    <div class="stack mt">${action('download','导出 JSON 备份')}
    <label class="media">导入 JSON 备份<input id="restore" type="file" accept="application/json,.json"></label>
    ${action('reset','恢复初始演示数据','danger')}</div><div class="error" role="alert"></div>`)
  $('#restore').onchange=async e=>{
    const file=e.target.files[0]
    if(!file)return
    try{
      const data=JSON.parse(await file.text())
      if(!e.target.isConnected||!dialog.open)return
      if(data.version!==3||!validFamily(data.family))throw Error()
      replaceFamily(data.family,'还原备份','备份中有 '+data.family.kids.length+' 个孩子，将覆盖当前家庭数据，保留当前家长的登录信息。')
    }catch{
      if(e.target.isConnected){dialog.querySelector('.error').textContent='备份文件无效，当前数据没有改变';e.target.value=''}
    }
  }
}
function replaceFamily(f,title,message){
  modal(title,`<p>${message}</p><p class="sub mt">此操作无法撤销，建议先导出备份。</p>`,'确认'+title,()=>{
    const i=households.findIndex(h=>h.adult===adult)
    const profile=adult
    if(!f)f=makeFamily()
    f.adult={...profile,name:f.adult.name,avatar:f.adult.avatar}
    households[i]=f
    activate(f)
    page='home'
    notify('家庭数据已更新')
  })
}
function familyAccess(mode){
  if(mode==='switch'){
    modal('切换家庭',households.map((h,i)=>`<button type="button" class="row wide" data-go="openfamily:${i}">${face(h.adult.avatar)}<span class="desc">${esc(h.adult.name)}的家 · ${h.adult.email?'本地家庭':'演示家庭'}</span>${icon('next')}</button>`).join('')+action('register','创建家庭','secondary wide mt'))
    return
  }
  const reset=mode==='recover'
  const code=String(Math.floor(100000+Math.random()*900000))
  modal(reset?'找回家长 PIN':'创建家庭',`<p class="sub">本地演示，不发送邮件。请用测试邮箱与测试 PIN，数据仅保存在此浏览器。</p>
  ${reset?'':titleField('家长昵称','例如，爸爸')}
  ${field('家长邮箱','<input aria-label="家长邮箱" type="email" required name="email" placeholder="parent@example.com">')}
  <div class="flex gap mt"><input name="code" aria-label="模拟验证码" required placeholder="邮箱验证码" inputmode="numeric" maxlength="6"><button type="button" id="send-code" class="secondary">模拟发信</button></div>
  <p class="sub" id="mail"></p>${pinField('设置家长 PIN','pin')}${pinField('再次输入 PIN','repeatPin')}`,reset?'重置 PIN':'验证并创建',async data=>{
    const email=data.email.toLowerCase()
    if(email!==sent||data.code!==code)return '请核对邮箱和模拟验证码'
    if(data.pin!==data.repeatPin)return '两次输入的 PIN 不一致'
    if(reset)await setPin(adult,data.pin)
    else{
      const user={name:data.title,email,avatar:'mom'}
      await setPin(user,data.pin)
      households.push(makeFamily(user))
    }
    notify('请重新选择身份并登录')
  })
  let sent
  $('#send-code').onclick=()=>{
    const email=dialog.querySelector('[name=email]')
    if(!email.reportValidity())return
    const address=email.value.toLowerCase()
    if(reset&&address!==adult.email){$('#mail').textContent='请输入当前家庭绑定的邮箱';return}
    if(!reset&&households.some(h=>h.adult.email===address)){$('#mail').textContent='邮箱已注册，请切换家庭';return}
    sent=address
    $('#mail').textContent='模拟收件箱 · 验证码 '+code
  }
}
document.addEventListener('click',e=>{
  const btn=e.target.closest('[data-go]')
  if(!btn)return
  const [cmd,id,who,index]=btn.dataset.go.split(':'),i=Number(id),c=kid()
  if(page==='locked'&&!['close','register','families','openfamily','recover'].includes(cmd))return
  if(!parent&&page!=='locked'&&learningAction(cmd,id,c))return
  if(parent&&cmd==='learn')return
  switch(cmd){
    case 'close':dialog.close();return
    case 'switch':go('locked');return
    case 'editpin':editPin();return
    case 'hide':hidden=!hidden;break
    case 'growth':modal('称号成长',growth(c));return
    case 'goal':goalIndex=i;break
    case 'trend':trend=i;break
    case 'filter':filter=i;break
    case 'child':selected=i;go('ledger');return
    case 'notices':parent?go('tasks'):notices();return
    case 'requests':notices();return
    case 'submit':{
      const task=c.tasks[i]
      modal('提交验收',`<div class="row">${thumb(task.img)}<h3 class="desc">${esc(task.title)}</h3><b class="reward">+${short(task.reward)}</b></div><p class="sub mt">完成后提交给家长，验收通过后奖励立即到账。</p>`,'我已完成，提交验收',()=>{
        task.state=1;task.reason='';notify('已提交，等待家长验收')
      })
      return
    }
    case 'register':case 'recover':familyAccess(cmd);return
    case 'families':familyAccess('switch');return
    case 'openfamily':activate(households[i]);save();go('locked');return
    case 'profile':manageMember(parent?adult:c);return
    case 'member':manageMember(kids[i],i);return
    case 'resetpin':
      modal('重设孩子 PIN',pinField('新 PIN','pin')+pinField('再次输入 PIN','repeatPin'),'确认重设',async data=>{
        if(data.pin!==data.repeatPin)return '两次输入的 PIN 不一致'
        await setPin(kids[i],data.pin)
        notify('孩子 PIN 已更新')
      });return
    case 'remove':
      modal('移除孩子','<p>确定移除 '+esc(kids[i].name)+' 吗？余额 '+money(total(kids[i]))+' 以及相关任务、申请、心愿和账本都会被移除。建议先导出备份。</p>','确认移除',()=>{
        kids.splice(i,1);selected=0;page='family';notify('已移除孩子')
      });return
    case 'rate':case 'rates':rateDialog(i);return
    case 'forecast':if(!parent)forecastDialog(c);return
    case 'transfer':transferDialog(c);return
    case 'nextday':
      modal('演示下一天',`<p>将演示日期推进到 ${day(-1)}，按每位孩子的年利率结息，收益自动转入本金。此操作会保存到当前原型。</p>
      ${kids.map(k=>`<div class="row"><span class="desc">${esc(k.name)} · ${k.rate}%</span><b>利息 +${money(Math.floor(yieldFor(k)))}</b></div>`).join('')}`,'确认推进一天',()=>{
        settleUntil(day(-1));notify('已结息至 '+day())
      });return
    case 'backup':dataPanel();return
    case 'download':{
      const a=document.createElement('a')
      const file={version:3,family:{config,kids,adult:{name:adult.name,avatar:adult.avatar,demo:true}}}
      const url=URL.createObjectURL(new Blob([JSON.stringify(file)],{type:'application/json'}))
      a.download='家庭小富翁-'+day()+'.json';a.href=url;a.click()
      setTimeout(()=>URL.revokeObjectURL(url),3000);return
    }
    case 'reset':replaceFamily(null,'恢复演示数据','将用初始演示数据覆盖当前家庭的孩子、任务、利率及账本，保留家长登录信息。');return
    case 'templates':templates();return
    case 'drop':
      modal('删除模板','<p>确认删除「'+esc(config.templates[i].title)+'」？已发布的任务不受影响。</p>','确认删除',()=>{
        config.templates.splice(i,1);notify('模板已删除')
      });return
    case 'use':makeTask(undefined,config.templates[i]);return
    case 'newtask':makeTask(i);return
    case 'quickin':case 'quickout':apply(cmd==='quickin'?'deposit':'withdraw',undefined,kids[i]);return
    case 'detail':selected=i;go('detail');return
    case 'queue':go('tasks');queue=i===2?1:0;taskFilter=i===2?1:0;inbox=i===2?0:i+1;break
    case 'inbox':inbox=i;break
    case 'work':queue=i;inbox=taskFilter=origin=0;break
    case 'origin':origin=i;break
    case 'taskFilter':taskFilter=i;break
    case 'period':period=i;break
    case 'revoke':{
      const t=kids[i].tasks[who]
      modal('撤销任务','<p>撤销 '+esc(kids[i].name)+' 的「'+esc(t.title)+'」？此任务将停止验收和发奖。</p>','确认撤销',()=>{
        t.state=3;t.reason='';t.unread=true;notify('任务已撤销')
      });return
    }
    case 'cancelreq':{
      const r=c.requests[i]
      modal('撤回申请','<p>撤回「'+esc(r.title)+'」？'+(r.kind==='withdraw'?'将释放预扣金额 '+money(r.amount)+'。':'')+'</p>','确认撤回',()=>{
        r.status='已撤回';notify('已撤回申请')
      });return
    }
    case 'editgoal':newGoal(i);return
    case 'deletegoal':
      modal('删除心愿','<p>确定删除「'+esc(c.goals[i].title)+'」？</p>','确认删除',()=>{c.goals.splice(i,1);goalIndex=0;notify('心愿已删除')});return
    case 'newgoal':newGoal();return
    case 'newkid':
      modal('添加孩子',titleField('昵称','孩子的昵称')+select('头像','avatar',{girl:'小女孩',boy:'小男孩'})+pinField('孩子的 6 位 PIN','pin'),'确认添加',async data=>{
        const added=child(data.title,data.avatar,0)
        await setPin(added,data.pin)
        kids.push(added);notify('孩子账户已添加')
      });return
    case 'withdraw':case 'deposit':case 'job':apply(cmd);return
    case 'redeem':apply('withdraw',i);return
    case 'reject':case 'accept':review(cmd==='accept',id,who,index);return
    default:go(cmd);return
  }
  render()
})
load()
render()
setInterval(refreshDay,60000)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshDay()})

