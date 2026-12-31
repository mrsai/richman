import {signal,Text,View} from 'nsh'
import {Action,Field,Popup,label,muted} from './design'
import {api,ApiError} from './api'
import {listSnapshots,downloadSnapshot,uploadSnapshot,type Meta} from './cloudBackup'
import {DamagedBlock,commitFamily,readBackup,readFamily,revision,saveBackup,scope} from './localDb'
import {exportBackup,pickBackup} from './backupFile'
import {missingPins,setupLocalPins} from './localIdentity'
import {backupLimitMiB,type SnapshotV2} from './snapshot'

export type CloudLogin={token:string;user:{id:string;familyId:string;role:string;displayName:string};recoveryCode?:string}
type Source={id:string}|{legacy:true}|'file'|'local'
type Preview={snapshot:SnapshotV2;revision:number;source:string}
export const backupKey=(family:string)=>scope+'lastBackup:'+family
const time=(value:string)=>value.slice(0,19).replace('T',' ')+' UTC'

export function Backup(props:{
  mode:'backup'|'restore'|'init'|'local'
  account:string;family:string;parent:string;cloud?:string
  lock:()=>void;close:()=>void;complete:()=>Promise<void>;saved:(date:string,uploaded?:boolean)=>void
}){
  const stage=signal('')
  const localDate=signal(''),message=signal('')
  const password=signal(''),legacyPin=signal(false),error=signal(''),busy=signal(false)
  const versions=signal<Meta[]|null>(null),preview=signal<Preview|null>(null)
  const members=signal<{id:string;name:string}[]|null>(null)
  const pins=signal<Record<string,string>>({})
  const committed=signal(false)
  const family=props.family,parent=props.parent,account=props.account,mode=props.mode
  let damagedRevision=0
  let token=props.cloud??''
  const close=()=>props.close()
  async function run(work:()=>Promise<void>){
    if(busy())return
    busy.set(true)
    error.set('')
    message.set('')
    try{await work()}catch(e){
      error.set(e instanceof Error?e.message:'操作失败，请重试。')
    }finally{stage.set('');busy.set(false)}
  }
  async function finish(){
    stage.set('正在保存本机 PIN…')
    await setupLocalPins(account,family,parent,pins())
    await props.complete()
    close()
  }
  async function configure(){
    stage.set('正在读取本机账本…')
    const snapshot=await readFamily(family)
    committed.set(true)
    const missing=await missingPins(family)
    members.set(missing.map(id=>({id,name:snapshot!.tables.users.find(u=>u.id===id)!.display_name})))
    if(!missing.length)await finish()
  }
  async function load(){
    if(!token){
      stage.set('正在验证家长身份…')
      const login=await api<CloudLogin>('/api/auth/login',{method:'POST',body:{
        [account.includes('@')?'email':'account']:account,[legacyPin()?'pin':'password']:password()
      }})
      password.set('')
      if(login.user.role!=='parent'||login.user.id!==parent||login.user.familyId!==family)throw new Error('请使用本家庭家长账号。')
      token=login.token
    }
    if(mode==='init'){
      const current=await revision(family)
      if(current){
        try{return await configure()}catch(e){
          if(!(e instanceof DamagedBlock)||committed())throw e
          damagedRevision=current
        }
      }
    }
    stage.set('正在读取备份列表…')
    const list=await listSnapshots(token)
    versions.set(list)
    props.saved(list[0]?.createdAt??'')
  }
  async function current(){
    const before=await revision(family)
    stage.set('正在读取本机账本…')
    const snapshot=await readFamily(family)
    if(!snapshot||!before||before!==await revision(family))throw new Error('账本已变化，请重新备份。')
    snapshot.createdAt=new Date().toISOString()
    return snapshot
  }
  async function upload(){
    const snapshot=await current()
    stage.set('正在上传备份…')
    const meta=await uploadSnapshot(token,snapshot,versions()?.[0]?.id??null).catch(async failure=>{
      if(failure instanceof ApiError&&failure.status===409){
        await load()
        throw new Error('云端备份已变化，请核对时间后重新确认。')
      }
      throw failure
    })
    props.saved(meta.createdAt,true)
    close()
  }
  async function saveLocal(){
    stage.set('正在备份到本机…')
    localDate.set(await saveBackup(family))
    message.set('本机备份已保存。')
  }
  async function exportFile(){
    const snapshot=preview()?.snapshot??await current()
    stage.set('正在生成备份文件…')
    message.set(await exportBackup(snapshot))
  }
  async function download(source:Source){
    try{
      const before=await revision(family)
      if(mode==='init'&&before!==damagedRevision)throw new Error('本机已有账本，请重新登录。')
      stage.set(typeof source==='string'?'正在读取并校验账本…':'正在下载并校验账本…')
      const snapshot=source==='file'?await pickBackup(family):source==='local'?await readBackup(family):await downloadSnapshot(token,source)
      if(!snapshot)return
      if(snapshot.familyId!==family)throw new Error('账本与家庭不匹配。')
      if(!snapshot.tables.users.some(u=>u.id===parent&&u.role==='parent'))throw new Error('家长身份与账本不匹配。')
      preview.set({snapshot,revision:before,source:source==='file'?'备份文件':source==='local'?'本机备份':'legacy' in source?'旧账':'云端备份'})
    }catch(e){
      if(e instanceof ApiError&&e.status===404&&typeof source==='object'&&'id' in source){
        await load()
        throw new Error('备份已过期，请重新选择。')
      }
      throw e
    }
  }
  async function restore(){
    const value=preview()!
    try{
      stage.set('正在还原账本…')
      await commitFamily(family,value.revision,value.snapshot)
    }catch(e){
      preview.set(null)
      if(await revision(family)!==value.revision)throw new Error('账本已变化，请重新预览。')
      throw e
    }
    committed.set(true)
    props.lock()
    await configure()
  }
  if(token||mode==='local')void run(async()=>{
    if(mode==='local'||mode==='init'){
      try{localDate.set((await readBackup(family))?.createdAt??'')}
      catch{error.set('本机备份无法读取。可以重新创建，或选择其他备份还原。')}
    }
    if(token)await load()
  })
  return <Popup presentation="page" title={mode==='local'?'本机备份与迁移':mode==='backup'?'备份到云端':'还原家庭账本'} busy={busy()} error={error()} close={close} closeLabel={committed()?'稍后设置':'取消'}>
    <View class="gap-4">
      <If when={!!stage()}><Text class="text-[14px] text-[#584a89]">{stage()}</Text></If>
      <If when={!!message()}><Text class="text-[14px] text-[#286c5e]">{message()}</Text></If>
      <If when={(mode==='local'||mode==='init')&&!preview()&&!committed()}>
        <If when={mode==='local'}>
          <Text class={label}>本机备份</Text>
          <Text class={muted()}>只保留 1 份，更新会替换上次备份。卸载或清除数据会一起删除。</Text>
          <Action primary label={localDate()?'替换本机备份':'创建本机备份'} disabled={busy()} press={()=>void run(saveLocal)}/>
        </If>
        <If when={!!localDate()}>
          <Text class={muted()}>{'本机备份时间 '+time(localDate())}</Text>
          <Action label="预览本机备份" disabled={busy()} press={()=>void run(()=>download('local'))}/>
        </If>
        <Text class={label}>用文件迁移账本</Text>
        <Text class={muted()}>文件含全家账本、学习记录和照片，不含 PIN。文件未加密，请妥善保管。分卷时请保存并一起选择全部 .richman 文件。</Text>
        <If when={mode==='local'}><Action label="导出当前账本" disabled={busy()} press={()=>void run(exportFile)}/></If>
        <Action label="导入备份文件" disabled={busy()} press={()=>void run(()=>download('file'))}/>
        <If when={mode==='init'}><Text class={label}>从云端还原</Text></If>
      </If>
      <If when={mode!=='local'&&!versions()&&!committed()&&!preview()}>
        <If when={!props.cloud}>
          <Text>{account}</Text>
          <Field label={legacyPin()?'旧账户 PIN':'账户密码'} masked value={password()} change={password.set}/>
          <Action disabled={busy()} label={legacyPin()?'使用账户密码':'旧账户使用 PIN'} press={()=>{legacyPin.set(!legacyPin());password.set('')}}/>
        </If>
        <Action primary label={props.cloud?'重新加载':'验证家长身份'} disabled={busy()} press={()=>void run(load)}/>
      </If>
      <If when={!!versions()&&!preview()&&!committed()}>
        <If when={mode==='backup'} else={
          <If when={!!versions()?.length} else={
            <If when={mode==='init'} else={<Text>暂无备份</Text>}>
              <Text>请停止使用旧版。下载旧账后可预览，旧云记录会保留，不会自动合并。</Text>
              <Action primary label="下载旧账" disabled={busy()} press={()=>void run(()=>download({legacy:true}))}/>
            </If>
          }>
            <Text>数据还原 · 选择备份时间</Text>
            <Each of={versions()??[]} key={item=>item.id}>{item=>
              <Action label={'预览 '+time(item().createdAt)} disabled={busy()} press={()=>void run(()=>download({id:item().id}))}/>}
            </Each>
          </If>
        }>
          <Text>将上传整户账本和照片，不含 PIN 和登录凭据。{'编码后每份上限 '+backupLimitMiB+' MiB。'}</Text>
          <If when={versions()?.length===3}><Text>{'成功后将移除最早备份 '+time(versions()?.[2]?.createdAt??'')}</Text></If>
          <Action primary label="确认备份" disabled={busy()} press={()=>void run(upload)}/>
        </If>
      </If>
      <If when={!!preview()&&!committed()}>
        <Text class={label}>{preview()?.source+' · '+time(preview()?.snapshot.createdAt??'')}</Text>
        <Text>{preview()?.snapshot.tables.users.length+' 人 · '+preview()?.snapshot.tables.ledger_events.length+' 条流水'}</Text>
        <Text class={muted()}>{preview()?.snapshot.tables.learning_progress.length+' 条学习记录 · '+preview()?.snapshot.tables.uploaded_assets.length+' 张照片'}</Text>
        <Text>确认后将覆盖本机整个家庭账本和照片，不合并。云端备份保持不变。</Text>
        <Action primary label="确认还原" disabled={busy()} press={()=>void run(restore)}/>
        <Text class={muted()}>也可以只导出这份备份，不替换本机账本。文件含照片且未加密，请妥善保管。</Text>
        <Action label="导出这份备份" disabled={busy()} press={()=>void run(exportFile)}/>
        <Action label="返回选择" disabled={busy()} press={()=>{preview.set(null);message.set('');error.set('')}}/>
      </If>
      <If when={committed()}>
        <Text>账本已在本机。请为新成员设置 6 位 PIN，已有 PIN 保持不变。稍后可由家长重新登录继续设置。</Text>
        <Each of={members()??[]} key={item=>item.id}>{item=>
          <Field masked keyboard="number-pad" limit={6} label={item().name+'的本机 PIN'} value={pins()[item().id]??''} change={value=>pins.set({...pins(),[item().id]:value})}/>}
        </Each>
        <Action primary label="保存本机 PIN" disabled={busy()} press={()=>void run(members()?finish:configure)}/>
      </If>
    </View>
  </Popup>
}
