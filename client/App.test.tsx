import { questions, requiredLabs } from './exam'
import { expect, open, test } from 'nsh/test'
import {Storage} from 'nsh'
import {api,uploadWishImage,type Book} from './api'
import {commitFamily,readFamily} from './localDb'
import {setupLocalPins,unlock} from './localIdentity'
import {digest,emptyFamily,familyDay,shift} from './snapshot'
import {encodeBackup} from './backupFile'

test('signup loads the privacy policy before submitting consent', async () => {
  let requestedVersion = ''
  const origin = 'http://127.0.0.1:8787'
  const app = await open('./App.tsx', {platform:'ios',network:{
    [origin+'/api/privacy']:{body:{version:'policy-1',draft:false,emailSignup:true,sections:[{title:'家长账户',text:'使用邮箱接收验证码。'}]}},
    ['POST '+origin+'/api/auth/signup/request']: request => {
      requestedVersion=JSON.parse(request.body??'').privacyVersion
      return {body:{ok:true}}
    },
  }})
  expect(app.shows('乐乐')).toBe(false)
  await app.press('创建家庭')
  await app.waitFor('使用邮箱注册')
  await app.press('使用邮箱注册')
  await app.type('家长昵称','测试家长')
  await app.type('家长邮箱','parent@example.test')
  await app.type('账户密码','test password')
  await app.type('设置家长 PIN','123456')
  await app.type('再次输入 PIN','123456')
  await app.press('发送验证码')
  await app.waitFor('请先查看并同意当前版本的隐私政策。')
  expect(requestedVersion).toBe('')
  expect(app.enabled('我已阅读并同意隐私政策。')).toBe(false)
  await app.press('查看隐私政策')
  await app.waitFor('版本 policy-1')
  await app.press('关闭隐私政策')
  await app.press('我已阅读并同意隐私政策。')
  await app.press('发送验证码')
  await app.waitFor('邮箱验证码')
  expect(requestedVersion).toBe('policy-1')
})

async function copyStorage(){
  const values:Record<string,string>={}
  for(const key of await Storage.keys())values[key]=(await Storage.getItem(key))!
  return values
}
async function syncStorage(values:Record<string,string>){
  for(const key of await Storage.keys())await Storage.removeItem(key)
  for(const [key,value] of Object.entries(values))await Storage.setItem(key,value)
}

const post=(token:string,path:string,body:Record<string,string|number>={})=>api<any>('/api/'+path,{token,method:'POST',key:crypto.randomUUID(),body})
async function seed(platform:'ios'|'android'='ios'):Promise<Record<string,string>>{
  await open('./App.tsx',{platform})
  await syncStorage({})
  await commitFamily('f',0,emptyFamily('f','p','妈妈','UTC'))
  await setupLocalPins('home1','f','p',{p:'123456'})
  const p=await unlock('f','p','123456')
  const {id}=await post(p,'children',{displayName:'小禾',pin:'123456',guardianPrivacyVersion:'v1'})
  const path='children/'+id+'/'
  await post(p,path+'deposits',{amount:100,title:'零用钱'})
  await post(p,path+'spend',{amount:1,title:'铅笔'})
  const book=await api<Book>('/api/book',{token:p})
  await post(p,'ledger/'+book.ledger.find(e=>e.title==='铅笔')!.id+'/reverse')
  const c=await unlock('f',id,'123456')
  for(const item of requiredLabs.filter(i=>i!=='budget'))await post(c,'book/learning',{item})
  return {...await copyStorage(),'richman-child-profiles':JSON.stringify([{id,displayName:'小禾'}]),
    'richman-family-profile':JSON.stringify({email:'home1',displayName:'妈妈'})}
}

test('offline child can choose built-in wish pictures and local photos', async () => {
  const app=await open('./App.tsx',{platform:'ios',storage:await seed()})
  await app.waitFor('小禾')
  await app.press('小禾')
  await app.type('孩子 PIN','123456')
  await app.press('进入家庭')
  await app.waitFor('嗨，小禾！')
  await app.press('心愿单')
  await app.press('添加心愿')
  expect(app.shows('选图')).toBe(true)
  expect(app.shows('拍照')).toBe(true)
  await app.press('篮球')
})

for (const [platform, origin] of [
  ['ios', 'http://127.0.0.1:8787'],
  ['android', 'http://127.0.0.1:8787'],
] as const) {
  test(platform + ' new family can sign up without email and unlock on the same device',async()=>{
    let signup:Record<string,string>={}
    const app=await open('./App.tsx',{platform,network:{
      [origin+'/api/privacy']:{body:{version:'policy-2',draft:false,emailSignup:false,sections:[]}},
      ['POST '+origin+'/api/auth/signup/family']:request=>{
        signup=JSON.parse(request.body??'')
        return {status:201,body:{token:'test-session',user:{id:'parent1',familyId:'home1',displayName:'家长甲',role:'parent'},unlock:'trusted-device',recoveryCode:'keep-this-code'}}
      },
    }})
    await app.press('创建家庭')
    expect(app.shows('发送验证码')).toBe(false)
    await app.type('家长昵称','家长甲')
    await app.type('家庭账号','Home_123')
    await app.type('账户密码','test password')
    await app.type('设置家长 PIN','012345')
    await app.type('再次输入 PIN','012345')
    await app.press('创建并进入家庭')
    await app.waitFor('请先查看并同意当前版本的隐私政策。')
    expect(Object.keys(signup).length).toBe(0)
    await app.press('查看隐私政策')
    await app.waitFor('版本 policy-2')
    await app.press('关闭隐私政策')
    await app.press('我已阅读并同意隐私政策。')
    await app.press('创建并进入家庭')
    await app.waitFor('keep-this-code')
    expect(signup.account).toBe('home_123')
    expect(signup.privacyVersion).toBe('policy-2')
    await app.press('已保存，进入家庭')
    await app.waitFor('嗨，家长甲！')
    expect(JSON.stringify(app.storage()).includes('keep-this-code')).toBe(false)
    await app.press('切换身份')
    await app.waitFor('进入家庭')
    await app.press('家长甲')
    await app.type('家长 PIN','012345')
    await app.press('进入家庭')
    await app.waitFor('嗨，家长甲！')
    expect(app.requests().filter(req=>!req.url.endsWith('/privacy')&&!req.url.endsWith('/signup/family')).length).toBe(0)
    await app.press('家庭账本')
    await app.waitFor('数据还原')
    expect(app.shows('备份')).toBe(true)
  })

  test(platform + ' child can open the asset forecast', async () => {
    const app=await open('./App.tsx',{platform,storage:await seed(platform)})
    await app.waitFor('小禾')
    await app.press('小禾')
    await app.type('孩子 PIN', '123456')
    await app.press('进入家庭')
    await app.waitFor('嗨，小禾！')
    await app.press('我的账本')
    expect(app.shows('备份')).toBe(false)
    expect(app.shows('数据还原')).toBe(false)
    expect(app.shows('本机备份与文件导入导出')).toBe(false)
    expect(app.shows('撤销记账 · 铅笔')).toBe(true)
    await app.press('算一算')
    await app.waitFor('¥106.99')
    await app.waitFor('¥213.99')
    await app.waitFor('多存 ¥100，预计多赚 ¥7.00 利息。')
    await app.clear('假如今天再存入（元）')
    await app.type('假如今天再存入（元）','200')
    await app.waitFor('¥320.99')
    await app.waitFor('多存 ¥200，预计多赚 ¥14.00 利息。')
    expect(app.shows('开始试算')).toBe(false)
    await app.press('30 天后')
    await app.waitFor('30 天后 >> nth=1')
    await app.waitFor('¥301.67')
    const today=familyDay('UTC'),target=shift(today,32)
    await app.press('想算到哪一天？')
    expect(app.shows('日')).toBe(true)
    if(shift(today,30).slice(0,7)!==today.slice(0,7))await app.press('label:‹')
    expect(app.enabled('label:'+today)).toBe(false)
    if(shift(today,1).slice(0,7)===today.slice(0,7))expect(app.enabled('label:'+shift(today,1))).toBe(true)
    for(let m=today.slice(0,7);m!==target.slice(0,7);m=shift(m+'-01',31).slice(0,7))await app.press('label:›')
    await app.press('label:'+target)
    await app.waitFor('32 天后')
    expect(app.shows(target.replaceAll('-','/'))).toBe(true)
    await app.clear('假如今天再存入（元）')
    await app.type('假如今天再存入（元）','1.001')
    await app.waitFor('请输入 0 至 999999 元，最多两位小数')
    expect(app.shows('¥301.78')).toBe(false)
    await app.clear('假如今天再存入（元）')
    await app.type('假如今天再存入（元）','1000000')
    await app.waitFor('请输入 0 至 999999 元，最多两位小数')
    await app.clear('假如今天再存入（元）')
    await app.waitFor('¥100.59')
    expect(app.shows('请输入 0 至 999999 元，最多两位小数')).toBe(false)
  })
}

test('technical server errors give a readable retry message', async()=>{
  const app=await open('./App.tsx',{platform:'ios',network:{
    'POST http://127.0.0.1:8787/api/auth/login':{status:500,body:{error:'D1_ERROR: SQL failure'}}
  }})
  await signIn(app)
  await app.waitFor('服务暂时不可用，请稍后再试。')
  expect(app.shows('D1_ERROR: SQL failure')).toBe(false)
})

test('rejected family PIN can be retyped without clearing it by hand',async()=>{
  const app=await open('./App.tsx',{platform:'ios',storage:await seed()})
  await app.waitFor('妈妈')
  await app.type('家长 PIN','111111')
  await app.press('进入家庭')
  await app.waitFor('PIN 不正确，请再试一次。')
  expect(app.value('家长 PIN')).toBe('')
})

test('exam requires all answers and allows a single claim after a higher score', async()=>{
  const storage=await seed()
  let fail=false
  let app=await open('./App.tsx',{platform:'ios',storage,modules:{nsh:{
    'Storage.setItem':(key:string,value:string)=>{
      if(fail){fail=false;throw new Error('交卷失败')}
      storage[key]=value
    },
    'Storage.getItem':(key:string)=>storage[key]??null,
    'Storage.keys':()=>Object.keys(storage),
    'Storage.removeItem':(key:string)=>{delete storage[key]},
  }}})
  async function reopen(){
    app=await open('./App.tsx',{platform:'ios',storage:await copyStorage()})
    await app.waitFor('小禾')
    await app.press('小禾')
    await app.type('孩子 PIN','123456')
    await app.press('进入家庭')
    await app.waitFor('嗨，小禾！')
  }
  const p=await unlock('f','p','123456')
  await app.waitFor('小禾')
  await app.press('小禾')
  await app.type('孩子 PIN','123456')
  await app.press('进入家庭')
  await app.waitFor('嗨，小禾！')
  await app.press('财商')
  expect(app.enabled('开始考试')).toBe(false)
  expect(app.shows('还差 1 项就能考试')).toBe(true)
  expect(app.shows('先问问家长：“你同意按这张表奖励我吗？”')).toBe(true)
  expect(app.shows('90–94 分')).toBe(true)
  expect(app.shows('¥120')).toBe(true)
  await app.press('去练习：分配零花钱')
  await app.type('手里有（元）','0')
  await app.press('完成这次练习')
  await app.waitFor('点亮徽章「会做计划」 · 全部练习完成，考试已解锁')
  await app.press('返回财商')
  await app.waitUntil(()=>app.enabled('开始考试'))
  expect(app.shows('练习全部完成，可以考试啦！')).toBe(true)
  for(const score of [80,90]){
    await app.press(score===80?'开始考试':'重新考试')
    expect(app.shows('奖励等级')).toBe(false)
    expect(app.enabled('交卷')).toBe(false)
    for(const [i,q] of questions.entries()){
      const correct=[1,0,2,1,2,0,1,2,0,1,0,2,1,0,2,0,1,2,1,0][i]
      await app.press(q.options[(correct+(i<(100-score)/5?1:0))%3])
      if(i<questions.length-1)await app.press('下一题')
    }
    expect(app.enabled('交卷')).toBe(true)
    if(score===80){
      fail=true
      await app.press('交卷')
      await app.waitFor('交卷失败')
      expect(app.enabled('交卷')).toBe(true)
    }
    await app.press('交卷')
    await app.waitFor('本次 '+score+' 分')
    await app.waitFor(score===90?'挑战成功，达到奖励线！':'再答对 1 题就能达到奖励线，加油！')
    expect(app.shows('申请奖励')).toBe(score===90)
  }
  await app.press('申请奖励')
  await app.waitFor('等待家长验收')
  expect(app.enabled('等待家长验收')).toBe(false)
  await syncStorage(storage)
  const task=(await readFamily('f'))!.tables.learning_exam[0].task_id
  await post(p,'tasks/'+task+'/reject',{reason:'再试'})
  await reopen()
  await app.press('财商')
  await app.press('重新申请奖励')
  await app.waitFor('等待家长验收')
  await syncStorage(app.storage())
  await post(p,'tasks/'+task+'/approve')
  await reopen()
  await app.press('财商')
  await app.waitFor('奖励已领取')
  expect(app.enabled('奖励已领取')).toBe(false)
})

const server='http://127.0.0.1:8787/api/'
const parent={id:'p',familyId:'f',role:'parent',displayName:'妈妈'}
async function signIn(app:Awaited<ReturnType<typeof open>>){
  await app.press('家长登录')
  await app.type('家庭账号或邮箱','home1')
  await app.type('账户密码','password123')
  await app.press('登录')
}
for(const legacy of [true,false])test(legacy?'cancel migration and retry':'restore middle backup on empty device',async()=>{
  const data=emptyFamily('f','p','妈妈','UTC')
  const body=JSON.stringify(data)
  const meta={id:'two',parts:1,digest:await digest(new TextEncoder().encode(body)),createdAt:'2026-01-02T00:00:00Z'}
  let downloads=0
  const app=await open('./App.tsx',{platform:'ios',network:{
    ['POST '+server+'auth/login']:{body:{token:'cloud',user:parent}},
    [server+'snapshots']:{body:legacy?[]:[{...meta,id:'three',createdAt:'2026-01-03T00:00:00Z'},meta,{...meta,id:'one',createdAt:'2026-01-01T00:00:00Z'}]},
    [server+'snapshots/legacy']:{body:meta},
    [server+'snapshots/two/parts/0']:()=>{downloads++;return {body}},
  }})
  await signIn(app)
  if(legacy){
    await app.waitFor('下载旧账')
    await app.press('取消')
    expect(downloads).toBe(0)
    await signIn(app)
  }
  await app.waitFor(legacy?'下载旧账':'预览 2026-01-02 00:00:00 UTC')
  expect(app.shows('备份')).toBe(false)
  await app.press(legacy?'下载旧账':'预览 2026-01-02 00:00:00 UTC')
  await app.waitFor('确认还原')
  expect(downloads).toBe(1)
  await app.press('确认还原')
  await app.waitFor('妈妈的本机 PIN')
  await app.type('妈妈的本机 PIN','123456')
  await app.press('保存本机 PIN')
  await app.waitFor('进入家庭')
  const restarted=await open('./App.tsx',{platform:'ios',storage:app.storage()})
  await restarted.waitFor('妈妈')
  await restarted.type('家长 PIN','123456')
  await restarted.press('进入家庭')
  await restarted.waitFor('嗨，妈妈！')
  expect(restarted.shows('数据管理')).toBe(false)
  expect(restarted.shows('备份')).toBe(false)
  await restarted.press('家庭账本')
  await restarted.waitFor('备份')
  expect(restarted.requests().length).toBe(0)
})

test('a new device can import a family file when the cloud list fails, then set its own PIN',async()=>{
  const files=await encodeBackup(emptyFamily('f','p','家长甲','UTC'))
  const app=await open('./App.tsx',{platform:'android',network:{
    ['POST '+server+'auth/login']:{body:{token:'cloud',user:parent}},
    [server+'snapshots']:{status:503,body:{error:'暂无云服务'}},
  }})
  await signIn(app)
  await app.waitFor('暂无云服务')
  app.onPick(()=>files.map(f=>({name:f.name,data:f.bytes})))
  await app.press('导入备份文件')
  await app.waitFor('确认还原')
  await app.press('确认还原')
  await app.waitFor('家长甲的本机 PIN')
  await app.type('家长甲的本机 PIN','321456')
  await app.press('保存本机 PIN')
  await app.waitFor('家长甲')
  await app.type('家长 PIN','321456')
  await app.press('进入家庭')
  await app.waitFor('嗨，家长甲！')
})

for(const platform of ['ios','android','macos','windows','linux'] as const)test(platform+' local backup, file preview and restore work offline',async()=>{
  const storage=await seed()
  const data=(await readFamily('f'))!
  data.tables.users[0].display_name='妈妈新名字'
  const files=await encodeBackup(data)
  const app=await open('./App.tsx',{platform,storage})
  await app.waitFor('妈妈')
  await app.type('家长 PIN','123456')
  await app.press('进入家庭')
  await app.waitFor('嗨，妈妈！')
  await app.press('家庭账本')
  await app.press('本机备份与文件导入导出')
  await app.waitUntil(()=>app.enabled('创建本机备份'))
  await app.press('创建本机备份')
  await app.waitFor('本机备份已保存。')
  await app.press('预览本机备份')
  await app.waitFor('确认还原')
  await app.press('返回选择')
  app.onPick(()=>[])
  await app.press('导入备份文件')
  expect(app.shows('确认还原')).toBe(false)
  app.onPick(()=>files.map(f=>({name:f.name,data:f.bytes})))
  await app.press('导入备份文件')
  await app.waitFor('确认还原')
  await app.press('确认还原')
  await app.waitFor('妈妈新名字')
  await app.type('家长 PIN','123456')
  await app.press('进入家庭')
  await app.waitFor('嗨，妈妈新名字！')
  await app.press('家庭账本')
  await app.press('本机备份与文件导入导出')
  await app.waitFor('预览本机备份')
  await app.press('预览本机备份')
  await app.waitFor('确认还原')
  await app.press('确认还原')
  await app.waitFor('妈妈')
  expect(app.requests().length).toBe(0)
})

test('restore preview refuses to overwrite a new deposit',async()=>{
  let storage=await seed()
  const data=(await readFamily('f'))!
  const body=JSON.stringify(data)
  const meta={id:'two',parts:1,digest:await digest(new TextEncoder().encode(body)),createdAt:'2026-01-02T00:00:00Z'}
  const app=await open('./App.tsx',{platform:'ios',storage,modules:{nsh:{
    'Storage.getItem':(key:string)=>storage[key]??null,
    'Storage.setItem':(key:string,value:string)=>{storage[key]=value},
    'Storage.keys':()=>Object.keys(storage),
    'Storage.removeItem':(key:string)=>{delete storage[key]},
  }},network:{
    ['POST '+server+'auth/login']:{body:{token:'cloud',user:parent}},
    [server+'snapshots']:{body:[meta]},
    [server+'snapshots/two/parts/0']:{body},
  }})
  await app.waitFor('妈妈')
  await app.type('家长 PIN','123456')
  await app.press('进入家庭')
  await app.waitFor('嗨，妈妈！')
  await app.press('家庭账本')
  await app.press('数据还原')
  expect(app.requests().length).toBe(0)
  await app.type('账户密码','password123')
  await app.press('验证家长身份')
  await app.waitFor('预览 2026-01-02 00:00:00 UTC')
  await app.press('预览 2026-01-02 00:00:00 UTC')
  await app.waitFor('确认还原')
  await syncStorage(storage)
  const p=await unlock('f','p','123456')
  await post(p,'children/'+data.tables.child_accounts[0].child_user_id+'/deposits',{title:'新增',amount:1})
  storage=await copyStorage()
  await app.press('确认还原')
  await app.waitFor('账本已变化，请重新预览。')
  expect(app.shows('确认还原')).toBe(false)
  await syncStorage(storage)
  expect((await readFamily('f'))!.tables.child_accounts[0].principal_cents).toBe(10100)
})

test('privacy and adding children stay offline',async()=>{
  const app=await open('./App.tsx',{platform:'ios',storage:await seed()})
  await app.waitFor('妈妈')
  await app.type('家长 PIN','123456')
  await app.press('进入家庭')
  await app.waitFor('嗨，妈妈！')
  await app.press('家庭成员')
  await app.press('添加')
  await app.type('昵称','小云')
  await app.type('孩子的 6 位 PIN','654321')
  await app.press('查看儿童个人信息保护规则')
  await app.waitFor('儿童个人信息保护规则')
  await app.press('关闭隐私政策')
  await app.press('我是孩子的监护人，已阅读并同意儿童个人信息保护规则。')
  await app.press('确认添加')
  await app.waitFor('小云')
  expect(app.requests().length).toBe(0)
})

for(const platform of ['ios','android'] as const)test(platform+' legacy photo and ledger round trip',async()=>{
  await seed(platform)
  const child=(await readFamily('f'))!.tables.child_accounts[0].child_user_id
  const c=await unlock('f',child,'123456')
  const photo='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const file={type:'image/png',arrayBuffer:async()=>Uint8Array.from(atob(photo),x=>x.charCodeAt(0)).buffer} as File
  const image=await uploadWishImage(file,c)
  await post(c,'book/goals',{title:'图书',amount:5,image,imageKind:'uploaded'})
  const legacy=JSON.stringify(await readFamily('f'))
  const old={id:'legacy1',parts:1,digest:await digest(new TextEncoder().encode(legacy)),createdAt:'2026-01-02T00:00:00Z'}
  const login={['POST '+server+'auth/login']:{body:{token:'cloud',user:parent}}}
  let app=await open('./App.tsx',{platform,network:{...login,
    [server+'snapshots']:{body:[]},
    [server+'snapshots/legacy']:{body:old},
    [server+'snapshots/legacy1/parts/0']:{body:legacy},
  }})
  async function confirm(){
    await app.waitFor('确认还原')
    await app.press('确认还原')
    await app.waitFor('妈妈的本机 PIN')
    await app.type('妈妈的本机 PIN','123456')
    await app.type('小禾的本机 PIN','654321')
    await app.press('保存本机 PIN')
    await app.waitFor('进入家庭')
  }
  async function enter(){
    await app.waitFor('妈妈')
    await app.type('家长 PIN','123456')
    await app.press('进入家庭')
    await app.waitFor('嗨，妈妈！')
  }
  await signIn(app)
  await app.waitFor('下载旧账')
  await app.press('下载旧账')
  await confirm()
  const count=app.requests().length
  await enter()
  await app.press('家庭成员')
  await app.press('存入')
  await app.type('金额（元）','6.78')
  await app.type('来源','压岁钱')
  await app.press('确认记账')
  await app.waitFor('已存入本金 ¥6.78')
  await app.waitFor('¥106.78')
  expect(app.requests().length).toBe(count)
  let uploaded='',meta={...old,id:'new'}
  app=await open('./App.tsx',{platform,storage:app.storage(),network:{...login,
    [server+'snapshots']:{body:[{...old,id:'3'},{...old,id:'2'},old]},
    ['POST '+server+'snapshots/start']:req=>{
      const start=JSON.parse(req.body!)
      expect(start.expectedId).toBe('3')
      meta={...meta,digest:start.digest,parts:start.parts}
      return {body:{id:'new'}}
    },
    ['PUT '+server+'snapshots/new/parts/0']:req=>{uploaded=req.body!;return {body:{ok:true}}},
    ['POST '+server+'snapshots/new/finish']:()=>({body:meta}),
  }})
  await enter()
  await app.press('家庭账本')
  await app.waitFor('备份')
  expect(app.requests().length).toBe(0)
  await app.press('备份')
  await app.type('账户密码','password123')
  await app.press('验证家长身份')
  await app.waitFor('成功后将移除最早备份 2026-01-02 00:00:00 UTC')
  await app.press('确认备份')
  await app.waitUntil(()=>!app.shows('确认备份'))
  expect(/pin_hash|pin_salt|local:|password123/.test(uploaded)).toBe(false)
  expect(JSON.parse(uploaded).images[image]).toBe(photo)
  app=await open('./App.tsx',{platform,network:{...login,
    [server+'snapshots']:{body:[meta]},
    [server+'snapshots/new/parts/0']:{body:uploaded},
  }})
  await signIn(app)
  await app.waitFor('预览 2026-01-02 00:00:00 UTC')
  await app.press('预览 2026-01-02 00:00:00 UTC')
  await confirm()
  await syncStorage(app.storage())
  const restored=(await readFamily('f'))!
  expect(restored.images[image]).toBe(photo)
  expect(restored.tables.ledger_events.map(e=>e.principal_delta_cents).join()).toBe('10000,-100,100,678')
  expect(restored.tables.child_accounts[0].principal_cents).toBe(10678)
},platform==='ios'?60_000:undefined)

test('expired selection refreshes the list without downloading a substitute',async()=>{
  const meta={id:'expired',createdAt:'2026-01-01T00:00:00Z',digest:'',parts:1}
  let lists=0
  const app=await open('./App.tsx',{platform:'ios',network:{
    ['POST '+server+'auth/login']:{body:{token:'cloud',user:parent}},
    [server+'snapshots']:()=>({body:++lists===1?[meta]:[{...meta,id:'fresh',createdAt:'2026-01-02T00:00:00Z'}]}),
  }})
  await signIn(app)
  await app.waitFor('预览 2026-01-01 00:00:00 UTC')
  await app.press('预览 2026-01-01 00:00:00 UTC')
  await app.waitFor('备份已过期，请重新选择。')
  expect(app.shows('预览 2026-01-02 00:00:00 UTC')).toBe(true)
  expect(app.shows('确认还原')).toBe(false)
  expect(app.requests().some(r=>r.url.includes('/parts/'))).toBe(false)
})

test('cached account privacy policy opens offline and submission requires fresh login',async()=>{
  const app=await open('./App.tsx',{platform:'ios',storage:{...await seed(),
    'richman:v2:dev:privacy':JSON.stringify({version:'public-3',draft:false,inAppContact:true,sections:[]})},
    network:{
      ['POST '+server+'auth/login']:{body:{user:parent,token:'cloud'}},
      ['POST '+server+'privacy/requests']:req=>{
        expect(JSON.parse(req.body!).message).toBe('查阅账号')
        return {body:{ok:true}}
      }
    }})
  await app.waitFor('妈妈')
  await app.type('家长 PIN','123456')
  await app.press('进入家庭')
  await app.waitFor('嗨，妈妈！')
  await app.press('个人资料')
  await app.press('隐私政策')
  await app.waitFor('版本 public-3')
  expect(app.requests().length).toBe(0)
  await app.type('联系邮箱','home@example.test')
  await app.type('隐私申请','查阅账号')
  await app.type('账户密码','password123')
  await app.press('提交隐私申请')
  await app.waitFor('隐私申请已记录，等待维护者处理。')
  expect(app.requests().length).toBe(2)
})

test('repair damaged local block from identical cloud snapshot',async()=>{
  const storage=await seed()
  const body=JSON.stringify(await readFamily('f'))
  const index=Object.keys(storage).find(k=>k.endsWith(':db:f:'))!
  storage[JSON.parse(storage[index]).blocks[0]]='broken'
  const meta={id:'two',parts:1,digest:await digest(new TextEncoder().encode(body)),createdAt:'2026-01-02T00:00:00Z'}
  const app=await open('./App.tsx',{platform:'ios',storage,network:{
    ['POST '+server+'auth/login']:{body:{token:'cloud',user:parent}},
    [server+'snapshots']:{body:[meta]},
    [server+'snapshots/two/parts/0']:{body},
  }})
  await app.type('家长 PIN','123456')
  await app.press('进入家庭')
  await app.waitFor('本机账本块损坏，请通过切换家庭重新登录并还原备份。')
  await app.press('切换家庭')
  await app.press('登录其他家庭')
  await app.type('家庭账号或邮箱','home1')
  await app.type('账户密码','password123')
  await app.press('登录')
  await app.waitFor('预览 2026-01-02 00:00:00 UTC')
  await app.press('预览 2026-01-02 00:00:00 UTC')
  await app.waitFor('确认还原')
  await app.press('确认还原')
  await app.waitUntil(()=>!app.shows('确认还原'))
  await syncStorage(app.storage())
  expect(JSON.stringify(await readFamily('f'))).toBe(body)
})

test('verified recovery replaces only the existing parent PIN',async()=>{
  const app=await open('./App.tsx',{platform:'ios',storage:await seed(),network:{
    ['POST '+server+'auth/recover/verify']:{body:{token:'cloud',user:parent}},
  }})
  await app.press('找回云端账号')
  await app.type('家庭账号','home1')
  await app.type('家庭恢复码','recovery-code')
  await app.type('账户密码','password123')
  await app.type('家长 PIN >> nth=1','654321')
  await app.press('重设并登录')
  await app.waitUntil(()=>!app.shows('重设并登录'))
  await syncStorage(app.storage())
  await unlock('f','p','654321')
  expect(await unlock('f','p','123456').catch(()=>null)).toBe(null)
  await unlock('f',(await readFamily('f'))!.tables.child_accounts[0].child_user_id,'123456')
})

test('child retries a failed withdrawal and sees only the confirmed reserve',async()=>{
  const app=await open('./App.tsx',{platform:'android',storage:await seed('android')})
  await app.waitFor('小禾')
  await app.press('小禾')
  await app.type('孩子 PIN','123456')
  await app.press('进入家庭')
  await app.waitFor('嗨，小禾！')
  await app.press('我的账本')
  await app.press('申请支取')
  await app.type('用途','文具')
  await app.type('金额（元）','120')
  await app.press('提交申请')
  await app.waitFor('余额不足或记录状态已变化，请刷新后重试')
  expect(app.shows('文具')).toBe(true)
  await app.clear('金额（元）')
  await app.type('金额（元）','12.34')
  await app.press('提交申请')
  await app.waitFor('已预留 ¥12.34，等待家长给钱 · 可用余额 ¥87.66')
  await app.press('申请存入')
  await app.type('来源','红包')
  await app.type('金额（元）','50')
  await app.press('提交申请')
  await app.waitFor('已申请存入 ¥50.00，等待家长确认')
})
