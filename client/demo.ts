import { grade, rewardCents, unlocked, type ExamState } from './exam'
import { accrue } from './interest'
import { Storage } from 'nsh'
import type { Book, ChildAccount, FamilyProfile } from './api'

type DemoChild = ChildAccount & { pin: string }
type DemoState = {
  parent: FamilyProfile & { pin: string }
  children: DemoChild[]
  book: Book
  defaultRate: number
  settled: string
  receipts: Record<string, { payload: string; result: unknown }>
  images: Record<string, string>
  exams: Record<string, {bestScore:number; taskId:string|null}>
  learning: Record<string, Book['progress']>
  pendingRates: Record<string, number>
  remainder: Record<string, number>
}
type Options = { method?: 'GET' | 'POST'; body?: Record<string, string | number | number[]>; token?: string; key?: string }
const storageKey = 'richman-prd-demo-v1'
const prefix = 'richman-demo:'
export const isDemoSession = (token?: string) => token?.startsWith(prefix) ?? false
const formatDate = (value: Date) => [value.getFullYear(),String(value.getMonth()+1).padStart(2,'0'),String(value.getDate()).padStart(2,'0')].join('-')
export const date = () => formatDate(new Date())
const id = () => crypto.randomUUID()
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value))
function day(ago = 0) {
  const value = new Date(date() + 'T12:00:00')
  value.setDate(value.getDate() - ago)
  return formatDate(value)
}
function account(childId: string, displayName: string, avatarKey: string, principalCents: number, earningsCents = 0, spentCents = 0): DemoChild {
  return { id: childId, displayName, avatarKey, principalCents, earningsCents, spentCents,
    balanceCents: principalCents + earningsCents, availableCents: principalCents + earningsCents,
    heldCents: 0, annualRatePpm: 70000, pin: '000000' }
}
export function createDemoState(): DemoState {
  const records: [string, number, string, number, string][] = [
    ['家长存入',21000,'deposit',9,'wallet'], ['整理书架',1200,'task_reward',7,'books'],
    ['完成阅读计划',2500,'task_reward',6,'books'], ['家长存入',9000,'deposit',5,'wallet'],
    ['购买文具',-1800,'withdrawal',4,'gift'], ['连续运动打卡',3000,'task_reward',3,'ball'],
    ['购买图书',-1300,'withdrawal',2,'books'], ['周末大扫除',2944,'task_reward',1,'clean'],
    ['每日利息',6,'interest',0,'wallet'], ['给阳台的花浇水',300,'task_reward',0,'plant'],
  ]
  return {
    parent: { displayName: '妈妈', email: 'demo@richman.local', avatarKey: 'mom', pin: '123456' },
    children: [account('demo-lele','乐乐','boy',30006,6844,3100), account('demo-xiaoman','小满','girl',13500)],
    defaultRate: 70000, settled: date(), receipts: {}, images: {}, learning: {}, exams: {}, pendingRates: {}, remainder: {},
    book: { today: date(), progress: [], requests: [],
      ledger: [...records.map(([title,amount,kind,ago,image],index) => ({
        id: 'demo-ledger-' + index, childId: 'demo-lele', title, kind, date: day(ago), image,
        principal: kind === 'deposit' || kind === 'interest' ? amount : 0,
        earnings: kind === 'task_reward' || kind === 'withdrawal' ? amount : 0,
        spent: kind === 'withdrawal' ? -amount : 0,
      })).reverse(), { id: 'demo-xiaoman-deposit', childId: 'demo-xiaoman', title: '家长存入', kind: 'deposit', date: day(3), principal: 13500, earnings: 0, spent: 0 }],
      goals: [
        { id:'demo-phones',childId:'demo-lele',title:'无线耳机',targetCents:50000,image:'phones',status:'active',pending:null },
        { id:'demo-camera',childId:'demo-lele',title:'拍立得相机',targetCents:68000,image:'camera',status:'active',pending:null },
        { id:'demo-skate',childId:'demo-lele',title:'我的第一块滑板',targetCents:32000,image:'skate',status:'active',pending:null },
        { id:'demo-xiaoman-camera',childId:'demo-xiaoman',title:'拍立得相机',targetCents:68000,image:'camera',status:'active',pending:null },
      ],
      tasks: [
        {id:'demo-clean',childId:'demo-lele',title:'打扫自己的房间',rewardCents:1000,category:'chore',status:'pending',origin:'parent',rejectReason:null},
        {id:'demo-read',childId:'demo-lele',title:'阅读 30 分钟',rewardCents:500,category:'study',status:'pending',origin:'parent',rejectReason:null},
        {id:'demo-ball',childId:'demo-lele',title:'篮球练习 20 分钟',rewardCents:800,category:'sport',status:'submitted',origin:'parent',rejectReason:null},
        {id:'demo-plant',childId:'demo-lele',title:'给阳台的花浇水',rewardCents:300,category:'habit',status:'completed',origin:'parent',rejectReason:null},
        {id:'demo-desk',childId:'demo-xiaoman',title:'整理书桌',rewardCents:500,category:'chore',status:'pending',origin:'parent',rejectReason:null},
      ],
      templates: [
        {id:'demo-t1',title:'整理房间',rewardCents:1000,category:'chore'},
        {id:'demo-t2',title:'阅读 30 分钟',rewardCents:500,category:'study'},
        {id:'demo-t3',title:'练习跳绳',rewardCents:600,category:'sport'},
        {id:'demo-t4',title:'给花浇水',rewardCents:300,category:'habit'},
      ],
    },
  }
}
let queue: Promise<unknown> = Promise.resolve()
async function readState() {
  const saved = await Storage.getItem(storageKey)
  if (!saved) return createDemoState()
  const state = JSON.parse(saved) as DemoState
  return {...state,exams:state.exams??{},learning:state.learning??{},pendingRates:state.pendingRates??{},remainder:state.remainder??{}}
}
function recalculate(state: DemoState) {
  for (const child of state.children) {
    child.balanceCents = child.principalCents + child.earningsCents
    child.heldCents = state.book.requests.filter(item => item.childId === child.id && item.kind === 'withdrawal' && item.status === 'pending').reduce((sum,item) => sum + item.amountCents,0)
    child.availableCents = child.balanceCents - child.heldCents
  }
}
function record(state: DemoState, child: DemoChild, title: string, kind: string, principal: number, earnings: number, spent = 0) {
  child.principalCents += principal
  child.earningsCents += earnings
  child.spentCents += spent
  state.book.ledger.unshift({id:id(),childId:child.id,title,kind,date:state.book.today,principal,earnings,spent})
  recalculate(state)
}
function required<T>(value: T | undefined, message = '找不到这条记录。'): T {
  if (value === undefined) throw new Error(message)
  return value
}
function check(condition: boolean, message: string) {
  if (!condition) throw new Error(message)
}
function settle(state: DemoState, target = date()) {
  while (state.settled < target) {
    const next = new Date(state.settled + 'T12:00:00')
    next.setDate(next.getDate() + 1)
    state.settled = formatDate(next)
    for (const child of state.children) {
      if (state.pendingRates[child.id] !== undefined) {child.annualRatePpm = state.pendingRates[child.id]; delete state.pendingRates[child.id]}
      const {paid:interest,remainder} = accrue(child.principalCents,child.annualRatePpm,state.remainder[child.id])
      state.remainder[child.id] = remainder
      if (interest) {
        record(state,child,'每日利息','interest',interest,0)
        state.book.ledger[0].date = state.settled
      }
      if (child.earningsCents > 0) {
        record(state,child,'收益自动转本金','transfer_to_principal',child.earningsCents,-child.earningsCents)
        state.book.ledger[0].date = state.settled
      }
    }
  }
  state.book.today = state.settled
}
export async function startDemo() {
  const result = await demoRequest('/api/demo/profiles', { token: prefix + 'parent' }) as {parent:FamilyProfile;children:DemoChild[]}
  return result
}
export const demoToken = (identity: string) => prefix + identity

export function demoRequest(path: string, options: Options = {}): Promise<unknown> {
  const operation = queue.then(async () => {
    const state = await readState()
    settle(state)
    const payload = JSON.stringify({path,body:options.body,token:options.token})
    const receipt = options.key ? state.receipts[options.key] : undefined
    if (receipt) {
      check(receipt.payload === payload,'请重新提交本次操作。')
      return copy(receipt.result)
    }
    const result = handle(state,path,options)
    if (options.key) state.receipts[options.key] = {payload,result}
    await Storage.setItem(storageKey,JSON.stringify(state))
    return copy(result)
  })
  queue = operation.catch(() => {})
  return operation
}
function handle(state: DemoState, path: string, options: Options): unknown {
  const body = options.body ?? {}
  const parent = options.token === prefix + 'parent'
  const own = state.children.find(child => options.token === prefix + child.id)
  check(parent || !!own,'请选择演示身份。')
  const child = (childId: string) => {
    check(parent || own?.id === childId,'请选择自己的账户。')
    return required(state.children.find(item => item.id === childId))
  }
  const parentOnly = () => check(parent,'请切换家长身份。')
  const withEstimate = (member:DemoChild) => ({...member,nextAnnualRatePpm:state.pendingRates[member.id],remainder:state.remainder[member.id]})
  const amount = () => {
    const cents = Math.round(Number(body.amount ?? body.reward) * 100)
    check(Number.isSafeInteger(cents) && cents > 0,'请输入有效金额。')
    return cents
  }
  const title = () => {
    const text = String(body.title ?? body.reason ?? '').trim()
    check(!!text,'请填写名称或说明。')
    return text
  }
  const newTask = (childId: string, taskTitle: string, rewardCents: number, category = 'other') => {
    child(childId)
    state.book.tasks.unshift({id:id(),childId,title:taskTitle,rewardCents,category,status:'pending',origin:parent?'parent':'child',rejectReason:null})
  }
  const spend = (member: DemoChild, cents: number, description: string) => {
    check(cents <= member.availableCents,'可用余额不足。')
    const earnings = Math.min(member.earningsCents,cents)
    record(state,member,description,'withdrawal',-(cents-earnings),-earnings,cents)
  }
  if (path === '/api/demo/reset') {
    parentOnly()
    Object.assign(state,createDemoState(),{parent:state.parent})
    return {ok:true}
  }
  if (path === '/api/demo/reset-pin') {
    parentOnly()
    child(String(body.childId)).pin = String(body.pin)
    return {ok:true}
  }
  if (path === '/api/demo/remove-child') {
    parentOnly()
    const member = child(String(body.childId))
    state.children = state.children.filter(item=>item.id!==member.id)
    state.book.goals = state.book.goals.filter(item=>item.childId!==member.id)
    state.book.tasks = state.book.tasks.filter(item=>item.childId!==member.id)
    state.book.ledger = state.book.ledger.filter(item=>item.childId!==member.id)
    state.book.requests = state.book.requests.filter(item=>item.childId!==member.id)
    delete state.exams[member.id]
    delete state.learning[member.id]
    delete state.pendingRates[member.id]
    delete state.remainder[member.id]
    return {ok:true}
  }
  if (path === '/api/demo/next-day') {
    parentOnly()
    const next = new Date(state.settled+'T12:00:00')
    next.setDate(next.getDate()+1)
    settle(state,formatDate(next))
    return {ok:true}
  }
  if (path === '/api/demo/login') { check((parent ? state.parent : required(own)).pin === body.pin,'PIN 不正确，请再试一次。'); return {ok:true} }
  if (path === '/api/demo/profiles') return {parent:state.parent,children:state.children}
  if (path === '/api/auth/logout') return {ok:true}
  if (path === '/api/child/account') return {account:withEstimate(required(own))}
  if (path === '/api/book') return {...state.book,
    progress:own ? state.learning[own.id] ?? [] : [],
    ledger:state.book.ledger.filter(item=>parent || item.childId === own?.id),
    goals:state.book.goals.filter(item=>parent || item.childId === own?.id),
    tasks:state.book.tasks.filter(item=>parent || item.childId === own?.id),
    requests:state.book.requests.filter(item=>parent || item.childId === own?.id),
  }
  if (path === '/api/parent/dashboard') {
    parentOnly()
    return {family:{parentDisplayName:state.parent.displayName,parentAvatarKey:state.parent.avatarKey,defaultAnnualRatePpm:state.defaultRate,lastInterestDate:state.settled,timezone:'Asia/Shanghai'},children:state.children.map(withEstimate),
      inbox:[...state.book.tasks.filter(item=>item.status === 'submitted').map(item=>({id:item.id,childId:item.childId,kind:'task',description:item.title,amountCents:item.rewardCents,queuedAt:state.book.today})),
        ...state.book.requests.filter(item=>item.status === 'pending').map(item=>({id:item.id,childId:item.childId,kind:item.kind,description:item.title,amountCents:item.amountCents,queuedAt:item.createdAt}))]}
  }
  if (path === '/api/demo/image') { const imageId = id(); state.images[imageId] = String(body.image); return imageId }
  if (path.startsWith('/api/demo/image/')) return required(state.images[path.split('/').at(-1)!])
  if (path === '/api/children') {
    parentOnly()
    const member = account(id(),title(),String(body.avatar),0)
    member.pin = String(body.pin)
    member.annualRatePpm = state.defaultRate
    state.children.push(member)
    return {ok:true}
  }
  if (path === '/api/tasks/dispatch') {
    parentOnly()
    for (const childId of JSON.parse(String(body.children)) as string[]) newTask(childId,title(),amount(),String(body.category))
    return {ok:true}
  }
  const parts = path.split('/').slice(2)
  const [resource,key,action,tail] = parts
  const examSubmit = resource === 'tasks' && action === 'submit' && Object.values(state.exams).some(exam=>exam.taskId === key)
  if (resource === 'exam' || examSubmit) {
    const childId = required(own,'请切换孩子身份。').id
    const done = (state.learning[childId] ?? []).filter(entry=>entry.status === 'completed')
    const ready = unlocked(done.map(entry=>entry.item))
    let exam = state.exams[childId]
    if (examSubmit) check(exam?.taskId === key,'请选择自己的账户。')
    let task = state.book.tasks.find(item=>item.childId === childId && item.id === exam?.taskId)
    const current = (): ExamState => ({
      unlocked:ready, bestScore:exam?.bestScore ?? null, taskId:exam?.taskId ?? null,
      status:task?.status ?? 'none',
      rewardCents:task && (task.status === 'submitted' || task.status === 'completed')
        ? task.rewardCents : rewardCents(exam?.bestScore ?? 0),
    })
    if (path === '/api/exam' && (options.method ?? 'GET') === 'GET') return current()
    check(options.method === 'POST','演示操作不存在。')
    check(ready,'请先完成全部练习。')
    if (path === '/api/exam/submit') {
      const score = grade(body.answers as number[])
      if (score === null) throw new Error('答卷无效。')
      exam = state.exams[childId] = {bestScore:Math.max(score,exam?.bestScore ?? 0),taskId:exam?.taskId ?? null}
      return {score,exam:current()}
    }
    check(path === '/api/exam/claim' || !!examSubmit,'演示操作不存在。')
    const cents = rewardCents(exam?.bestScore ?? 0)
    check(cents > 0,'满 85 分才能申请奖励。')
    check(!task || task.status === 'pending' || task.status === 'withdrawn','任务已经提交或结束。')
    const name = '学习财商模块 · '+exam.bestScore+' 分'
    if (!task) {
      newTask(childId,name,cents,'study')
      task = state.book.tasks[0]
      exam.taskId = task.id
    }
    Object.assign(task,{title:name,rewardCents:cents,status:'submitted',rejectReason:null})
    return examSubmit ? {ok:true} : current()
  }
  if (resource === 'children') {
    const member = child(key)
    if (action === 'deposits') { parentOnly(); record(state,member,String(body.title || '家长存入'),'deposit',amount(),0) }
    else if (action === 'spend') { parentOnly(); spend(member,amount(),title()) }
    else if (action === 'transfers') {
      const cents = amount()
      check(cents <= member.earningsCents,'可转存收益不足。')
      record(state,member,'收益转本金','transfer_to_principal',cents,-cents)
    } else if (action === 'tasks') newTask(key,title(),amount(),String(body.category))
    else if (action === 'withdrawals') {
      const goal = body.goalId ? required(state.book.goals.find(item=>item.id === body.goalId && item.childId === key && item.status === 'active' && !item.pending)) : undefined
      const cents = goal?.targetCents ?? amount()
      check(cents <= member.availableCents,'可用余额不足。')
      const requestId = id()
      state.book.requests.unshift({id:requestId,childId:key,kind:'withdrawal',title:goal?'兑换'+goal.title:title(),amountCents:cents,status:'pending',createdAt:state.book.today,image:goal?.image,imageKind:goal?.imageKind})
      if (goal) goal.pending = requestId
      recalculate(state)
    } else throw new Error('演示操作不存在。')
    return {ok:true}
  }
  if (resource === 'tasks' || resource === 'withdrawals' || resource === 'deposits' || resource === 'jobs') {
    if (resource === 'tasks') {
      const task = required(state.book.tasks.find(item=>item.id === key))
      const member = child(task.childId)
      if (action === 'submit') { check(task.status === 'pending','任务已经提交或结束。'); task.status = 'submitted'; task.rejectReason = null }
      else {
        parentOnly()
        check(task.status === 'submitted','此任务已处理。')
        task.status = action === 'approve' ? 'completed' : 'pending'
        if (action === 'approve') {
          record(state,member,task.title,'task_reward',0,task.rewardCents)
          state.book.ledger[0].category = task.category
        }
        else task.rejectReason = String(body.reason || '请再检查一下任务')
      }
    } else {
      const request = required(state.book.requests.find(item=>item.id === key))
      const member = child(request.childId)
      check(request.status === 'pending','此申请已处理。')
      if (action !== 'cancel') parentOnly()
      request.status = action === 'approve' ? 'approved' : action === 'cancel' ? 'cancelled' : 'rejected'
      if (action === 'reject' && body.reason) request.rejectReason = String(body.reason)
      recalculate(state)
      if (action === 'approve') {
        if (request.kind === 'withdrawal') { spend(member,request.amountCents,request.title); request.status = 'paid' }
        if (request.kind === 'deposit') record(state,member,request.title,'deposit',request.amountCents,0)
        if (request.kind === 'job') newTask(member.id,request.title,request.amountCents)
      }
      const goal = state.book.goals.find(item=>item.pending === key)
      if (goal) {
        request.image ??= goal.image
        request.imageKind ??= goal.imageKind
        goal.pending = null
        if (action === 'approve') {
          goal.status = 'redeemed'
          state.book.ledger[0].image = request.image
          state.book.ledger[0].imageKind = request.imageKind
        }
      }
    }
    return {ok:true}
  }
  if (resource === 'book') {
    if (key === 'learning') {
      const item = String(body.item)
      const childId = required(own).id
      const progress = state.learning[childId] ?? []
      if (!progress.some(entry=>entry.item === item)) progress.push({item,status:'completed'})
      state.learning[childId] = progress
    } else if (key === 'tasks') {
      parentOnly()
      const task = required(state.book.tasks.find(item=>item.id === action))
      check(task.status === 'pending' || task.status === 'submitted','任务已经结束。')
      task.status = 'withdrawn'
    } else if (key === 'goals') {
      if (action) {
        const goal = required(state.book.goals.find(item=>item.id === action))
        child(goal.childId)
        check(!goal.pending && goal.status === 'active','请先撤回兑换申请。')
        if (tail === 'archive') state.book.goals = state.book.goals.filter(item=>item.id !== action)
        else Object.assign(goal,{title:title(),targetCents:amount(),image:String(body.image),imageKind:body.imageKind})
      } else state.book.goals.unshift({id:id(),childId:required(own).id,title:title(),targetCents:amount(),image:String(body.image),imageKind:body.imageKind === 'uploaded' ? 'uploaded':'builtin',status:'active',pending:null})
    } else if (key === 'templates') {
      parentOnly()
      if (action) {
        const template = required(state.book.templates.find(item=>item.id === action))
        if (tail === 'remove') state.book.templates = state.book.templates.filter(item=>item.id !== action)
        else Object.assign(template,{title:title(),rewardCents:amount(),category:String(body.category)})
      } else state.book.templates.unshift({id:id(),title:title(),rewardCents:amount(),category:String(body.category)})
    } else if (key === 'settings') {
      const member = action === '_' ? undefined : child(action)
      if (tail === 'rate') {
        parentOnly()
        if (member) state.pendingRates[member.id] = Number(body.ppm)
        else { state.defaultRate = Number(body.ppm); if (body.all) state.children.forEach(item=>state.pendingRates[item.id] = state.defaultRate) }
      } else {
        const target = member ?? (parent ? state.parent : required(own))
        target.displayName = title()
        target.avatarKey = String(body.avatar)
      }
    } else if (key === 'deposits' || key === 'jobs') {
      if (action) return handle(state,`/api/${key}/${action}/${tail}`,options)
      state.book.requests.unshift({id:id(),childId:required(own).id,kind:key === 'jobs'?'job':'deposit',title:title(),amountCents:amount(),status:'pending',createdAt:state.book.today})
    } else throw new Error('演示操作不存在。')
    return {ok:true}
  }
  if (path === '/api/auth/pin') {
    const target = parent ? state.parent : required(own)
    check(target.pin === body.oldPin,'当前 PIN 不正确。')
    target.pin = String(body.newPin)
    return {ok:true}
  }
  if (path === '/api/child/forecast') {
    const member = required(own)
    let principal = member.principalCents + Math.round(Number(body.extra) * 100)
    let remainder = state.remainder[member.id] ?? 0
    const nextRate = state.pendingRates[member.id] ?? member.annualRatePpm
    const days = Number(body.days)
    for (let i = 0; i < days; i++) {
      const result = accrue(principal,nextRate,remainder)
      principal += result.paid + (i === 0 ? member.earningsCents : 0)
      if (!Number.isSafeInteger(principal)) throw new Error('预计金额过大，请选择近一些的日期')
      if (!nextRate || !principal) break
      remainder = result.remainder
    }
    const target = new Date(state.book.today + 'T12:00:00')
    target.setDate(target.getDate() + days)
    return {targetDate:formatDate(target),principalCents:principal,earningsCents:0,balanceCents:principal,annualRatePpm:member.annualRatePpm,nextAnnualRatePpm:state.pendingRates[member.id]??null,assumptions:'按当前利率逐日计息，假设期间无其他收支。'}
  }
  if (resource === 'ledger') {
    parentOnly()
    const entry = required(state.book.ledger.find(item=>item.id === key))
    check(!state.book.ledger.some(item=>item.id === 'reverse-' + key),'这条记录已经冲正。')
    const member = child(entry.childId)
    check(member.principalCents >= entry.principal && member.earningsCents >= entry.earnings,'余额不足以冲正。')
    record(state,member,'撤销记账 · ' + entry.title,'reversal',-entry.principal,-entry.earnings,-entry.spent)
    state.book.ledger[0].id = 'reverse-' + key
    return {ok:true}
  }
  if (path === '/api/backup/preview' || path === '/api/backup/restore') {
    parentOnly()
    const imported = JSON.parse(String(body.content))
    check(imported.version === 1 && Array.isArray(imported.state?.children) && Array.isArray(imported.state?.book?.ledger),'请选择有效的演示家庭备份。')
    const restored = imported.state as DemoState
    check(restored.parent?.email === state.parent.email,'备份属于其他家庭。')
    for (const member of restored.children) {
      check(typeof member.id === 'string' && Number.isSafeInteger(member.principalCents) && member.principalCents >= 0 && Number.isSafeInteger(member.earningsCents) && member.earningsCents >= 0,'备份账户数据无效。')
    }
    const revision = state.book.ledger.map(item=>item.id).join(',')
    const digest = String(body.content)
    if (path.endsWith('/restore')) {
      check(body.revision === revision && body.digest === digest,'账本已发生变化，请重新预览。')
      Object.assign(state,restored,{exams:restored.exams??{}})
      recalculate(state)
    }
    return {createdAt:imported.createdAt,digest,revision,children:restored.children.length,entries:restored.book.ledger.length,missingEntries:restored.book.ledger.filter(item=>!state.book.ledger.some(entry=>entry.id===item.id)).length}
  }
  if (path === '/api/backup') { parentOnly(); return {content:JSON.stringify({version:1,createdAt:new Date().toISOString(),state:{...state,receipts:{}}})} }
  throw new Error('演示操作不存在。')
}
