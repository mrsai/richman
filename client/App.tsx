import { BackHandler, Haptics } from 'nsh/mobile'
import {promptForUpdate} from 'nsh/updater'
import {Backup,backupKey,type CloudLogin} from './Backup'
import {identity as localIdentity,lookupAccount,logout,recoverParentPin,setupLocalPins,unlock} from './localIdentity'
import {commitFamily,readFamily,scope} from './localDb'
import {emptyFamily} from './snapshot'
import {privacyPolicy} from '../src/privacy'
import { accrue } from './interest'
import { Clipboard, Storage, effect, Image, mount, Picker, platform, safeArea, WebView, Scroll, signal, Text, View, windowSize } from 'nsh'
import type { ScrollRef, JSX, InputRef } from 'nsh/types'
import { Button, Checkbox, DatePicker, Input } from 'nsh/base'
import { api, ApiError, loadExam, submitExam, claimExam, readChildProfiles, readFamilyProfile, readLocalFamilies, readWishImage, uploadWishImage, readTabRole, readTabSession, saveChildProfiles, saveFamilyProfile, saveLocalFamilies, saveTabRole, saveTabSession, type Book, type ChildAccount, type ChildProfile, type Dashboard, type FamilyProfile, type Forecast, type LocalFamily, type RequestItem, type Wish } from './api'
import { Spinner, pressed, Action, Art, card, Field, field, heading, Icon, money, muted, Progress, rate, row, Thumb, Avatar, between, Count, desktop, detail, Dropdown, ink, itemTitle, label, listRow, More, number, Popup, purple, Segment, shade, short, small, tiny, wide } from './design'
import { BalanceCard, categories, earnedOn, Records, Sparkline, TaskList, Trend, taskCategory, WishCard, wishLibrary } from './Book'
import { cameraInput } from './camera'
import { Learning } from './Learning'
import { demoRequest, demoToken, isDemoSession, startDemo, date as localDate } from './demo'

type Page = 'home' | 'tasks' | 'wishes' | 'ledger' | 'learn' | 'family' | 'profile'
type Auth = 'entry' | 'switch' | 'login' | 'signup' | 'verify' | 'recover' | 'reset'
type FormKind = 'child' | 'task' | 'template' | 'wish' | 'deposit' | 'withdrawal' | 'job' | 'spend' | 'transfer' | 'forecast' | 'rate' | 'name' | 'pin' | 'resetPin' | 'confirm' | 'requests' | 'notices' | 'growth' | 'templates'
type Form = { kind: FormKind; title: string; child?: string; id?: string; label?: string; path?: string; note?: string; review?: InboxItem; key: string }
type Child = Dashboard['children'][number]
type InboxItem = Dashboard['inbox'][number]

const childTabs = [{id:'home',label:'首页'},{id:'tasks',label:'任务大厅'},{id:'wishes',label:'心愿单'},{id:'ledger',label:'我的账本'},{id:'learn',label:'财商'}] as const
const parentTabs = [{id:'home',label:'首页'},{id:'tasks',label:'任务管理'},{id:'family',label:'家庭成员'},{id:'ledger',label:'家庭账本'}] as const
const blankBook: Book = { today:'', ledger:[], goals:[], tasks:[], requests:[], templates:[], progress:[] }
const kinds = { task:'任务验收', deposit:'存入申请', withdrawal:'支取申请', job:'找工作申请' }
const statusLabels: Record<string,string> = { pending:'待审批', paid:'已给钱', approved:'已同意', rejected:'已拒绝', cancelled:'已撤回' }
const resources = { task:'tasks', deposit:'deposits', withdrawal:'withdrawals', job:'jobs' }
const dayMs = 86400000
type PrivacyPolicy = {version:string;draft:boolean;emailSignup?:boolean;inAppContact?:boolean;sections:{title:string;text:string}[]}
const avatar = (index: number) => index % 2 === 0 ? 'boy' : 'girl'
const levels=[['小管家',0],['小蜜蜂',1],['小能手',500_000],['超级大富翁',1_000_000],['家庭首富',5_000_001],['至尊宝',10_000_000]] as const
const rank = (balance: number) => levels.filter(([,limit])=>balance>=limit).at(-1)?.[0]??levels[0][0]

function decimal(text: string, min = 0.01, max = 1_000_000, message = '请输入有效金额，最多保留两位小数。') {
  const normalized=text.trim().replace(/[。．]/g,'.')
  const value=Number(normalized)
  if(!/^\d+(\.\d{1,2})?$/.test(normalized)||value<min||value>max)throw new Error(message)
  return value
}
function readableError(failure:unknown, fallback:string) {
  if(failure instanceof ApiError&&failure.status>=500)return '服务暂时不可用，请稍后再试。'
  if(!(failure instanceof Error)||typeof failure.message!=='string'||!/[一-龥]/.test(failure.message))return fallback
  if(failure.message.includes('幂等键'))return '这次操作没有完成，请关闭窗口后重新提交。'
  return failure.message.replace(/冲正/g,'撤销记账')
}
function sixDigits(text: string) {
  if(!/^\d{6}$/.test(text))throw new Error('请输入六位数字 PIN。')
  return text
}
function pinInput(text: string) { return text.replace(/\D/g,'').slice(0,6) }

function App() {
  const auth = signal<Auth>('entry')
  const demo = signal(isDemoSession(readTabSession()))
  const homeGrid = () => ({display:'grid' as const,gridTemplateColumns:wide()?desktop()?'1.36fr 1fr':'1.25fr 1fr':'1fr',gap:desktop()?24:16})
  const familyProfile = signal<FamilyProfile|null>(null)
  const localFamilies = signal<LocalFamily[]>([])
  const profiles = signal<ChildProfile[]>([])
  const identity = signal('parent') // "parent" or a previously synchronized child ID
  const email = signal('')
  const useEmail = signal(false)
  const emailAvailable = signal(false)
  const recoveryCode = signal('')
  const recoveryCopied = signal(false)
  const pin = signal('')
  const demoPinHint = signal('')
  const password = signal('')
  const legacyLogin = signal(false)
  const name = signal('')
  const code = signal('')
  const token = signal(demo()?readTabSession():'')
  const role = signal(readTabRole())
  const page = signal<Page>('home')
  const dash = signal<Dashboard|null>(null)
  const account = signal<ChildAccount|null>(null)
  const book = signal<Book>(blankBook)
  const childId = signal('')
  const wishIndex = signal(0)
  const learningSection = signal(0)
  const taskTab = signal(0)
  let taskFilters={status:0,source:0}
  let ledgerFilters={kind:'all',period:0}
  let positions:Partial<Record<Page,number>>={}
  const history:Page[]=[]
  const templateSaved = signal(false)
  const form = signal<Form|null>(null)
  const title = signal('')
  const amount = signal('')
  const category = signal('other')
  const image = signal('gift')
  const imageCategory = signal('运动')
  const imageKind = signal<'builtin'|'uploaded'>('builtin')
  const photo = signal<File|null>(null)
  const photoPreview = signal('')
  const photoUrls = signal<Record<string,string>>({})
  const avatars = ['mom','boy','girl','bear','robot','star','house','pig']
  let uploaded: { file:File; id:string } | undefined
  const members = signal<string[]>([])
  const days = signal(365)
  const forecastMaxDays = () => demo()?(Date.parse('9999-12-31')-Date.parse(today()))/dayMs:3650
  const updateAllRates = signal(false)
  const forecast = signal<{days:number; input:string; extraCents:number; base:Forecast; added:Forecast}|null>(null)
  const currentForecast = () => {
    const result = forecast()
    return result?.days===days() && result.input===amount() ? result : null
  }
  const inboxTab = signal(0)
  const repeatPin = signal('')
  let pinField:InputRef|undefined
  const transfer=signal<{mode:'init'|'backup'|'restore'|'local';family:string;parent:string;account:string;cloud?:string}|null>(null)
  const lastBackup=signal('')
  let signupPin=''
  async function showFamily(address:string,family:string,parent:string){
    const data=await readFamily(family)
    const user=data?.tables.users.find(u=>u.id===parent&&u.role==='parent')
    if(!data||!user)throw new Error('未找到本机家庭。')
    const profile={email:address,displayName:user.display_name,avatarKey:user.avatar_key}
    const children=data.tables.users.filter(u=>u.role==='child').map(u=>({id:u.id,displayName:u.display_name,avatarKey:u.avatar_key}))
    const updated=[{parent:profile,children},...localFamilies().filter(f=>f.parent.email!==address)]
    localFamilies.set(updated)
    await activateFamily(updated[0])
    await saveLocalFamilies(updated)
  }
  function manual(mode:'backup'|'restore'|'local'){
    const session=localIdentity(token())
    if(session&&isParent())transfer.set({mode,family:session.family,parent:session.user,account:email()})
  }
  const operation = signal('')
  const busy = () => !!operation()
  const refreshing = signal(false)
  const refreshFailure = signal<string|null>(null)
  const error = signal('')
  const notice = signal('')
  const privacyPassword=signal('')
  const privacyKey=scope+'privacy'
  const privacyOpen = signal(false)
  const privacy = signal<PrivacyPolicy|null>(null)
  const privacyLoading = signal(false)
  const contact = signal('')
  const requestText = signal('')
  const requestSent = signal(false)
  const acceptedPrivacy = signal('')
  const viewedPrivacy = signal('')
  effect(()=>{
    if(!notice()||form())return
    const timer=setTimeout(()=>notice.set(''),3600)
    return ()=>clearTimeout(timer)
  })
  effect(()=>{
    if(form()?.kind!=='forecast')return
    const duration=days(), extraText=amount(), session=token()
    forecast.set(null)
    error.set('')
    let active=true
    const timer=setTimeout(async()=>{
      try {
        if(!Number.isInteger(duration)||duration<1||duration>forecastMaxDays())throw new Error('请选择今天之后的日期')
        const extra=extraText.trim()?decimal(extraText,0,999999,'请输入 0 至 999999 元，最多两位小数'):0
        const calculate=(extra:number)=>api<Forecast>('/api/child/forecast',{method:'POST',token:session,body:{days:duration,extra}})
        const [result,base]=await Promise.all([calculate(extra),extra?calculate(0):null])
        if(!active)return
        forecast.set({days:duration,input:extraText,extraCents:Math.round(extra*100),base:base??result,added:result})
      } catch(failure) {
        if(!active)return
        error.set(readableError(failure,'暂时算不出结果，请稍后再试。'))
      }
    },180)
    return ()=>{active=false;clearTimeout(timer)}
  })
  let scroll: ScrollRef | undefined
  let lastMutation: { formKey:string; payload:string; key:string } | undefined

  effect(()=>{
    const y=positions[page()]??0
    const timer=setTimeout(()=>scroll?.scrollTo({y,animated:false}),0)
    return ()=>clearTimeout(timer)
  })

  const isParent = () => role() === 'parent'
  const children = () => dash()?.children ?? []
  const activeChild = () => children().find(child => child.id === childId()) ?? children()[0]
  const person = () => isParent() ? activeChild() : account()
  const entries = () => book().ledger.filter(entry => entry.childId === person()?.id)
  const childTasks = () => book().tasks.filter(task => task.childId === account()?.id)
  const goals = () => book().goals.filter(goal => goal.childId === account()?.id)
  const previewGoal = () => goals()[wishIndex() % Math.max(1,goals().length)]
  const inbox = () => dash()?.inbox ?? []
  const selectedProfile = () => profiles().find(profile => profile.id === identity())
  const greeting = () => isParent() ? dash()?.family.parentDisplayName : account()?.displayName
  const today = () => book().today
  const tabs = () => isParent() ? parentTabs : childTabs

  void Promise.all([readFamilyProfile(), readChildProfiles(), readLocalFamilies()]).then(([parent, children, savedFamilies]) => {
    localFamilies.set(savedFamilies.length?savedFamilies:parent?[{parent,children}]:[])
    if(demo()) {
      void startDemo().then(data=>{familyProfile.set(data.parent);profiles.set(data.children)})
    }
    if(!dash() && !demo()) {
      const active=parent?{parent,children}:savedFamilies[0]
      familyProfile.set(active?.parent??null)
      profiles.set(active?.children??[])
      if(active&&!email())email.set(active.parent.email)
    }
  })

  function route(next: Page,back=false) {
    if(page()===next){
      scroll?.scrollTo({y:0,animated:false})
      return
    }
    if(!back){
      const index=history.indexOf(next)
      if(index>=0)history.splice(index)
      else history.push(page())
    }
    if(next==='profile'&&!back)positions.profile=0
    page.set(next)
    form.set(null)
    forecast.set(null)
    error.set('')
    notice.set('')
  }
  if(platform.os==='android')BackHandler.on('press',()=>{
    if(!token()||!history.length)return false
    route(history.pop()!,true)
    return true
  })
  function changeAuth(next: Auth) {
    if(next!=='verify')signupPin=''
    if(next==='entry') {
      if(demo())choose('parent')
      else {
        identity.set('parent')
        email.set(familyProfile()?.email??'')
      }
    }
    if(next==='signup'||next==='recover'){
      emailAvailable.set(false)
      void api<PrivacyPolicy>('/api/privacy').then(policy=>emailAvailable.set(!!policy.emailSignup)).catch(()=>{})
    }
    useEmail.set(next==='recover'&&email().includes('@'))
    auth.set(next)
    repeatPin.set('')
    pin.set('')
    password.set('')
    legacyLogin.set(false)
    code.set('')
    error.set('')
    notice.set('')
    acceptedPrivacy.set('')
    viewedPrivacy.set('')
  }
  function openPrivacy() {
    privacyOpen.set(true)
    privacyPassword.set('')
    contact.set('')
    requestText.set('')
    requestSent.set(false)
    if(token()||auth()==='entry'&&(familyProfile()||localFamilies().length)){
      privacy.set(null)
      privacyLoading.set(true)
      void Storage.getItem(privacyKey).then(raw=>privacy.set(raw?JSON.parse(raw):privacyPolicy({})))
        .catch(()=>privacy.set(privacyPolicy({}))).finally(()=>privacyLoading.set(false))
      return
    }
    if(privacyLoading())return
    privacy.set(null)
    privacyLoading.set(true)
    void api<PrivacyPolicy>('/api/privacy').then(privacy.set).catch(()=>privacy.set(null)).finally(()=>privacyLoading.set(false))
  }
  function requirePrivacyConsent() {
    const version=privacy()?.version
    if(!version||viewedPrivacy()!==version||acceptedPrivacy()!==version)throw new Error('请先查看并同意当前版本的隐私政策。')
    return version
  }
  async function activateFamily(family:LocalFamily) {
    demo.set(false)
    familyProfile.set(family.parent)
    profiles.set(family.children)
    email.set(family.parent.email)
    changeAuth('entry')
    await Promise.all([saveFamilyProfile(family.parent),saveChildProfiles(family.children)])
  }
  function choose(id: string) {
    if(id==='parent'&&!familyProfile()) { changeAuth('login'); return }
    identity.set(id)
    pinField?.focus()
    demoPinHint.set('')
    if(demo()) void startDemo().then(data=>{if(demo() && identity()===id)demoPinHint.set(id==='parent'?('pin' in data.parent&&data.parent.pin==='123456'?'123456':''):(data.children.find(item=>item.id===id)?.pin==='000000'?'000000':''))})
    pin.set('')
    error.set('')
  }
  function clearSession() {
    refreshFailure.set(null)
    form.set(null)
    logout(token())
    recoveryCode.set('')
    token.set('')
    saveTabSession('')
    saveTabRole('')
    role.set('parent')
    dash.set(null)
    account.set(null)
    book.set(blankBook)
    for(const url of Object.values(photoUrls()))URL.revokeObjectURL(url)
    photoUrls.set({})
    childId.set('')
    wishIndex.set(0)
    taskTab.set(0)
    inboxTab.set(0)
    taskFilters={status:0,source:0}
    ledgerFilters={kind:'all',period:0}
    positions={}
    route('home')
    history.length=0
    learningSection.set(0)
    changeAuth('entry')
  }
  async function run(work: () => Promise<void>, action='busy') {
    if(busy())return
    operation.set(action)
    error.set('')
    notice.set('')
    try { await work() }
    catch(failure) {
      if(token()&&failure instanceof ApiError&&failure.status===401) {
        clearSession()
        notice.set('登录已失效，请重新登录。')
      } else {
        const message=readableError(failure,'操作没有完成，请稍后再试。')
        if((failure instanceof ApiError&&failure.status===401)||(message.includes('PIN')&&message.includes('不正确'))) {
          if(form()?.kind==='pin')code.set('')
          else if(!token()) {
            pin.set('')
            if(auth()==='entry')pinField?.focus()
          }
        }
        error.set(message)
      }
    } finally { operation.set('') }
  }
  async function reload(saved='') {
    refreshing.set(true)
    try {
      await refresh()
      refreshFailure.set(null)
    } catch(failure) {
      if(failure instanceof ApiError&&failure.status===401)throw failure
      refreshFailure.set(saved)
    } finally { refreshing.set(false) }
  }
  async function refresh() {
    const options={token:token()}
    const data = api<Book>('/api/book',options)
    if(isParent()) {
      const [parent,workspace]=await Promise.all([api<Dashboard>('/api/parent/dashboard',options), data])
      book.set(workspace)
      dash.set(parent)
      profiles.set(parent.children.filter(child => child.balanceCents !== null).map(({id,displayName,avatarKey}) => ({id,displayName,avatarKey})))
      if(demo()&&familyProfile())familyProfile.set({...familyProfile()!,displayName:parent.family.parentDisplayName,avatarKey:parent.family.parentAvatarKey})
      if(!demo() && email()) familyProfile.set({ email:email(), displayName:parent.family.parentDisplayName, avatarKey:parent.family.parentAvatarKey })
      const profile=familyProfile()
      if(profile && !demo()){
        const updated=[{parent:profile,children:profiles()},...localFamilies().filter(item=>item.parent.email!==profile.email)]
        localFamilies.set(updated)
        await saveLocalFamilies(updated)
      }
      if(!demo()) await Promise.all([saveChildProfiles(profiles()),saveFamilyProfile(profile)])
      void readPhotos(workspace, options.token)
    }else{
      const [child,workspace]=await Promise.all([api<{account:ChildAccount}>('/api/child/account',options),data])
      book.set(workspace)
      account.set(child.account)
      if(demo())profiles.set(profiles().map(p=>p.id===child.account.id?{id:p.id,displayName:child.account.displayName,avatarKey:child.account.avatarKey}:p))
      void readPhotos(workspace, options.token)
    }
  }
  async function readPhotos(workspace:Book, session:string) {
    const missing=[...new Set([...workspace.goals,...workspace.requests,...workspace.ledger].flatMap(item=>
      item.imageKind==='uploaded'&&item.image&&!photoUrls()[item.image]?[item.image]:[]))]
    const urls=await Promise.all(missing.map(async id=>{
      try{return [id,await readWishImage(id,session)] as const}catch{return null}
    }))
    for(const pair of urls){
      if(!pair)continue
      const [id,url]=pair
      if(session!==token()||photoUrls()[id])URL.revokeObjectURL(url)
      else photoUrls.set({...photoUrls(),[id]:url})
    }
  }

  function resetPhoto() {
    if(photoPreview())URL.revokeObjectURL(photoPreview())
    photoPreview.set('')
    photo.set(null)
    uploaded=undefined
  }

  function choosePhoto(capture?:string) {
    void run(async()=>{
      if(capture==='error')throw new Error('无法读取图片，请换一张照片。')
      const file=capture
        ? new File([Uint8Array.from(atob(capture),c=>c.charCodeAt(0))],'wish.jpg',{type:'image/jpeg'})
        : (await Picker.pickImages({maxDimension:480,quality:0.86}))[0]?.file
      if(!file)return
      if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>5*1024*1024)
        throw new Error('请选择不超过 5 MB 的 JPEG、PNG 或 WebP 图片。')
      resetPhoto()
      photo.set(file)
      photoPreview.set(URL.createObjectURL(file))
      imageKind.set('uploaded')
    },'photo')
  }
  function login() {
    void run(async()=>{
      const address=email().trim().toLowerCase()
      const current=auth()
      if(demo() && current==='entry') {
        const session = demoToken(identity())
        await demoRequest('/api/demo/login',{token:session,body:{pin:sixDigits(pin())}})
        role.set(identity()==='parent'?'parent':'child')
        token.set(session)
      } else if(current==='entry') {
        const local=await lookupAccount(address)
        if(!local){changeAuth('login');throw new Error('请家长登录并导入旧账。')}
        const child=selectedProfile()
        token.set(await unlock(local.familyId,child?.id??local.parentId,sixDigits(pin())))
        role.set(child?'child':'parent')
        lastBackup.set(await Storage.getItem(backupKey(local.familyId))??'')
      } else {
        const byEmail=current==='signup'||current==='recover'?useEmail():address.includes('@')
        if(byEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address))throw new Error('请输入有效邮箱。')
        if(!byEmail&&!/^[a-z0-9\u4e00-\u9fff_-]{4,32}$/.test(address))throw new Error('家庭账号请用 4 至 32 个汉字、字母、数字、下划线或短横线。')
        if(current==='signup'&&pin()!==repeatPin())throw new Error('两次输入的 PIN 不一致')
        const account:Record<string,string>=byEmail?{email:address}:{account:address}
        const signup=current==='signup'?{...account,pin:sixDigits(pin()),displayName:name(),password:password(),timezone:new Intl.DateTimeFormat().resolvedOptions().timeZone,privacyVersion:requirePrivacyConsent()}:null
        if(byEmail&&(current==='signup'||current==='recover')) {
          await api(current==='signup'?'/api/auth/signup/request':'/api/auth/recover/request',{method:'POST',body:signup??account})
          signupPin=current==='signup'?pin():''
          changeAuth(current==='signup'?'verify':'reset')
          return
        }
        const reset=current==='reset'||current==='recover'
        const recoveryPin=reset?sixDigits(pin()):''
        const response=await api<CloudLogin & {policy?:PrivacyPolicy}>(signup?'/api/auth/signup/family':current==='verify'?'/api/auth/signup/verify':reset?'/api/auth/recover/verify':'/api/auth/login',{
          method:'POST',body:signup??(current==='verify'?{email:address,code:code()}:reset
            ?{...account,code:code(),pin:recoveryPin,password:password()}
            :current==='login'&&!legacyLogin()?{...account,password:password()}
            :{...account,pin:sixDigits(pin()),unlock:familyProfile()?.unlock??''}),
        })
        if(response.policy)await Storage.setItem(privacyKey,JSON.stringify(response.policy)).catch(()=>{})
        const {user}=response
        if(user.role!=='parent')throw new Error('需要家长身份。')
        recoveryCopied.set(false)
        recoveryCode.set(response.recoveryCode??'')
        if(reset)await recoverParentPin(user.familyId,user.id,recoveryPin)
        if(!signup&&current!=='verify'){
          changeAuth('entry')
          transfer.set({mode:'init',account:address,family:user.familyId,parent:user.id,cloud:response.token})
          return
        }
        const localPin=signup?pin():signupPin
        signupPin=''
        await commitFamily(user.familyId,0,emptyFamily(user.familyId,user.id,user.displayName,new Intl.DateTimeFormat().resolvedOptions().timeZone))
        await setupLocalPins(address,user.familyId,user.id,{[user.id]:localPin})
        await showFamily(address,user.familyId,user.id)
        token.set(await unlock(user.familyId,user.id,localPin))
        role.set('parent')
        lastBackup.set('')
      }
      pin.set('')
      repeatPin.set('')
      password.set('')
      code.set('')
      name.set('')
      saveTabSession(demo()?token():'')
      saveTabRole(role())
      route('home')
      await reload('已登录')
    },'login')
  }
  function enterDemo() {
    void run(async()=>{
      const data = await startDemo()
      demo.set(true)
      familyProfile.set(data.parent)
      profiles.set(data.children)
      changeAuth('entry')
    })
  }
  function leaveDemo() {
    clearSession()
    demo.set(false)
    void Promise.all([readFamilyProfile(),readChildProfiles()]).then(([parent,children])=>{familyProfile.set(parent);profiles.set(children);email.set(parent?.email??'')})
  }
  function switchIdentity() {
    void run(async()=>{
      if(demo())await api('/api/auth/logout',{method:'POST',token:token()})
      clearSession()
    })
  }

  function open(kind:FormKind, label:string, options:Partial<Form>={}, initial:{title?:string; amount?:string; category?:string; image?:string; imageKind?:'uploaded'|'builtin'}={}) {
    form.set({kind,title:label,key:crypto.randomUUID(),...options})
    acceptedPrivacy.set('')
    viewedPrivacy.set('')
    repeatPin.set('')
    title.set(initial.title??'')
    amount.set(initial.amount??'')
    templateSaved.set(false)
    category.set(initial.category??'chore')
    resetPhoto()
    image.set(initial.image??(kind==='name'?currentAvatar(options.child):kind==='child'?'girl':'ball'))
    imageKind.set(initial.imageKind??'builtin')
    imageCategory.set('运动')
    members.set(options.child?[options.child]:[])
    pin.set('')
    code.set('')
    days.set(365)
    updateAllRates.set(false)
    forecast.set(null)
    lastMutation=undefined
    error.set('')
    notice.set('')
  }
  function confirm(label:string,path:string,note:string,options:Partial<Form>={}) {
    open('confirm',label,{path,note,...options})
  }
  function confirmReview(item:InboxItem, approve:boolean) {
    const label=item.kind==='task'?(approve?'验收发奖':'打回重做'):item.kind==='withdrawal'&&approve?'已给钱，确认扣账':approve?'同意申请':'拒绝申请'
    const note=item.kind==='withdrawal'&&approve?'请在实际给钱后确认，预扣金额将计入累计支出。':item.kind==='deposit'&&approve&&!demo()?'请先确认已收到现金，再记入孩子本金。':''
    confirm(label,`/api/${resources[item.kind]}/${item.id}/${approve?'approve':'reject'}`,note,{review:item,label:!approve&&(demo()||item.kind==='task')?'原因':undefined})
  }
  function currentAvatar(child?:string) { return child ? children().find(item=>item.id===child)?.avatarKey??'boy' : (isParent()?dash()?.family.parentAvatarKey??'mom':account()?.avatarKey??'boy') }
  function editWish(goal?:Wish) {
    open('wish',goal?'编辑心愿':'添加心愿',{id:goal?.id},{title:goal?.title,amount:goal?String(goal.targetCents/100):'',image:goal?.image,imageKind:goal?.imageKind})
  }
  function selectMember(id:string) {
    members.set(members().includes(id)?members().filter(member=>member!==id):[...members(),id])
  }
  function saveTaskTemplate() {
    void run(async()=>{
      if(!title().trim())throw new Error('请输入任务内容')
      await api('/api/book/templates',{method:'POST',token:token(),key:form()!.key,body:{title:title().trim(),category:category(),reward:decimal(amount())}})
      templateSaved.set(true)
      await reload('模板已保存')
      if(refreshFailure())error.set('模板已保存，数据刷新失败。关闭后可重新刷新。')
    },'template')
  }
  function receipt(current:Form,path:string,amount:number) {
    const sum=money(Math.round(amount*100))
    const item=current.review
    if(item) {
      const value=money(item.amountCents)
      if(path.endsWith('/reject'))return item.kind==='task'?'已打回，请孩子重做':item.kind==='withdrawal'?'已拒绝支取，已释放 '+value:'已拒绝'+kinds[item.kind]
      switch(item.kind){
        case 'task':return '验收通过，已发放 '+value
        case 'withdrawal':return '已确认给钱，已扣款 '+value
        case 'deposit':return '已确认存入 '+value+'，已计入本金'
        case 'job':return '已同意申请，已生成任务'
      }
    }
    switch(current.kind){
      case 'deposit':return isParent()?'已存入本金 '+sum:'已申请存入 '+sum+'，等待家长确认'
      case 'withdrawal':return '已预留 '+sum+'，等待家长给钱'
      case 'spend':return '已记支出 '+sum
      case 'transfer':return '已转入本金 '+sum
      case 'job':return '已申请工作，等待家长确认'
      case 'task':return isParent()?'任务已发布':'任务已创建'
      case 'wish':return current.id?'心愿已更新':'心愿已添加'
      case 'child':return '已添加孩子'
      case 'template':return '模板已保存'
      case 'rate':return '利率已保存'
      case 'name':return '资料已保存'
      case 'resetPin':case 'pin':return 'PIN 已更新'
      case 'confirm':
        if(path.endsWith('/submit'))return '已提交，等待家长验收，待发奖励 '+money(selectedTask()?.rewardCents)
        if(path.endsWith('/withdrawals'))return '已申请兑换，已预留 '+money(selectedWish()?.targetCents)+'，等待家长给钱'
        if(path.endsWith('/cancel'))return path.startsWith('/api/withdrawals/')?'已撤回申请，预留金额已释放':'已撤回申请'
        if(path.endsWith('/reverse'))return '已撤销这笔记账'
        if(path==='/api/demo/next-day')return '已推进一天，利息已结算'
        return current.title+'成功'
      default:return '已保存'
    }
  }
  function completeForm() {
    void run(async()=>{
      const current=form()
      if(!current)return
      const own=account()?.id
      const child=current.child??own
      let path=current.path??''
      let body:Record<string,string|number>={}
      switch(current.kind) {
        case 'child':
          path='/api/children'; body={displayName:title(),pin:sixDigits(pin()),avatar:image()}
          if(!demo())body.guardianPrivacyVersion=requirePrivacyConsent()
          break
        case 'task':
          if(isParent()&&!members().length)throw new Error('请至少选择一个孩子。')
          if(!isParent()&&!own)throw new Error('请选择孩子账户。')
          path=isParent()?'/api/tasks/dispatch':`/api/children/${own}/tasks`
          body={title:title(),reward:decimal(amount()),category:category()}
          if(isParent())body.children=JSON.stringify(members())
          break
        case 'template':
          path=current.id?`/api/book/templates/${current.id}/edit`:'/api/book/templates'
          body={title:title(),reward:decimal(amount()),category:category()}; break
        case 'wish':
          path=current.id?`/api/book/goals/${current.id}/edit`:'/api/book/goals'
          if(!title().trim())throw new Error('请填写心愿名称。')
          body={title:title(),amount:decimal(amount()),image:image(),imageKind:imageKind()}
          const selectedPhoto=photo()
          if(imageKind()==='uploaded'&&selectedPhoto){
            if(uploaded?.file!==selectedPhoto)uploaded={file:selectedPhoto,id:await uploadWishImage(selectedPhoto,token())}
            body.image=uploaded.id
          }
          break
        case 'deposit':
          path=isParent()?`/api/children/${child}/deposits`:'/api/book/deposits'
          body={amount:decimal(amount()),[isParent()?'title':'reason']:title()}; break
        case 'spend': path=`/api/children/${child}/spend`; body={amount:decimal(amount()),title:title()}; break
        case 'withdrawal': path=`/api/children/${child}/withdrawals`; body={amount:decimal(amount()),reason:title()}; break
        case 'job': path='/api/book/jobs'; body={title:title(),amount:decimal(amount())}; break
        case 'transfer': path=`/api/children/${child}/transfers`; body={amount:decimal(amount())}; break
        case 'rate':
          path=`/api/book/settings/${current.child??'_'}/rate`
          if(!/^\d+(\.\d{1,4})?$/.test(amount())||Number(amount())>100)throw new Error('年利率须在 0% 至 100% 之间。')
          body={ppm:Math.round(Number(amount())*10000),all:updateAllRates()?1:0}; break
        case 'name': path=`/api/book/settings/${current.child??'_'}/name`; body={title:title(),avatar:image()}; break
        case 'resetPin':
          if(pin()!==repeatPin())throw new Error('两次输入的 PIN 不一致')
          path='/api/demo/reset-pin'; body={childId:current.child!,pin:sixDigits(pin())}; break
        case 'pin':
          if(pin()!==repeatPin())throw new Error('两次输入的新 PIN 不一致。')
          path='/api/auth/pin'; body={oldPin:sixDigits(code()),newPin:sixDigits(pin())}; break
        case 'confirm':
          if(current.label) {
            if(!title().trim())throw new Error('请填写原因')
            body.reason=title().trim()
          }
          if(path==='/api/demo/remove-child')body.childId=current.child!
          if(current.id&&path.endsWith('/withdrawals'))body.goalId=current.id
          break
        default:return
      }
      const saved=receipt(current,path,Number(body.amount))
      const payload=JSON.stringify({path,body})
      if(lastMutation?.formKey!==current.key||lastMutation.payload!==payload)lastMutation={formKey:current.key,payload,key:crypto.randomUUID()}
      await api(path,{method:'POST',token:token(),key:lastMutation.key,body})
      if(current.review&&path.endsWith('/approve'))Haptics.notification('success')
      else if(path.endsWith('/submit')||current.kind==='wish')Haptics.impact('light')
      form.set(null)
      resetPhoto()
      pin.set('')
      code.set('')
      if(current.kind==='wish')wishIndex.set(0)
      if(path==='/api/demo/remove-child')route('family')
      if(path==='/api/demo/reset')route('home')
      await reload(saved)
      if(!refreshFailure())notice.set(saved+(path.endsWith('/withdrawals')?' · 可用余额 '+money(account()?.availableCents):''))
    },'submit')
  }
  function cancelRequest(item: Pick<RequestItem,'id'|'kind'|'title'>) {
    const path=item.kind==='withdrawal'?`/api/withdrawals/${item.id}/cancel`:`/api/book/${resources[item.kind]}/${item.id}/cancel`
    const amount=book().requests.find(request=>request.id===item.id)?.amountCents
    confirm('撤回申请',path,'撤回「'+item.title+'」？'+(item.kind==='withdrawal'?'将释放预扣金额 '+money(amount)+'。':''))
  }
  const startTask = (child?:Child) => open('task',isParent()?'发布任务':'新建任务',{child:child?.id})
  const startDeposit = (child?:Child) => open('deposit',child?child.displayName+' · 存入本金':'申请存入',{child:child?.id,note:child?'存入金额将计入本金。':'将交给家长的现金存入本金，家长确认后入账。'})
  const startSpend = (child:Child) => open('spend',child.displayName+' · 记一笔支出',{child:child.id,note:'可用余额 '+money(child.availableCents)})
  const withdrawalNote = () => '可用余额 '+money(account()?.availableCents)+'。提交后会先留出这笔钱，等家长给钱后再扣款。'
  const startWithdraw = () => open('withdrawal','申请支取',{note:withdrawalNote()})
  const startForecast = () => open('forecast','未来能攒多少钱？',{},{amount:'100'})
  const submitTask = (id:string) => confirm('提交验收',`/api/tasks/${id}/submit`,'完成后提交给家长，验收通过后奖励立即到账。',{id})
  const profile = (child?:Child) => open('name',child?'管理孩子':'个人资料',{child:child?.id},{title:child?.displayName??greeting()})
  const editPin = () => open('pin','修改 PIN')
  const templates = () => open('templates','任务模板')
  const close = () => { form.set(null); resetPhoto(); error.set('');notice.set('') }
  const viewTitle = (text:string) => <Text class="font-extrabold tracking-[-1px] text-[#202338]" style={{fontSize:wide()?32:26,lineHeight:wide()?43:35}}>{text}</Text>
  const PageHeading = (props:{text:string; children?:JSX.Element}) => <View class={between+' flex-wrap'} style={{paddingTop:wide()?32:15,paddingBottom:wide()?24:20,paddingHorizontal:wide()?2:0}}>
    {viewTitle(props.text)}{props.children}
  </View>
  const visibleInbox = () => inbox().filter(item=>(page()!=='profile'||item.childId===person()?.id)&&(page()!=='tasks'||!inboxTab()||(inboxTab()===2)===(item.kind==='task')))
  const tasksWithNews = () => childTasks().filter(task=>task.status!=='pending'||!!task.rejectReason)
  const requested = () => book().requests.filter(item=>!isParent()||page()==='tasks'||item.childId===person()?.id)
  const pending = () => isParent()?inbox().length:book().requests.filter(item=>item.status==='pending').length+childTasks().filter(task=>task.status==='submitted').length
  const daily = (ppm:number) => Math.expm1(Math.log1p(ppm/1_000_000)/365)
  const tomorrow = () => new Date(Date.parse(today()+'T00:00:00Z')+86400000).toISOString().slice(0,10)
  const estimatedInterest = (child:Child|undefined, transfer=0) => money(accrue(
    (child?.principalCents??0)+transfer,child?.nextAnnualRatePpm??child?.annualRatePpm??0,child?.remainder).paid)
  const transferAmount = () => Math.round((Number(amount())||0)*100)
  const nextDay = () => confirm('演示下一天','/api/demo/next-day','将演示日期推进到 '+tomorrow()+'，按每位孩子的年利率结息，收益自动转入本金。此操作会保存到当前演示家庭。')

  if(token())void run(()=>reload())

  const requestImage = (id:string) => book().requests.find(item=>item.id===id)?.image??book().goals.find(goal=>goal.pending===id)?.image??'wallet'
  const ReviewButtons = (props:{item:InboxItem}) => <View class="ml-auto flex-row" style={{gap:small()?6:desktop()?10:7}}>
    <Action compact label={props.item.kind==='task'?'打回':'拒绝'} tone="danger" press={()=>confirmReview(props.item,false)}/>
    <Action compact label={props.item.kind==='task'?'验收发奖':props.item.kind==='withdrawal'?'已给钱，确认扣账':'同意'} primary press={()=>confirmReview(props.item,true)}/>
  </View>
  const Requests = () => <View>
    <If when={!requested().length&&(form()?.kind!=='notices'||!tasksWithNews().length)}><Text class="py-8 text-center text-[15px] leading-[22.5px] text-[#777f98]">{form()?'暂时没有消息':'还没有申请'}</Text></If>
    <Each of={requested()} key={(item:RequestItem)=>item.kind+item.id}>{(item,index)=>
      <View class="flex-row flex-wrap items-center" style={listRow(index()===requested().length-1&&(form()?.kind!=='notices'||!tasksWithNews().length))}>
        <Thumb name={requestImage(item().id)} photo={photoUrls()[requestImage(item().id)]}/>
        <View class="flex-1" style={{minWidth:small()?100:128}}>
          <Text class={itemTitle()}>{item().title}</Text>
          <Text class={detail()}>{[isParent()?children().find(child=>child.id===item().childId)?.displayName:null,kinds[item().kind].replace('申请',''),money(item().amountCents)].filter(Boolean).join(' · ')}</Text>
          <Text class={detail()}>{item().createdAt.replace('T',' ').slice(0,16)+' · '+(item().status==='pending'&&item().kind==='withdrawal'?'已预扣':statusLabels[item().status]??'状态待确认')}</Text>
          <If when={item().rejectReason}><Text class={detail()} style={{color:'#b93a53'}}>{item().rejectReason}</Text></If>
        </View>
        <If when={item().status==='pending'&&!isParent()}><Action compact label="撤回" press={()=>cancelRequest(item())}/></If>
        <If when={item().status==='pending'&&isParent()}>
          <ReviewButtons item={{...item(),description:item().title,queuedAt:item().createdAt}}/>
        </If>
      </View>}
    </Each>
    <If when={form()?.kind==='notices'}>
      <Each of={tasksWithNews()} key={task=>task.id}>{(task,index)=>
        <View class="flex-row items-center" style={listRow(index()===tasksWithNews().length-1)}>
          <Thumb name={taskCategory(task()).image}/>
          <View class="flex-1"><Text class={itemTitle()}>{task().title}</Text><Text class={detail()}>{task().rejectReason?'请重做 · '+task().rejectReason:task().status==='submitted'?'已提交，等待验收':task().status==='completed'?'已发奖 +'+money(task().rewardCents):'家长已撤销'}</Text></View>
        </View>}
      </Each>
    </If>
  </View>

  const Approvals = () => <View class={card()} style={{boxShadow:shade}}>
    <View class={between+' flex-wrap'}>
      <View class="flex-row items-center gap-[7px]"><Text class={heading()}>待我处理</Text><Count value={visibleInbox().length}/></View>
      <If when={page()==='tasks'}><Segment labels={['全部','申请','验收']} selected={inboxTab()} select={inboxTab.set}/></If>
    </View>
    <If when={!visibleInbox().length}><Text class={muted()+' py-8 text-center'}>全部处理完了</Text></If>
    <Each of={visibleInbox()} key={(item:InboxItem)=>item.kind+item.id}>{(item,index)=>
      <View class="flex-row flex-wrap items-center" style={listRow(index()===visibleInbox().length-1)}>
        <Thumb name={item().kind==='task'?taskCategory(book().tasks.find(task=>task.id===item().id)).image:requestImage(item().id)} photo={photoUrls()[requestImage(item().id)]}/>
        <View class="min-w-[100px] flex-1"><Text class={itemTitle()}>{item().description}</Text>
          <Text class={detail()}>{[children().find(child=>child.id===item().childId)?.displayName,kinds[item().kind],money(item().amountCents)].filter(Boolean).join(' · ')}</Text>
        </View>
        <ReviewButtons item={item()}/>
      </View>}
    </Each>
  </View>

  const Family = () => <View class={card()} style={{boxShadow:shade}}>
    <View class={between}>
      <View class="flex-row items-center gap-[7px]"><Text class={heading()}>孩子账户</Text><Count value={children().length}/></View>
      <Action icon="plus" label="添加" press={()=>open('child','添加孩子')} tone="plain"/>
    </View>
    <If when={!children().length}><Text class={muted()+' py-8 text-center'}>添加孩子，开始记录第一笔零花钱</Text></If>
    <Each of={children()} key={(child:Child)=>child.id}>{(child,index)=>
      <View class="mt-[18px] rounded-[22px] border border-[#edf0f8]" style={{padding:desktop()?18:12}}>
        <Button activeStyle={pressed} class={row} onPress={()=>{childId.set(child().id);route('profile')}}>
          <Avatar name={child().avatarKey??avatar(index())}/>
          <View class="flex-1"><Text class="text-[15px] font-bold leading-[22.5px] text-[#202338]">{child().displayName}</Text><Text class="mt-[2px] text-[12.5px] font-medium leading-[19px] text-[#62657d]">{rank(child().balanceCents??0)}</Text></View>
          <If when={!tiny()}><Sparkline entries={book().ledger.filter(item=>item.childId===child().id)} balance={child().balanceCents??0} today={today()}/></If>
          <Text style={{...number,color:ink,fontSize:small()?16:desktop()?20:17}}>{money(child().balanceCents)}</Text><Icon name="next" tone={ink}/>
        </Button>
        <View class="mt-4 mb-[9px]"><Progress track="#ffd7a1" value={100*(child().principalCents??0)/Math.max(1,child().balanceCents??0)}/></View>
        <View class={between+' flex-wrap'}>
          <Text class="text-[#777f98]" style={{fontSize:small()?12:13,lineHeight:small()?18:19.5}}>{'本金 '+short(child().principalCents)+' · 收益 '+short(child().earningsCents)}</Text>
          <Text class="text-[#777f98]" style={{fontSize:small()?12:13,lineHeight:small()?18:19.5}}>{'年利率 '+rate(child().annualRatePpm??0)}</Text>
        </View>
        <View class={between+' mt-3 flex-wrap'}>
          <Text class="text-[#777f98]" style={{fontSize:small()?12:13}}>{'累计支出 '+short(child().spentCents)}</Text>
          <View class={row+' ml-auto'}>
            <Action label="存入" tone="plain" press={()=>startDeposit(child())}/>
            <Action label="记支出" tone="plain" press={()=>startSpend(child())}/>
            <Button activeStyle={pressed} class="h-[34px] justify-center rounded-[13px] bg-[#efecff] px-3" onPress={()=>profile(child())}><Text class="text-[14px] font-semibold text-[#7153dc]">管理</Text></Button>
          </View>
        </View>
      </View>}
    </Each>
  </View>
  const tiles = [['#ede8ff','#524192'],['#ffeddf','#8c411b'],['#dff5ef','#21695b']]
  const Settings = () => <View class={card()} style={{boxShadow:shade}}>
    <View class={between}><Text class={heading()}>家庭设置</Text><Action label="家长资料" tone="plain" press={()=>profile()}/></View>
    <View class="my-5 flex-row" style={{gap:desktop()?12:8}}>
      <Each of={[
        {name:'plant',label:'年利率 '+rate(dash()?.family.defaultAnnualRatePpm??70000),press:()=>open('rate','家庭利率',{note:'默认利率用于新增孩子。保留现有孩子的专属利率，或勾选下方选项统一调整。'},{amount:String((dash()?.family.defaultAnnualRatePpm??70000)/10000)})},
        {name:'books',label:'任务模板',press:templates},
        ...(demo()?[{name:'house',label:'恢复初始演示数据',press:()=>confirm('恢复演示数据','/api/demo/reset','将用初始演示数据覆盖当前家庭的孩子、任务、利率及账本，保留家长登录信息。')}]:[]),
      ]} key={item=>item.name}>{(item,i)=>
        <Button activeStyle={pressed} class="flex-1 items-center gap-[7px] py-4" style={{backgroundColor:tiles[i()][0],borderRadius:desktop()?20:16}} onPress={()=>item().press()}>
          <Art name={item().name} class={desktop()?'h-12 w-12':'h-[38px] w-[38px]'} style={{filter:'drop-shadow(0px 4px 5px #52597622)'}}/>
          <Text class="text-center font-semibold" style={{color:tiles[i()][1],fontSize:small()?12:14,lineHeight:small()?18:21}}>{item().label}</Text>
        </Button>}
      </Each>
    </View>
    <View class={between+' flex-wrap'}><Text class={muted()}>{'已结息至 '+(dash()?.family.lastInterestDate??'')}</Text><If when={demo()}><More label="演示下一天" press={nextDay}/></If></View>
  </View>

  const Home = () => <View>
    <View class="flex-row flex-wrap items-center" style={{paddingTop:wide()?32:15,paddingBottom:wide()?24:20,paddingHorizontal:wide()?2:0}}>
      {viewTitle('嗨，'+(greeting()??'')+'！')}
      <Art name="wave" class={wide()?'h-[37px] w-[37px]':'h-[30px] w-[30px]'} style={{marginLeft:2,marginRight:tiny()?6:14,transform:'rotate(8deg)'}}/>
      <If when={!isParent()}>
        <Button activeStyle={pressed} class="flex-row items-center gap-[5px] rounded-full bg-[#fff2d5] py-[5px]" style={{paddingHorizontal:tiny()?8:11}} onPress={()=>open('growth','称号成长')}><Art name="trophy" class="h-5 w-5"/><Text class="font-semibold text-[#a66314]" style={{fontSize:wide()?13:12,lineHeight:wide()?19.5:18}}>{rank(account()?.balanceCents??0)}</Text></Button>
      </If>
      <If when={wide()}><View class="ml-auto flex-row items-center gap-2"><Icon name="calendar" tone="#737b94" size={18}/><Text class="text-[15px] text-[#737b94]">{new Date((today()||new Date().toISOString().slice(0,10))+'T12:00:00').toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'}).replace('星期','　星期')}</Text></View></If>
    </View>
    <If when={isParent()} else={
      <View style={homeGrid()}>
        <BalanceCard title="我的余额" cents={account()?.balanceCents??0} ppm={account()?.annualRatePpm??0}
          summary={account()?.heldCents?'可用 '+money(account()?.availableCents)+' · 预扣 '+short(account()?.heldCents):'今日收入　+'+money(earnedOn(entries(),today()))}
          first="存入" doFirst={()=>startDeposit()} second="支取" doSecond={startWithdraw}/>
        <If when={!!previewGoal()} else={
          <View class="min-h-[190px] justify-between rounded-[23px] bg-[#eee8ff] p-5">
            <Text class={heading()}>我的心愿</Text><Text class={muted()+' text-center'}>还没有心愿</Text>
            <Action primary label="添加心愿" press={()=>editWish()}/>
          </View>
        }>
          <WishCard wish={previewGoal()!} photo={photoUrls()[previewGoal()?.image??'']} preview balance={account()?.balanceCents??0} available={account()?.availableCents??0} seeAll={()=>route('wishes')} tone={wishIndex()} choices={goals()} selected={wishIndex()} select={wishIndex.set}/>
        </If>
        <TaskList items={childTasks()} preview busy={busy()} seeAll={()=>route('tasks')} submit={submitTask}/>
        <Trend entries={entries()} today={today()} balance={account()?.balanceCents??0}/>
      </View>
    }>
      <View style={{...homeGrid(),alignItems:'start'}}>
        <View class="gap-5">
          <BalanceCard title="家庭总余额（元）" cents={children().reduce((sum,child)=>sum+(child.balanceCents??0),0)}
            summary={children().length+' 个孩子 · '+inbox().length+' 项待处理'} first="发任务" hideFirst={!children().length} doFirst={()=>startTask()} second="添加孩子" doSecond={()=>open('child','添加孩子')}/>
          <View class="flex-row" style={{gap:desktop()?12:8}}>
            <Each of={['待审批申请','待验收任务','进行中任务']} key={(text:string)=>text}>{(text,i)=>
              <Button activeStyle={pressed} class="flex-1 items-center gap-[7px] py-4" style={{backgroundColor:tiles[i()][0],borderRadius:desktop()?20:16}} onPress={()=>{positions.tasks=0;route('tasks');taskTab.set(i()===2?1:0);taskFilters={status:i()===2?1:0,source:0};inboxTab.set(i()===2?0:i()+1)}}>
                <Text class="font-semibold" style={{fontSize:desktop()?14:13,lineHeight:20,color:tiles[i()][1]}}>{text()}</Text>
                <Text class="font-bold" style={{fontSize:small()?21:24,lineHeight:small()?23:26,color:tiles[i()][1]}}>{i()===2?book().tasks.filter(task=>task.status==='pending').length:inbox().filter(item=>(item.kind==='task')===(i()===1)).length}</Text>
              </Button>}
            </Each>
          </View>
          <Approvals/>
        </View>
        <View class="gap-5"><Family/><Settings/></View>
      </View>
    </If>
  </View>

  const Tasks = () => <View>
    <PageHeading text={isParent()?'任务管理':'任务大厅'}>
      <If when={!isParent()||!!children().length}><Action icon="plus" label={isParent()?'发任务':'新建任务'} primary press={()=>startTask()}/></If>
    </PageHeading>
    <View class="gap-5">
      <If when={isParent()} else={
        <View class="gap-5">
          <TaskList items={childTasks()} filters={taskFilters} busy={busy()} submit={submitTask}/>
          <View class={card()+' '+between} style={{boxShadow:shade}}>
            <Text class="text-[17px] font-bold text-[#202338]">想接新任务？</Text>
            <Action label="申请找工作" press={()=>open('job','申请找工作',{note:'家长同意后会生成一项待完成的任务。'})}/>
          </View>
        </View>
      }>
        <View class={between+' flex-wrap'}>
          <Segment labels={['待处理 '+inbox().length,'全部任务','申请记录']} selected={taskTab()} select={index=>{taskTab.set(index);inboxTab.set(0)}}/>
          <Action label="任务模板" tone="plain" press={templates}/>
        </View>
        <If when={taskTab()===0}><Approvals/></If>
        <If when={taskTab()===1}><ManagedTasks/></If>
        <If when={taskTab()===2}><View class={card()} style={{boxShadow:shade}}><Text class={heading()}>申请记录</Text><Requests/></View></If>
      </If>
    </View>
  </View>
  const ManagedTasks = () => <TaskList busy={busy()} filters={page()==='tasks'?taskFilters:undefined} items={book().tasks.filter(task=>page()!=='profile'||task.childId===person()?.id)}
    childName={id=>children().find(child=>child.id===book().tasks.find(task=>task.id===id)?.childId)?.displayName??''}
    review={(id,approve)=>{const item=inbox().find(item=>item.id===id&&item.kind==='task');if(item)confirmReview(item,approve)}}
    revoke={id=>{
      const task=book().tasks.find(item=>item.id===id)!
      confirm('撤销任务',`/api/book/tasks/${id}/revoke`,'撤销 '+children().find(item=>item.id===task.childId)?.displayName+' 的「'+task.title+'」？此任务将停止验收和发奖。')
    }}/>

  const Wishes = () => <View>
    <PageHeading text="心愿单"><Action icon="plus" label="添加心愿" primary press={()=>editWish()}/></PageHeading>
    <If when={!goals().length}><Text class={muted()+' py-8 text-center'}>添加你的第一个心愿吧</Text></If>
    <View style={{display:'grid',gridTemplateColumns:wide()?'1fr 1fr':'1fr',gap:20}}>
      <Each of={goals()} key={(wish:Wish)=>wish.id}>{(goal,index)=>
        <WishCard tone={index()} wish={goal()} photo={photoUrls()[goal().image]} balance={account()?.balanceCents??0} available={account()?.availableCents??0}
          edit={()=>editWish(goal())} remove={()=>confirm('删除心愿',`/api/book/goals/${goal().id}/archive`,'确定删除「'+goal().title+'」？')}
          redeem={()=>confirm('申请兑换',`/api/children/${account()?.id}/withdrawals`,withdrawalNote(),{id:goal().id})}
          cancel={()=>{const id=goal().pending;if(id)cancelRequest({id,kind:'withdrawal',title:goal().title})}}/>}
      </Each>
    </View>
  </View>

  const levelIndex = () => levels.findIndex(level=>level[0]===rank(person()?.balanceCents??0))
  const nextLevel = () => levels[levelIndex()+1]
  const Growth = () => <View>
    <View class={row}><Thumb name="trophy"/><View class="flex-1">
      <Text class={heading()}>{rank(person()?.balanceCents??0)}</Text>
      <Text class={detail()}>{nextLevel()?'再攒 '+money(nextLevel()[1]-(person()?.balanceCents??0))+' 升级为'+nextLevel()[0]:'已达到最高称号'}</Text>
    </View></View>
    <Each of={levels} key={(item:typeof levels[number])=>item[0]}>{(item,i)=>
      <View class="mt-[6px] flex-row items-center gap-3 rounded-[14px] p-[11px]" style={{backgroundColor:levelIndex()===i()?'#f0edff':'transparent'}}>
        <View class="h-[27px] w-[27px] items-center justify-center rounded-full" style={{backgroundColor:levelIndex()===i()?purple:'#f1f3fa'}}>
          <If when={levelIndex()>=i()} else={<Text class="text-[13px] text-[#69708b]">{i()+1}</Text>}><Icon name="check" size={16} tone={levelIndex()===i()?'#ffffff':'#69708b'}/></If>
        </View>
        <Text class="flex-1 text-[15px]" style={{color:levelIndex()===i()?'#654ac8':'#69708b',fontWeight:levelIndex()===i()?700:400}}>{item()[0]}</Text>
        <Text class="text-[15px] font-bold" style={{color:levelIndex()===i()?'#654ac8':'#69708b'}}>{short(item()[1])}</Text>
      </View>}
    </Each>
  </View>
  const ForecastBanner = (props:{current?:boolean}) => <View class={row+' rounded-[17px] bg-[#ffebdc] px-[15px] py-3'} style={{backgroundImage:'linear-gradient(110deg, #fff3df, #ffebdc)'}}>
    <Art name="plant" class="h-[42px] w-[42px]" style={{filter:'drop-shadow(0px 4px 4px #a7652922)'}}/>
    <If when={props.current} else={<View class="flex-1 flex-row items-center">
      <Text class="flex-1 text-[15px] font-semibold text-[#7b4321]">未来能攒多少钱？</Text>
      <Text class="text-[14px] font-bold text-[#914614]">算一算</Text><Icon name="next" tone="#7b4321" size={16}/>
    </View>}>
      <View class="flex-1"><Text class="text-[15px] leading-[30px] text-[#7b4321]">现在有 <Text class="text-[20px] font-bold">{money(person()?.balanceCents)}</Text></Text>
        <Text class="text-[13px] leading-[19.5px] text-[#7b4321]">{'本金 '+money(person()?.principalCents)+' · 年利率 '+rate(person()?.annualRatePpm??0)}</Text></View>
    </If>
  </View>
  const Metrics = () => <View class={card()} style={{boxShadow:shade}}>
    <View class={between}>
      <Text class={heading()}>{isParent()?person()?.displayName+'的账户':'账户详情'}</Text>
      <Action label="申请记录" tone="plain" press={()=>open(isParent()?'requests':'notices',isParent()?'申请记录':'我的消息')}/>
    </View>
    <If when={!isParent()}><Button activeStyle={pressed} class="mt-[18px]" onPress={startForecast}><ForecastBanner/></Button></If>
    <View class="my-5" style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:wide()?20:12}}>
      <Each of={[
        ['总余额',person()?.balanceCents],['可用余额',person()?.availableCents],['本金',person()?.principalCents],
        ['收益',person()?.earningsCents],['预扣中',person()?.heldCents],['累计支出',person()?.spentCents],
      ] as const} key={(metric:readonly [string,number|null|undefined])=>metric[0]}>{(metric,i)=>
        <View class="gap-1 rounded-[20px]" style={{padding:small()?13:18,backgroundColor:i()%2?'#edf7ff':'#f7f6ff'}}>
          <Text class={muted()} style={{lineHeight:22.5}}>{metric()[0]}</Text>
          <Text class="mb-1 text-[#202338]" style={{...number,fontSize:small()?18:23,lineHeight:small()?27:34.5}}>{money(metric()[1])}</Text>
        </View>}
      </Each>
    </View>
    <View class="gap-[7px] rounded-[18px] bg-[#ebf8f4]" style={{padding:small()?12:16}}>
      <View class={between}>
        <Text class="text-[15px] font-bold leading-[23px] text-[#1c6655]">{'年利率 '+rate(person()?.annualRatePpm??0)}</Text>
        <Action label={isParent()?'调整利率':'收益转本金'} color="#1c6655" tone="plain" press={()=>isParent()
          ?open('rate','调整个人利率',{child:person()?.id,note:'只调整 '+person()?.displayName+' 的利率，下一次结息生效。'},{amount:String((person()?.annualRatePpm??0)/10_000)})
          :open('transfer','收益转本金')}/>
      </View>
      <Text class="text-[13px] leading-[19.5px] text-[#1c6655]">明日预计入账 <Text class="font-bold">{estimatedInterest(person())}</Text> · 不足一分继续累计</Text>
      <Text class="text-[13px] leading-[20px] text-[#1c6655]">{demo()?'每天先按本金计息，再将收益自动转为本金。预扣中的本金继续计息。':'利息每日自动入本金。未转存的任务收益不参与计息，预扣中的本金继续计息。'}</Text>
    </View>
    <View class={row+' mt-5'}>
      <Action label={isParent()?'存入':'申请存入'} primary press={()=>startDeposit(isParent()?activeChild():undefined)}/>
      <Action label={isParent()?'记支出':'申请支取'} press={()=>{const child=activeChild();if(isParent()&&child)startSpend(child);else startWithdraw()}}/>
    </View>
  </View>
  const Ledger = () => <View>
    <PageHeading text={page()==='profile'?person()?.displayName+'的成长档案':isParent()?'家庭账本':'我的账本'}>
      <If when={page()==='profile'} else={
        <If when={isParent()} else={<Action icon="lock" label="修改 PIN" press={editPin}/>}>
          <View class={row+' flex-wrap'}>
            <Each of={children()} key={(child:Child)=>child.id}>{child=>
              <Action label={child().displayName} tone={child().id===person()?.id?undefined:'muted'} press={()=>childId.set(child().id)}/>}
            </Each>
          </View>
        </If>
      }><Action label="返回家庭成员" press={()=>route('family')} tone="plain"/></If>
    </PageHeading>
    <If when={isParent()&&!demo()&&page()==='ledger'}>
      <View class={card()+' mb-4 gap-3'}>
        <Text class={heading()}>备份与迁移</Text>
        <Text class={muted()}>账本保存在这台设备上。卸载或清除数据前，请先导出文件或备份到云端。</Text>
        <Action label="本机备份与文件导入导出" press={()=>manual('local')}/>
        <View class={row+' flex-wrap'}><Text class={label}>云端</Text><Action label="备份" compact primary press={()=>manual('backup')}/><Action label="数据还原" compact press={()=>manual('restore')}/></View>
        <Text class={muted()}>{lastBackup()?'上次云端备份 '+lastBackup().slice(0,19).replace('T',' ')+' UTC':'手动上传，保留最近 3 份。设备之间不会自动同步。'}</Text>
      </View>
    </If>
    <If when={page()==='profile'}><View class={row+' mb-5 flex-wrap'}>
      <Action primary label="查看账本" press={()=>route('ledger')}/><Action label="给 TA 发任务" press={()=>startTask(activeChild())}/><Action label="管理资料" press={()=>profile(activeChild())}/>
    </View></If>
    <If when={!!person()} else={<Family/>}>
      <View style={{...homeGrid(),alignItems:'start'}}>
        <View class="gap-5">
          <Metrics/>
          <Trend entries={entries()} today={today()} balance={person()?.balanceCents??0}/>
          <View class={card()} style={{boxShadow:shade}}><Growth/></View>
        </View>
        <If when={page()==='profile'} else={
          <Records filters={ledgerFilters} entries={entries()} today={today()} photos={photoUrls()} reverse={isParent()?entry=>confirm('撤销这笔记账？',`/api/ledger/${entry.id}/reverse`,'请先确认钱已经退回。账本会保留原记录，并新增一笔金额相反的记录。'):undefined}/>
        }>
          <View class="gap-5"><Approvals/><ManagedTasks/>
            <View class={card()} style={{boxShadow:shade}}>
              <Text class={heading()}>心愿进度</Text>
              <Each of={book().goals.filter(goal=>goal.childId===person()?.id)} key={(goal:Wish)=>goal.id}>{(goal,index)=>
                <View class="flex-row items-center" style={listRow(index()===book().goals.filter(goal=>goal.childId===person()?.id).length-1)}><Thumb name={goal().image} photo={photoUrls()[goal().image]}/><View class="flex-1">
                  <Text class={itemTitle()}>{goal().title}</Text>
                  <Text class={detail()}>{goal().status==='redeemed'?'已兑换':short(person()?.balanceCents)+' / '+short(goal().targetCents)}</Text>
                  <View class="mt-4 mb-[9px]"><Progress track="#eeeafc" value={goal().status==='redeemed'?100:100*(person()?.balanceCents??0)/goal().targetCents}/></View>
                </View></View>}
              </Each>
            </View>
          </View>
        </If>
      </View>
    </If>
  </View>

  const categoryChoices = categories.map(item=>({value:item.id,title:item.label}))
  const avatarNames:Record<string,string> = {mom:'妈妈',boy:'男孩',girl:'女孩',bear:'小熊',robot:'机器人',star:'星星',house:'小屋',pig:'小猪'}
  const TemplateList = () => <View>
    <Each of={book().templates} key={item=>item.id}>{(item,i)=>
      <View class="flex-row items-center" style={listRow(i()===book().templates.length-1)}>
        <Thumb name={taskCategory(item()).image}/>
        <Button activeStyle={pressed} class="flex-1" accessibilityLabel={'编辑'+item().title} onPress={()=>open('template','编辑模板',{id:item().id},{title:item().title,amount:String(item().rewardCents/100),category:item().category})}>
          <Text class={itemTitle()}>{item().title}</Text>
          <Text class={detail()}>{taskCategory(item()).label+' · '+money(item().rewardCents)}</Text>
        </Button>
        <If when={!!children().length}><Action compact label="使用" press={()=>open('task','发布任务',{}, {title:item().title,amount:String(item().rewardCents/100),category:item().category})}/></If>
        <Action compact label="删除" tone="danger" press={()=>confirm('删除模板',`/api/book/templates/${item().id}/remove`,'确认删除「'+item().title+'」？已发布的任务不受影响。')}/>
      </View>}
    </Each>
    <If when={!book().templates.length}>
      <Text class={muted()+' py-8 text-center'}>发布任务时可以保存新模板</Text>
      <Action label="添加模板" press={()=>open('template','添加模板')}/>
    </If>
  </View>

  const Check = (props:{checked:boolean}) => <View class="h-[18px] w-[18px] items-center justify-center rounded-[3px] border" style={{borderColor:props.checked?purple:'#777777',backgroundColor:props.checked?purple:'#ffffff'}}>
    <If when={props.checked}><Icon name="check" size={14} tone="#ffffff"/></If>
  </View>

  const TaskFields = () => <View class="gap-4">
    <If when={form()?.kind==='task'&&isParent()}>
      <View class="gap-[10px]">
        <View class={between}><Text class="text-[15px] font-bold leading-[23px] text-[#202338]">任务模板</Text><Action label="管理模板" tone="plain" press={templates}/></View>
        <Scroll class="max-h-[128px]">
          <View class="flex-row flex-wrap gap-2">
            <Each of={book().templates} key={item=>item.id}>{item=>
              <Button activeStyle={pressed} class="flex-row items-center gap-[7px] rounded-xl bg-[#f5f4fd] px-[10px] py-[7px]" onPress={()=>{title.set(item().title);amount.set(String(item().rewardCents/100));category.set(item().category)}}>
                <Art name={categories.find(cat=>cat.id===item().category)?.image??'star'} class="h-[26px] w-[26px]"/>
                <Text class="text-[13px] font-semibold text-[#554987]">{item().title}</Text>
              </Button>}
            </Each>
          </View>
        </Scroll>
      </View>
    </If>
    <Field label="任务内容" value={title()} change={title.set} placeholder="例如，整理自己的书架"/>
    <Dropdown label="任务类型" items={categoryChoices} value={category()} change={category.set}/>
    <Field label="任务奖励（元）" value={amount()} change={amount.set} keyboard="decimal-pad" placeholder="0.00"/>
    <If when={form()?.kind==='task'}>
      <If when={isParent()} else={<Text class={muted()+' mt-1'}>完成后交给家长验收，验收通过后发奖。</Text>}>
        <View class="mt-1 gap-[9px]">
          <View class={between}><Text class="text-[15px] font-bold leading-[23px] text-[#202338]">接收人</Text>
            <Action label={members().length===children().length?'取消全选':'全选'} tone="plain" press={()=>members.set(members().length===children().length?[]:children().map(child=>child.id))}/>
          </View>
          <View class="flex-row flex-wrap gap-x-[15px] gap-y-[13px] px-1 pb-[6px]"><Each of={children()} key={(child:Child)=>child.id}>{child=>
            <Button activeStyle={pressed} class="flex-row items-center gap-2" onPress={()=>selectMember(child().id)}>
              <Check checked={members().includes(child().id)}/><Avatar name={child().avatarKey??'boy'} size={31}/><Text class={label}>{child().displayName}</Text>
            </Button>}
          </Each></View>
          <View class="mt-[11px] self-start"><Action loading={operation()==='template'&&!templateSaved()?'保存模板中…':''} label={templateSaved()?'已保存到模板':'＋ 将当前内容存为模板'} disabled={templateSaved()||busy()} tone="plain" press={saveTaskTemplate}/></View>
        </View>
      </If>
    </If>
  </View>

  const WishFields = () => <View>
    <View class="flex-row items-center" style={{gap:tiny()?12:18}}>
      <View class="w-[30%] items-center justify-center overflow-hidden rounded-[20px] bg-[#f1edff]" style={{aspectRatio:1}}>
        <If when={imageKind()==='builtin'} else={<Image class="h-full w-full" style={{objectFit:'cover'}} src={photoPreview()||photoUrls()[image()]}/>}>
          <Art name={image()} class="h-[82%] w-[82%]"/>
        </If>
      </View>
      <View class="flex-1 gap-4">
        <Field compact label="心愿名称" placeholder="例如，一个新篮球" value={title()} change={title.set}/>
        <Field compact label="目标金额（元）" value={amount()} change={amount.set} keyboard="decimal-pad" placeholder="0.00"/>
      </View>
    </View>
    <View class={between+' my-5'}>
      <Text class="text-[15px] font-bold text-[#202338]">心愿图片</Text>
      <If when={book().photoUploadEnabled!==false} else={<Text class={muted()}>请从下方图库选择</Text>}>
      <View class={row}>
        <View class="relative flex-row items-center gap-[5px] overflow-hidden rounded-xl bg-[#f3efff] py-2" style={{paddingHorizontal:tiny()?8:11}}>
          <Icon name="camera" tone="#674cca"/><Text class="text-[14px] font-semibold text-[#674cca]">拍照</Text>
          <WebView html={cameraInput} accessibilityLabel="拍照" class="absolute inset-0" style={{opacity:0.02}} scrollable={false} allowNavigation={[]}
            onMessage={({data})=>choosePhoto(data)} onError={()=>error.set('无法打开相机，请使用选图。')}/>
        </View>
        <Button activeStyle={pressed} class="flex-row items-center gap-[5px] rounded-xl bg-[#f3efff] py-2" style={{paddingHorizontal:tiny()?8:11}} onPress={()=>choosePhoto()} disabled={busy()}>
          <Icon name="photo" tone="#674cca"/><Text class="text-[14px] font-semibold text-[#674cca]">{operation()==='photo'?'读取中…':'选图'}</Text>
        </Button>
      </View>
      </If>
    </View>
    <View class="mb-3 flex-row border-b border-[#edf0f8]">
      <Each of={Object.keys(wishLibrary)} key={(category:string)=>category}>{item=>
        <Button activeStyle={pressed} class="flex-1 items-center justify-center border-b-[3px] pt-1 pb-[10px]" style={{borderColor:imageCategory()===item()?'#7153df':'transparent'}} onPress={()=>imageCategory.set(item())}>
          <Text class="text-[14px] font-semibold leading-[21px]" style={{color:imageCategory()===item()?purple:'#676983'}}>{item()}</Text>
        </Button>}
      </Each>
    </View>
    <View style={{display:'grid',gridTemplateColumns:'repeat(5,minmax(0,1fr))',gap:7}}>
      <Each of={Object.entries(wishLibrary[imageCategory()])} key={(item:[string,string])=>item[0]}>{item=>
        <Button activeStyle={pressed} class="w-full items-center justify-center rounded-[15px] border-2" style={{aspectRatio:1,borderColor:imageKind()==='builtin'&&image()===item()[0]?purple:'transparent',backgroundColor:image()===item()[0]?'#efebff':'#f6f7fb'}}
          accessibilityLabel={item()[1]} onPress={()=>{resetPhoto();imageKind.set('builtin');image.set(item()[0])}}><Art name={item()[0]} class="h-[78%] w-[78%]"/></Button>}
      </Each>
    </View>
  </View>

  function removeChild() {
    const child=children().find(item=>item.id===form()?.child)!
    confirm('移除孩子','/api/demo/remove-child','确定移除 '+child.displayName+' 吗？余额 '+money(child.balanceCents)+' 以及相关任务、申请、心愿和账本都会被移除。',{child:child.id})
  }
  const MemberFields = () => <View class="gap-4">
    <If when={demo()&&form()?.kind==='name'&&!!form()?.child}>
      <View class="flex-row flex-wrap gap-[15px]">
        <Action label="重设孩子 PIN" press={()=>open('resetPin','重设孩子 PIN',{child:form()?.child})}/>
        <Action label="移除孩子" tone="danger" press={removeChild}/>
      </View>
    </If>
    <If when={form()?.kind==='name'&&!form()?.child}>
      <If when={isParent()&&!demo()}><Text class={muted()}>{'登录账号 · '+email()}</Text></If>
      <View class={row+' flex-wrap'}><Action label="修改 PIN" icon="lock" press={editPin}/><Action label="隐私政策" tone="plain" press={openPrivacy}/><If when={demo()}><Action label="退出演示" tone="plain" press={leaveDemo}/></If></View>
    </If>
    <Field label="昵称" value={title()} change={title.set} placeholder={form()?.kind==='child'?'孩子的昵称':''}/>
    <If when={form()?.kind==='child'} else={
      <View class="gap-[6px]">
        <Text class={label}>头像</Text>
        <View style={{display:'grid',gridTemplateColumns:'repeat(4,minmax(0,1fr))',gap:tiny()?5:10}}>
          <Each of={avatars} key={(id:string)=>id}>{id=>
            <Button activeStyle={pressed} class="items-center gap-[6px] rounded-[16px] border-2 py-[10px]" style={{borderColor:image()===id()?purple:'transparent',backgroundColor:image()===id()?'#f0edff':'#f6f7fd'}}
              accessibilityLabel={avatarNames[id()]} onPress={()=>image.set(id())}>
              <Avatar name={id()}/><Text class="text-[12px] font-semibold leading-[18px]" style={{color:image()===id()?'#6856bd':ink}}>{avatarNames[id()]}</Text>
            </Button>}
          </Each>
        </View>
      </View>
    }>
      <Dropdown label="头像" value={image()} items={[{value:'girl',title:'小女孩'},{value:'boy',title:'小男孩'},...avatars.filter(id=>id!=='boy'&&id!=='girl').map(value=>({value,title:avatarNames[value]}))]} change={image.set}/>
      <Field label="孩子的 6 位 PIN" masked keyboard="number-pad" limit={6} placeholder="6 位数字" value={pin()} change={value=>pin.set(pinInput(value))}/>
    </If>
  </View>
  const forecastDate = (offset:number) => new Date(Date.parse(today())+offset*dayMs).toISOString().slice(0,10)
  const ForecastFields = () => <View class="gap-4">
    <ForecastBanner current/>
    <View class="gap-[6px]">
      <Text class={label}>想算到哪一天？</Text>
      <DatePicker class={field+' justify-center'} value={forecastDate(days())} accessibilityLabel="想算到哪一天？"
        disabledMatcher={date=>date<forecastDate(1)||date>forecastDate(forecastMaxDays())}
        trigger={<View class={between}><Text class="text-[16px] text-[#202338]">{forecastDate(days()).replaceAll('-','/')}</Text><Icon name="calendar" tone={ink} size={16}/></View>}
        popupClass="rounded-[14px] bg-white p-3" itemClass="group h-9 min-w-9 items-center justify-center rounded-full hover:bg-[#efecff] selected:bg-[#7961ed] disabled:opacity-30"
        renderItem={item=><Text class="text-[15px] text-[#202338] group-data-outside:text-[#777f98] group-selected:text-white">
          {item.kind==='weekday'?'日一二三四五六'[item.value]:item.kind==='previous'?'‹':item.kind==='next'?'›':
            item.kind==='month'||item.kind==='monthToggle'?item.value+'月':item.value}
        </Text>}
        onChange={({value})=>{if(typeof value==='string')days.set((Date.parse(value)-Date.parse(today()))/dayMs)}}/>
      <View class="mt-1 flex-row gap-2"><Each of={[30,90,365]} key={(day:number)=>day}>{day=>
        <Button activeStyle={pressed} class="h-[37.5px] flex-1 items-center justify-center rounded-xl border" style={{backgroundColor:days()===day()?'#ebe6ff':'#f3f4fa',borderColor:days()===day()?'#b7aaff':'transparent'}} onPress={()=>days.set(day())}>
          <Text class="text-[13px] font-semibold" style={{color:days()===day()?'#5a42c5':'#62647b'}}>{day()+' 天后'}</Text>
        </Button>}
      </Each></View>
    </View>
    <Field label="假如今天再存入（元）" value={amount()} change={amount.set} keyboard="decimal-pad" placeholder="0.00"/>
    <If when={!!error()}><Text class="mt-1 rounded-[14px] bg-[#fff2f3] px-5 py-3 text-[14px] leading-[21px] text-[#c03055]">{error()}</Text></If>
    <If when={currentForecast()}>{result=>
      <View class="mt-1">
        <View class="flex-row px-1 py-[10px]">
          <Text class="flex-1 text-[13px] font-bold leading-[19.5px] text-[#656886]">{days()+' 天后'}</Text>
          <Text class="flex-1 text-right text-[13px] font-bold leading-[19.5px] text-[#656886]">预计总资产</Text><Text class="flex-1 text-right text-[13px] font-bold leading-[19.5px] text-[#656886]">新增利息</Text>
        </View>
        <Each of={result().extraCents?[0,1]:[0]} key={(i:number)=>i}>{i=>
          <View class="flex-row border-t border-[#edf0f8] px-1 py-[10px]" style={{backgroundColor:i()?'#f4f1ff':'#ffffff'}}>
            <Text class="flex-1 text-[14px] font-bold leading-[21px]" style={{color:i()?'#5b3ec8':ink}}>{i()?'多存 '+short(result().extraCents):'不再存入'}</Text>
            <Text class="flex-1 text-right text-[14px] leading-[21px]" style={{color:i()?'#5b3ec8':ink,fontWeight:i()?700:400}}>{money((i()?result().added:result().base).balanceCents)}</Text>
            <Text class="flex-1 text-right text-[14px] leading-[21px] text-[#127a5e]" style={{fontWeight:i()?700:400}}>{'+'+money((i()?result().added:result().base).balanceCents-(account()?.balanceCents??0)-(i()?result().extraCents:0))}</Text>
          </View>}
        </Each>
        <If when={result().extraCents>0}>
          <Text class="mt-[14px] rounded-[14px] bg-[#e7f9f0] p-3 text-[14px] leading-[25.5px] text-[#156b53]">{'多存 '+short(result().extraCents)+'，预计多赚 '}<Text class="text-[17px] font-bold">{money(result().added.balanceCents-result().base.balanceCents-result().extraCents)}</Text> 利息。</Text>
        </If>
      </View>
    }</If>
    <Text class="text-[13px] leading-[19.5px] text-[#646a84]">{'从 '+today()+' 起'+(currentForecast()?.added.nextAnnualRatePpm!=null?'按已安排的利率':'按当前利率')+'每日计息，假设没有其他收支。试算不会改变账本。'}</Text>
  </View>

  const submitLabel = () => {
    switch(form()?.kind) {
      case 'child':return '确认添加'
      case 'task':return isParent()?'发布任务':'创建任务'
      case 'template':return '保存模板'
      case 'name':return '保存资料'
      case 'pin':return '保存 PIN'
      case 'resetPin':return '确认重设'
      case 'rate':return '保存利率'
      case 'transfer':return '确认转入'
      case 'wish':return '保存心愿'
      case 'confirm': {
        const labels:Record<string,string>={'提交验收':'我已完成，提交验收','删除心愿':'确认删除','删除模板':'确认删除','申请兑换':'提交申请','演示下一天':'确认推进一天','撤回申请':'确认撤回','撤销任务':'确认撤销','移除孩子':'确认移除','恢复演示数据':'确认恢复'}
        return labels[form()!.title]??form()!.title
      }
      default:return isParent()?'确认记账':'提交申请'
    }
  }
  const selectedTask = () => childTasks().find(item=>item.id===form()?.id)
  const selectedWish = () => goals().find(item=>item.id===form()?.id)
  const Editor = () => <Popup id="editor" presentation={['task','template','wish','child'].includes(form()?.kind??'')?'page':['deposit','withdrawal','spend','transfer','job','name','templates','requests','notices','forecast','rate','pin'].includes(form()?.kind??'')?'sheet':undefined}
    headerAction={<If when={form()?.kind==='templates'&&!!book().templates.length}><Button activeStyle={pressed} hitSlop={7} class="p-1" accessibilityLabel="添加模板" onPress={()=>open('template','添加模板')}><Icon name="plus" tone={purple}/></Button></If>}
    footer={<If when={!['forecast','requests','notices','growth','templates'].includes(form()?.kind??'')}>
      <View class="mt-[22px]"><Action submit loading={operation()==='submit'?'提交中…':''} label={submitLabel()} primary disabled={busy()} press={completeForm}/></View>
    </If>}
    approvals={(form()?.kind==='requests'||form()?.kind==='notices')&&!!requested().length} title={form()?.title??''} busy={busy()} error={form()?.kind==='forecast'?'':error()} close={close}>
    <View style={{gap:form()?.kind==='confirm'?0:16}}>
      <If when={!!form()?.review}>
        <Text class={muted()}>{children().find(child=>child.id===form()?.review?.childId)?.displayName+' · '+kinds[form()!.review!.kind].replace(/验收|申请/,'')}</Text>
        <View class={between+' my-5'}>
          <Text class="flex-1 text-[15px] font-bold leading-[22.5px] text-[#202338]">{form()?.review?.description}</Text>
          <Text class="text-[#e8892b]" style={{...number,fontSize:small()?14:desktop()?18:16,marginRight:desktop()?7:0}}>{money(form()?.review?.amountCents)}</Text>
        </View>
      </If>
      <If when={!!selectedTask()}>
        <View class="mb-5 flex-row items-center" style={listRow(false)}>
          <Thumb name={taskCategory(selectedTask()).image}/><Text class={itemTitle()+' flex-1'}>{selectedTask()?.title}</Text>
          <Text class="text-[#e8892b]" style={{...number,fontSize:small()?14:desktop()?18:16,marginRight:desktop()?7:0}}>{'+'+short(selectedTask()?.rewardCents)}</Text>
        </View>
      </If>
      <If when={form()?.note}><Text class={form()?.kind==='confirm'&&!selectedTask()&&!selectedWish()&&!form()?.review?'text-[15px] leading-[22.5px] text-[#202338]':muted()}>{form()?.note}</Text></If>
      <If when={form()?.path==='/api/demo/next-day'}>
        <Each of={children()} key={(child:Child)=>child.id}>{child=>
          <View class={between} style={listRow(false)}>
            <Text class="flex-1 text-[15px] leading-[22.5px] text-[#202338]">{child().displayName+' · '+rate(child().nextAnnualRatePpm??child().annualRatePpm??0)}</Text>
            <Text class="text-[15px] font-bold text-[#202338]">{'利息 +'+estimatedInterest(child())}</Text>
          </View>}
        </Each>
      </If>
      <If when={!!selectedWish()&&form()?.kind==='confirm'}>
        <View class="flex-row items-center" style={listRow(false)}>
          <Thumb name={selectedWish()?.image??'gift'} photo={photoUrls()[selectedWish()?.image??'']}/><Text class={itemTitle()+' flex-1'}>{selectedWish()?.title}</Text>
          <Text class="text-[15px] font-bold text-[#202338]">{money(selectedWish()?.targetCents)}</Text>
        </View>
      </If>
      <If when={!!form()?.label}><Field label={form()?.label??''} value={title()} change={title.set} placeholder="告诉孩子原因"/></If>
      <If when={['deposit','withdrawal','spend','job'].includes(form()?.kind??'')}>
        <Field label={form()?.kind==='job'?'期望报酬（元）':'金额（元）'} keyboard="decimal-pad" placeholder="0.00" value={amount()} change={amount.set}/>
        <Field label={form()?.kind==='job'?'工作内容':form()?.kind==='deposit'?'来源':'用途'} value={title()} change={title.set}
          placeholder={form()?.kind==='job'?'例如，给小狗洗澡':form()?.kind==='deposit'?'例如，压岁钱':'例如，购买文具'}/>
      </If>
      <If when={form()?.kind==='pin'||form()?.kind==='resetPin'}>
        <If when={form()?.kind==='pin'}><Field label="当前 PIN" masked keyboard="number-pad" limit={6} placeholder="6 位数字" value={code()} change={value=>code.set(pinInput(value))}/></If>
        <Field label="新 PIN" masked keyboard="number-pad" limit={6} placeholder="6 位数字" value={pin()} change={value=>pin.set(pinInput(value))}/>
        <Field label={form()?.kind==='resetPin'?'再次输入 PIN':'确认新 PIN'} masked keyboard="number-pad" limit={6} placeholder="6 位数字" value={repeatPin()} change={value=>repeatPin.set(pinInput(value))}/>
      </If>
      <If when={form()?.kind==='rate'}>
        <Field label="有效年利率（%）" value={amount()} change={amount.set} keyboard="decimal-pad"/>
        <Text class={muted()+' mt-1'}>{Number(amount())>=0&&Number(amount())<=100?'折合日利率 '+(100*daily(Number(amount())*10000)).toFixed(6)+'%':'请输入 0 至 100 之间的数值'}</Text>
        <If when={!form()?.child}>
          <Button activeStyle={pressed} class="mt-[-7px] flex-row items-center gap-2 px-1" onPress={()=>updateAllRates.set(!updateAllRates())}><Check checked={updateAllRates()}/><Text class={label}>同时覆盖所有孩子的利率</Text></Button>
        </If>
      </If>
      <If when={form()?.kind==='transfer'}>
        <View class="flex-row items-center gap-[15px]"><Text class="text-[15px] leading-[22.5px] text-[#202338]">{'可转入 '+money(account()?.earningsCents)}</Text><Action label="全部转入" tone="plain" press={()=>amount.set(((account()?.earningsCents??0)/100).toFixed(2))}/></View>
        <Field label="转入金额（元）" value={amount()} change={amount.set} keyboard="decimal-pad" placeholder="0.00"/>
        <Text class="mt-1 rounded-[18px] bg-[#ebf8f4] text-[16px] leading-[22.5px] text-[#1c6655]" style={{padding:small()?12:16}}>{transferAmount()>(account()?.earningsCents??0)?'可转收益不足':'转入后本金 '+money((account()?.principalCents??0)+transferAmount())+'，明日预计入账 '+estimatedInterest(account()??undefined,transferAmount())+'。'+(demo()?'未转入的收益将在次日结息后自动转存。':'未转入的收益不参与计息。')}</Text>
      </If>
      <If when={form()?.kind==='child'||form()?.kind==='name'}><MemberFields/></If>
      <If when={form()?.kind==='child'&&!demo()}><PrivacyConsent guardian/></If>
      <If when={form()?.kind==='task'||form()?.kind==='template'}><TaskFields/></If>
      <If when={form()?.kind==='wish'}><WishFields/></If>
      <If when={form()?.kind==='forecast'}><ForecastFields/></If>
      <If when={form()?.kind==='requests'||form()?.kind==='notices'}><Requests/></If>
      <If when={form()?.kind==='growth'}><Growth/></If>
      <If when={form()?.kind==='templates'}><TemplateList/></If>
    </View>
  </Popup>

  const PrivacyConsent = (props:{guardian?:boolean}) => <View class="items-start gap-2">
    <Action label={props.guardian?'查看儿童个人信息保护规则':'查看隐私政策'} tone="plain" press={openPrivacy}/>
    <Checkbox class="flex-row items-center gap-2 disabled:opacity-60" indicatorClass="h-5 w-5 items-center justify-center rounded border border-[#7153dc]"
      indicator={<If when={!!privacy()?.version&&acceptedPrivacy()===privacy()?.version}><Icon name="check" tone="#7153dc" size={16}/></If>}
      disabled={!privacy()?.version||viewedPrivacy()!==privacy()?.version||busy()} checked={!!privacy()?.version&&acceptedPrivacy()===privacy()?.version}
      onChange={({checked})=>acceptedPrivacy.set(checked?privacy()?.version??'':'')}>
      <Text class={muted()+' flex-1'}>{props.guardian?'我是孩子的监护人，已阅读并同意儿童个人信息保护规则。':'我已阅读并同意隐私政策。'}</Text>
    </Checkbox>
  </View>
  const canContact = () => !!privacy()?.inAppContact&&isParent()&&!!token()&&!demo()&&form()?.kind==='name'
  const PrivacyDialog = () => <Popup title="隐私政策" busy={busy()} error={canContact()?error():''} close={()=>{
    if(privacy()?.version)viewedPrivacy.set(privacy()?.version??'')
    if(canContact())error.set('')
    privacyPassword.set('')
    privacyOpen.set(false)
  }} closeLabel="关闭隐私政策">
    <View class="gap-4">
      <If when={privacyLoading()}><Text class={muted()}>正在加载隐私政策…</Text></If>
      <If when={!privacyLoading()&&!privacy()}>
        <Text class={muted()}>暂时无法加载隐私政策。</Text><Action label="重新加载" press={openPrivacy}/>
      </If>
      <If when={!!privacy()}>
        <Text class={muted()}>{'版本 '+privacy()?.version+(privacy()?.draft?' · 内测草案':'')}</Text>
        <Each of={privacy()?.sections??[]} key={section=>section.title}>{section=>
          <View class="gap-1"><Text class={itemTitle()}>{section().title}</Text><Text class={muted()}>{section().text}</Text></View>
        }</Each>
        <If when={canContact()}>
          <If when={requestSent()} else={<View class="gap-3">
            <Field label="联系邮箱" value={contact()} change={contact.set} placeholder="用于回复本次申请"/>
            <Field label="隐私申请" value={requestText()} change={requestText.set} placeholder="请简述需求，避免填写孩子的个人信息" limit={500}/>
            <Text class={muted()}>提交时联网验证家长账号，只发送联系邮箱和申请内容。</Text>
            <Field label="账户密码" masked value={privacyPassword()} change={privacyPassword.set}/>
            <Action loading={busy()?'提交中…':''} label="提交隐私申请" disabled={busy()} press={()=>void run(async()=>{
              const local=localIdentity(token())
              const address=email()
              const verified=await api<CloudLogin>('/api/auth/login',{method:'POST',body:{
                [address.includes('@')?'email':'account']:address,password:privacyPassword()
              }}).catch(e=>{throw new Error(e.message)})
              privacyPassword.set('')
              if(!local||verified.user.role!=='parent'||verified.user.id!==local.user||verified.user.familyId!==local.family)throw new Error('请使用本家庭家长账号。')
              await api('/api/privacy/requests',{method:'POST',token:verified.token,body:{contact:contact(),message:requestText()}})
              requestSent.set(true)
            })}/>
          </View>}><Text class={muted()}>隐私申请已记录，等待维护者处理。</Text></If>
        </If>
      </If>
    </View>
  </Popup>
  const RecoveryDialog = () => <Popup title="保存家庭恢复码" close={()=>recoveryCode.set('')}>
    <View class="gap-4">
      <Text class={itemTitle()}>{'家庭账号 · '+email()}</Text>
      <Text class={muted()}>恢复码用于重设云端凭据，不会更改本机 PIN。恢复码仅显示这一次，使用后会换新，请妥善保存，不要分享给他人。</Text>
      <Text class="rounded-[12px] bg-[#f4f1ff] p-3 text-center text-[16px] font-semibold text-[#6046d5]">{recoveryCode()}</Text>
      <Action label={recoveryCopied()?'已复制':'复制恢复码'} press={async()=>{
        recoveryCopied.set(await Clipboard.writeText(recoveryCode())!=='failed')
      }}/>
      <Action label="已保存，进入家庭" primary submit press={()=>recoveryCode.set('')}/>
    </View>
  </Popup>
  const resetting = () => auth()==='reset'||(auth()==='recover'&&!useEmail())
  const sendCode = () => useEmail()&&(auth()==='signup'||auth()==='recover')
  const authTitles = {entry:'欢迎回家',switch:'切换家庭',login:'家长登录',signup:'创建家庭',verify:'验证邮箱',recover:'找回家庭账户',reset:'找回家庭账户'}
  const AuthDialog = () => <Popup title={authTitles[auth()]}
    headerAction={<If when={auth()==='switch'}><Action label="登录其他家庭" tone="plain" press={()=>{email.set('');changeAuth('login')}}/></If>} close={()=>changeAuth('entry')} busy={busy()} error={error()}>
    <View>
      <If when={auth()==='switch'} else={
        <View class="gap-4">
          <If when={auth()==='signup'}>
            <Text class={muted()}>{useEmail()?'请使用家长邮箱接收验证码。':'自选家庭账号，无需邮箱。'}账户密码用于换设备登录，6 位 PIN 用于在本机切换身份。</Text>
            <Field label="家长昵称" value={name()} change={name.set} placeholder="例如，爸爸"/>
          </If>
          <If when={auth()==='recover'&&!useEmail()}><Text class={muted()}>填写创建家庭时保存的恢复码，设置新的云端密码和 PIN。本机已有的家长 PIN 会一并更新，原恢复码和云端授权将失效。</Text></If>
          <Field label={auth()==='login'?'家庭账号或邮箱':sendCode()||auth()==='verify'||auth()==='reset'?'家长邮箱':'家庭账号'}
            value={email()} change={email.set} placeholder={auth()==='login'?'请输入登录账号':sendCode()?'parent@example.com':'4–32 位汉字、字母、数字、_ 或 -'}/>
          <If when={auth()==='recover'&&!useEmail()}>
            <View class="gap-[6px]"><Text class={label}>家庭恢复码</Text>
              <Input class={field} accessibilityLabel="家庭恢复码" placeholder="粘贴恢复码" masked value={code()} maxLength={64} autoCapitalize="none" autoCorrect={false} onChange={({value})=>code.set(value)}/>
            </View>
          </If>
          <If when={auth()==='verify'||auth()==='reset'}><Field label="邮箱验证码" value={code()} keyboard="number-pad" limit={6} change={value=>code.set(pinInput(value))}/></If>
          <If when={(auth()==='login'&&!legacyLogin())||auth()==='signup'||resetting()}>
            <View class="gap-[6px]">
              <Text class={label}>{resetting()?'新账户密码':'账户密码'}</Text>
              <Input class={field} accessibilityLabel="账户密码" placeholder="至少 10 个字符" masked value={password()} maxLength={128} autoCapitalize="none" autoCorrect={false} onChange={({value})=>password.set(value)}/>
            </View>
          </If>
          <If when={(auth()==='login'&&legacyLogin())||auth()==='signup'||resetting()}>
            <Field label={auth()==='signup'?'设置家长 PIN':'家长 PIN'} placeholder={resetting()?'新的六位 PIN':'6 位数字'} masked value={pin()} keyboard="number-pad" limit={6} change={value=>pin.set(pinInput(value))}/>
          </If>
          <If when={auth()==='signup'}><Field label="再次输入 PIN" placeholder="6 位数字" masked value={repeatPin()} keyboard="number-pad" limit={6} change={value=>repeatPin.set(pinInput(value))}/></If>
          <If when={auth()==='signup'}><PrivacyConsent/></If>
          <If when={auth()==='login'}>
            <View class={between}>
              <Action label={legacyLogin()?'使用账户密码':'旧账户使用 PIN'} tone="plain" press={()=>{legacyLogin.set(!legacyLogin());pin.set('');password.set('');error.set('')}}/>
              <Action label="找回云端账号" tone="plain" press={()=>changeAuth('recover')}/>
            </View>
          </If>
          <Action submit loading={operation()==='login'?(sendCode()?'发送中…':auth()==='signup'?'创建中…':'登录中…'):''} label={sendCode()?'发送验证码':auth()==='signup'?'创建并进入家庭':resetting()?'重设并登录':auth()==='verify'?'验证并登录':'登录'} primary disabled={busy()} press={login}/>
          <If when={(auth()==='recover'||auth()==='signup')&&(emailAvailable()||useEmail())}>
            <Action label={useEmail()?'使用家庭账号':auth()==='signup'?'使用邮箱注册':'使用邮箱找回'} tone="plain" disabled={busy()} press={()=>{
              useEmail.set(!useEmail());email.set('');code.set('');error.set('')
            }}/>
          </If>
        </View>
      }>
        <Each of={localFamilies()} key={(family:LocalFamily)=>family.parent.email}>{item=>
          <Button activeStyle={pressed} class="flex-row items-center" style={listRow(false)} onPress={()=>activateFamily(item())}>
            <Avatar name={item().parent.avatarKey??'mom'}/>
            <Text class="flex-1 text-center text-[15px] font-semibold text-[#202338]">{item().parent.displayName+'的家 · '+item().children.length+' 个孩子'}</Text>
            <Icon name="next" tone={ink} size={small()?14:21}/>
          </Button>}
        </Each>
        <Button activeStyle={pressed} class="flex-row items-center" style={listRow(false)} onPress={enterDemo}>
          <Avatar name={demo()?familyProfile()?.avatarKey??'mom':'mom'}/>
          <Text class="flex-1 text-center text-[15px] font-semibold text-[#202338]">{demo()?familyProfile()?.displayName+'的家 · 演示家庭':'体验演示家庭'}</Text>
          <Icon name="next" tone={ink} size={small()?14:21}/>
        </Button>
        <View class="mt-5"><Action label="创建家庭" press={()=>{email.set('');changeAuth('signup')}}/></View>
      </If>
    </View>
  </Popup>
  const entryProfiles = () => [{id:'parent',displayName:familyProfile()?.displayName??'家长',avatarKey:familyProfile()?.avatarKey??'mom'},...profiles()]
  const sceneHeight = () => Math.max(142,Math.min(windowSize().height*.25,232))
  const Entry = () => <View class="w-full self-center bg-white" style={{maxWidth:wide()?960:470,flexDirection:wide()?'row':'column',overflow:'hidden',borderRadius:wide()?38:30,boxShadow:'0 24px 75px #4a418c1a'}}>
    <View class="relative items-center justify-center overflow-hidden bg-[#a18af6]" style={{width:wide()?'46%':'100%',height:wide()?'auto':sceneHeight(),backgroundImage:'radial-gradient(ellipse at 30% 10%, #cbc1ff, transparent 65%), linear-gradient(145deg, #9ab6ff, #9677f9)'}}>
      <View class="absolute rounded-full" style={{top:'12%',right:'-13%',bottom:'12%',left:'-13%',zIndex:0,borderWidth:2,borderStyle:'dashed',borderColor:'#ffffff64',transform:'rotate(-34deg)'}}/>
      <View class="absolute rounded-full" style={{top:'63%',right:'-20%',bottom:'-26%',left:'-20%',zIndex:0,backgroundImage:'linear-gradient(170deg, #eee9ff80, #b896ff)',transform:'rotate(-12deg)'}}/>
      <Art name="pig" class="absolute w-[90%]" style={{height:wide()?'90%':'83%',zIndex:1,transform:'rotate(-5deg)',filter:'drop-shadow(0px 20px 12px #6534a949)'}}/>
    </View>
    <View style={{width:wide()?'54%':'100%',paddingHorizontal:wide()?Math.max(28,Math.min(62,windowSize().width*.042)):tiny()?15:'7%',paddingTop:wide()?52:20,paddingBottom:wide()?52:24}}>
      <View class={row+' justify-center'}>{viewTitle('欢迎回家')}<Art name="wave" class={wide()?'h-[37px] w-[37px]':'h-[30px] w-[30px]'} style={{transform:'rotate(8deg)'}}/></View>
      <Text class="text-center text-[#676681]" style={{fontSize:wide()?15:14,lineHeight:wide()?23:21,marginTop:wide()?8:7,marginBottom:wide()?28:20}}>{familyProfile()||profiles().length?'选择你的身份，输入 6 位 PIN':'登录或创建你的家庭账本'}</Text>
      <If when={!!familyProfile()||!!profiles().length} else={
        <View class="gap-3">
          <Action label="创建家庭" primary submit press={()=>{email.set('');changeAuth('signup')}}/>
          <Action label="家长登录" submit press={()=>changeAuth('login')}/>
        </View>
      }>
      <Scroll class="max-h-[310px]" keyboardShouldPersistTaps="handled">
        <View class="justify-center p-1" style={{display:'grid',gridTemplateColumns:entryProfiles().length===1?'130px':'repeat(3,minmax(0,1fr))',gap:small()?7:12}}>
          <Each of={entryProfiles()} key={(p:ChildProfile)=>p.id}>{(p,i)=>
            <Button activeStyle={pressed} class="relative items-center border-2 px-[2px]" style={{borderRadius:wide()?22:18,paddingTop:wide()?16:12,paddingBottom:wide()?12:10,
              backgroundColor:p().avatarKey==='boy'?'#fff5d8':p().avatarKey==='girl'?'#f1ecff':'#fff1ea',borderColor:identity()===p().id?purple:'transparent',boxShadow:identity()===p().id?'0 4px 14px #7961ed28':'none',height:wide()?173.5:undefined}} onPress={()=>choose(p().id)}>
              <View class="items-center justify-end" style={{width:'84%',maxWidth:86,aspectRatio:1}}>
                <Art name={p().avatarKey??avatar(i()-1)} class="h-[95%] w-[96%]" style={{objectPosition:'center bottom'}}/>
              </View>
              <Text class="font-bold text-[#202338]" style={{numberOfLines:1,marginTop:wide()?9:6,fontSize:wide()?18:16,lineHeight:wide()?27:24}}>{p().displayName}</Text>
              <Text class="font-medium text-[#656178]" style={{fontSize:tiny()?12:13,lineHeight:tiny()?18:19.5}}>{i()?'孩子':'家长'}</Text>
              <If when={identity()===p().id}><View class="absolute top-[6px] right-[6px] rounded-full bg-[#7961ed] p-[3px]"><Icon name="check" tone="#ffffff" size={15}/></View></If>
            </Button>}
          </Each>
        </View>
      </Scroll>
      <View class="relative" style={{display:'grid',gridTemplateColumns:'repeat(6,minmax(0,1fr))',marginTop:wide()?30:23,gap:wide()?10:7}}>
        <Each of={[0,1,2,3,4,5]} key={(index:number)=>index}>{index=>
          <View class="w-full items-center justify-center border" style={{aspectRatio:1/1.1,borderRadius:small()?11:15,borderColor:pin().length===index()&&identity()?purple:'#e6e7f2',backgroundColor:pin().length===index()&&identity()?'#ffffff':'#f6f7fc'}}>
            <Text class="text-xl text-[#6046d5]">{pin().length>index()?'●':''}</Text>
          </View>}
        </Each>
        <Input ref={node=>{pinField=node}} class="absolute inset-0 text-transparent" accessibilityLabel={selectedProfile()?'孩子 PIN':'家长 PIN'} disabled={!identity()} value={pin()} masked keyboardType="number-pad" maxLength={6} caret={false}
          onSelectionChange={({start,end})=>{if(start===end&&start<pin().length)pinField?.setSelection(pin().length)}}
          onChange={({value})=>{pin.set(pinInput(value));error.set('')}} onSubmit={login}/>
      </View>
      <Text class="mt-[9px] min-h-[21px] text-center text-[14px] leading-[21px]" style={{color:error()?'#cd3750':'#71698e'}}>{auth()!=='entry'?'':error()||notice()||(demo()&&identity()?demoPinHint()?'演示 PIN　'+demoPinHint():'演示家庭 · 数据保存在本机':'')}</Text>
      <Button activeStyle={pressed} class="mt-[14px] h-[52px] flex-row items-center justify-center gap-[7px] rounded-[16px] bg-[#7961ed] disabled:opacity-[0.65]" style={{backgroundImage:'linear-gradient(107deg, #7559ea, #9074ff)',boxShadow:pin().length===6?'0 7px 15px #8060ec28':'none'}} disabled={busy()||!identity()||pin().length!==6} onPress={login}>
        <Text class="text-[16px] font-semibold text-white">{operation()==='login'?'登录中…':'进入家庭'}</Text><If when={operation()==='login'} else={<Icon name="next" tone="#ffffff"/>}><Spinner color="#ffffff"/></If>
      </Button>
      </If>
      <View class="mt-[17px] flex-row flex-wrap items-center justify-center" style={{gap:tiny()?9:15}}>
        <If when={!demo()}><Action label="体验演示家庭" tone="plain" color="#6857ae" press={enterDemo}/></If>
        <Action label="切换家庭" tone="plain" color="#6857ae" press={()=>changeAuth('switch')}/>
        <If when={!!familyProfile()||!!profiles().length}><Action label="创建家庭" tone="plain" color="#6857ae" press={()=>{email.set('');changeAuth('signup')}}/></If>
        <If when={!demo()&&!!familyProfile()}><Action label="找回云端账号" tone="plain" color="#6857ae" press={()=>changeAuth('recover')}/></If>
        <Action label="隐私政策" tone="plain" color="#6857ae" press={openPrivacy}/>
      </View>
    </View>
  </View>

  const container = () => ({width:wide()?'92%' as const:'91%' as const,maxWidth:wide()?1136:590,alignSelf:'center' as const})
  const barHeight = () => wide()?78:small()?64:68
  const active = (id:Page) => (page()==='profile'?'family':page())===id
  const Navigation = () => <View class="flex-row items-center" style={{width:wide()?'auto':'100%',gap:wide()?isParent()?Math.max(22,Math.min(52,windowSize().width*.031)):Math.max(12,Math.min(32,windowSize().width*.02)):0}}>
    <Each of={tabs()} key={(item:typeof parentTabs[number]|typeof childTabs[number])=>item.id}>{item=>
      <Button activeStyle={pressed} class="relative items-center justify-center" style={{flexDirection:wide()?'row':'column',gap:wide()?8:3,height:wide()?78:50,flex:wide()?undefined:1}}
        onPress={()=>route(item().id)}>
        <Icon name={item().id} tone={active(item().id)?purple:'#69708a'} size={wide()?21:23}/>
        <Text style={{fontSize:wide()?desktop()?16:15:12,lineHeight:wide()?24:18,fontWeight:active(item().id)?700:600,color:active(item().id)?purple:'#69708a'}}>{item().label}</Text>
        <If when={active(item().id)}><View class="absolute rounded-t-full bg-[#7961ed]" style={{bottom:wide()?0:-8,width:wide()?38:24,height:wide()?4:3}}/></If>
      </Button>}
    </Each>
  </View>

  return <View class="flex-1 pt-[env(safe-area-inset-top)]" style={{backgroundColor:token()?'#f7f8fe':'#f4f5ff',backgroundImage:token()?'radial-gradient(ellipse at 6% 10%, #eaf2ff, transparent 48%), radial-gradient(ellipse at 97% 45%, #f1edff, transparent 50%)':'radial-gradient(ellipse at 5% 10%, #dceeff, transparent 55%), radial-gradient(ellipse at 95% 80%, #e3deff, transparent 65%)'}}>
    <View style={{backgroundColor:wide()&&token()?'#ffffffdd':'transparent',borderBottomWidth:wide()&&token()?1:0,borderColor:'#e8ebf6'}}>
      <View class="flex-row items-center" style={{...container(),height:barHeight(),justifyContent:!token()&&!wide()?'center':'space-between'}}>
        <Button activeStyle={pressed} class={row} disabled={!token()} onPress={()=>route('home')}>
          <Art name="logo" class={desktop()?'h-[41px] w-[41px]':'h-[34px] w-[34px]'}/>
          <Text class="font-extrabold tracking-[-0.8px] text-[#202338]" style={{fontSize:tiny()?16:desktop()?21:18}}>家庭小富翁</Text>
        </Button>
        <If when={!!token()&&wide()}><Navigation/></If>
        <If when={!!token()}>
          <View class="flex-row items-center" style={{gap:tiny()?9:desktop()?20:15}}>
            <Button activeStyle={pressed} hitSlop={8} class="flex-row items-center gap-[7px]" accessibilityLabel="切换身份" onPress={switchIdentity}>
              <Icon name="switch" size={17} tone="#646985"/><If when={desktop()||(!small()&&!wide())}><Text class="text-[14px] font-semibold text-[#646985]">切换身份</Text></If>
            </Button>
            <Button activeStyle={pressed} hitSlop={10} class="relative" accessibilityLabel="消息" onPress={()=>{if(isParent()){positions.tasks=0;taskTab.set(0);inboxTab.set(0);route('tasks')}else open('notices','我的消息')}}>
              <Icon name="bell" size={25} tone={ink}/><If when={!!pending()}><View class="absolute right-0 top-0 h-[10px] w-[10px] rounded-full border-2 border-white bg-[#ff747d]"/></If>
            </Button>
            <Button activeStyle={pressed} class="flex-row items-center gap-[7px]" accessibilityLabel="个人资料" onPress={()=>profile()}>
              <Avatar name={currentAvatar()}/><Icon name="down" tone={ink}/>
            </Button>
          </View>
        </If>
      </View>
    </View>
    <If when={!!token()&&(refreshing()||refreshFailure()!==null)}>
      <View class="flex-row items-center gap-2 bg-[#fff2d5] px-4 py-2">
        <Text class="flex-1 text-[14px] leading-5 text-[#7b4321]">{refreshing()?'正在刷新数据…':refreshFailure()?refreshFailure()+'。数据刷新失败，请勿重复提交。':'数据加载失败，请重试。'}</Text>
        <Action compact label="重新刷新" disabled={busy()} press={()=>void run(()=>reload(refreshFailure()??''))}/>
      </View>
    </If>
    <Scroll onScroll={({offset})=>{if(token())positions[page()]=Math.max(0,offset.y)}} ref={node=>{scroll=node}} class="flex-1" keyboardShouldPersistTaps="handled">
      <View style={container()}>
        <If when={!!token()} else={
          <View class="justify-center" style={{minHeight:windowSize().height-safeArea().top-safeArea().bottom-(wide()?78:68),paddingTop:wide()?22:14,paddingBottom:wide()?90:46}}>
            <Entry/>
          </View>
        }>
          <View style={{paddingBottom:wide()?48:38}}>
            <If when={demo()&&today()>localDate()}><Text class="mb-[18px] rounded-[14px] bg-[#eae6ff] px-4 py-[9px] text-[13px] leading-[20px] text-[#584a89]">{'演示日期 · '+today()}</Text></If>
            <If when={error()&&!form()}><Text class="rounded-xl bg-[#ffedf1] p-3 text-[#a22447]">{error()}</Text></If>
            <If when={page()==='home'&&!!greeting()}><Home/></If>
            <If when={page()==='tasks'}><Tasks/></If>
            <If when={page()==='wishes'&&!isParent()}><Wishes/></If>
            <If when={page()==='ledger'||page()==='profile'}><Ledger/></If>
            <If when={page()==='family'&&isParent()}>
              <PageHeading text="家庭成员"><Action icon="lock" label="修改 PIN" press={editPin}/></PageHeading>
              <View style={{...homeGrid(),alignItems:'start'}}><Family/><Settings/></View>
            </If>
            <If when={page()==='learn'&&!isParent()}>
              <PageHeading text="财商"/>
              <Learning section={learningSection()} selectSection={learningSection.set} loadExam={()=>loadExam(token())} submitExam={answers=>submitExam(token(),crypto.randomUUID(),answers)}
                claimExam={async()=>{
                  const session=token()
                  const result=await claimExam(session,crypto.randomUUID())
                  if(token()===session)await run(()=>reload('已申请考试奖励'))
                  return result
                }}
                done={book().progress.filter(item=>item.status==='completed').map(item=>item.item)} ledger={()=>route('ledger')} forecast={startForecast} complete={async item=>{
                await api('/api/book/learning',{method:'POST',token:token(),key:crypto.randomUUID(),body:{item}})
                book.set({...book(),progress:[...book().progress.filter(progress=>progress.item!==item),{item,status:'completed'}]})
              }}/>
            </If>
          </View>
        </If>
      </View>
    </Scroll>
    <If when={!!token()&&!wide()}>
      <View class="border-t border-[#ebedf5] bg-[#fffffff5] px-[2%] pb-[env(safe-area-inset-bottom)]" style={{boxShadow:'0 -4px 25px #3941770c',backdropFilter:'blur(14px)'}}>
        <View class="py-2"><Navigation/></View>
      </View>
    </If>
    <If when={!!token()&&!form()&&!!notice()}><View class="absolute bottom-[100px] max-w-[92%] self-center rounded-[14px] bg-[#282640] px-5 py-3" style={{pointerEvents:'none'}}><Text class="text-[15px] text-white">{notice()}</Text></View></If>
    <If when={!privacyOpen()&&!token()&&auth()!=='entry'}><AuthDialog/></If>
    <If when={!privacyOpen()&&!!token()&&!!form()}><Editor/></If>
    <If when={privacyOpen()}><PrivacyDialog/></If>
    <If when={!!transfer()}>
      <Backup mode={transfer()!.mode} account={transfer()!.account} family={transfer()!.family} parent={transfer()!.parent} cloud={transfer()!.cloud}
        lock={clearSession} close={()=>transfer.set(null)} saved={(date,uploaded)=>{
          if(uploaded)notice.set('备份成功。')
          if(transfer()?.mode!=='init')lastBackup.set(date)
          void Storage.setItem(backupKey(transfer()!.family),date).catch(()=>{})
        }} complete={async()=>{
          const current=transfer()!
          await showFamily(current.account,current.family,current.parent)
          notice.set(current.mode==='init'?'本机账本已就绪，请登录':'账本已还原，请登录')
        }}/>
    </If>
    <If when={!!recoveryCode()}><RecoveryDialog/></If>
  </View>
}

mount(App)
if(platform.os!=='web')void promptForUpdate({quiet:true,locale:'zh-CN'})
