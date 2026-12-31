import {Storage,platform,appInfo} from 'nsh'
import {nativeReleaseOrigin} from './online'
import {digest,validateSnapshot,type SnapshotV2} from './snapshot'

export const scope='richman:v2:'+(platform.os==='web'?'web':appInfo().development?'dev':nativeReleaseOrigin)+':'
export class DamagedBlock extends Error {}
const conflict=()=>new Error('账本已变化，请刷新后重新预览。')
let queue:Promise<unknown>=Promise.resolve()
function serial<T>(operation:()=>Promise<T>){
  const result=queue.then(operation)
  queue=result.catch(()=>{})
  return result
}
type RecordData={rev:number;data:SnapshotV2|null}
function web(id:string|string[],expected?:number,next?:SnapshotV2){
  return new Promise<RecordData>((resolve,reject)=>{
    // The native TypeScript environment omits browser-only IndexedDB declarations.
    const request=(globalThis as any).indexedDB.open(scope,1)
    request.onupgradeneeded=()=>request.result.createObjectStore('families')
    request.onerror=()=>reject(request.error)
    request.onsuccess=()=>{
      const db=request.result
      const tx=db.transaction('families',next?'readwrite':'readonly')
      const store=tx.objectStore('families')
      const read=store.get(id)
      let result:RecordData
      tx.onabort=()=>{db.close();reject(tx.error??conflict())}
      tx.oncomplete=()=>{db.close();resolve(result)}
      read.onsuccess=()=>{
        result=read.result??{rev:0,data:null}
        if(!next)return
        if(result.rev!==expected){tx.abort();return}
        result={rev:expected+1,data:next}
        store.put(result,id)
      }
    }
  })
}
async function access(id:string,expected?:number,next?:SnapshotV2,onlyRevision=false,backup=false):Promise<RecordData>{
  if(platform.os==='web')return web(backup?['backup',id]:id,expected,next)
  const key=scope+(backup?'backup:':'db:')+encodeURIComponent(id)+':'
  const raw=await Storage.getItem(key)
  const {rev,blocks}:{rev:number;blocks:string[]}=raw?JSON.parse(raw):{rev:0,blocks:[]}
  const clean=async(keep:string[])=>{
    for(const k of await Storage.keys())if(k.startsWith(key)&&/^[a-f0-9]{64}$/.test(k.slice(key.length))&&!keep.includes(k))await Storage.removeItem(k)
  }
  if(blocks.some(k=>!k.startsWith(key)||!/^[a-f0-9]{64}$/.test(k.slice(key.length))))throw new Error('账本索引损坏。')
  await clean(blocks)
  if(onlyRevision)return {rev,data:null}
  if(!next){
    if(!raw)return {rev,data:null}
    let text=''
    for(const block of blocks){
      const part=await Storage.getItem(block)
      if(!part||block!==key+await digest(new TextEncoder().encode(part)))throw new DamagedBlock('本机账本块损坏，请通过切换家庭重新登录并还原备份。')
      text+=part
    }
    return {rev,data:JSON.parse(text)}
  }
  if(expected!==rev)throw conflict()
  const updated:string[]=[]
  // Separate photos so adding one entry never rewrites the image collection.
  const chunks=[JSON.stringify({version:2,familyId:id,createdAt:next.createdAt,tables:next.tables,images:{}}).slice(0,-2)]
  for(const [image,data] of Object.entries(next.images)){
    chunks.push((chunks.length>1?',':'')+JSON.stringify(image)+':',JSON.stringify(data))
  }
  chunks.push('}}')
  for(const chunk of chunks)for(let offset=0;offset<chunk.length;){
    let end=Math.min(offset+65536,chunk.length)
    if(end<chunk.length&&/[\uD800-\uDBFF]/.test(chunk[end-1]))end--
    const part=chunk.slice(offset,end)
    offset=end
    const block=key+await digest(new TextEncoder().encode(part))
    if(await Storage.getItem(block)!==part){
      await Storage.setItem(block,part)
      if(await Storage.getItem(block)!==part)throw new Error('本机存储校验失败。')
    }
    updated.push(block)
  }
  await Storage.setItem(key,JSON.stringify({rev:rev+1,blocks:updated}))
  await clean(updated).catch(()=>{})
  return {rev:rev+1,data:next}
}
export function revision(id:string){return serial(async()=>(await access(id,undefined,undefined,true)).rev)}
export function readFamily(id:string){
  return serial(async()=>{
    const {data}=await access(id)
    return data?validateSnapshot(data,id):null
  })
}
export async function commitFamily(id:string,expected:number,next:SnapshotV2){
  const stable=validateSnapshot(JSON.parse(JSON.stringify(next)),id)
  return serial(async()=>(await access(id,expected,stable)).rev)
}

// Keep one independent copy. It uses the same atomic write as the live ledger.
export function readBackup(id:string){
  return serial(async()=>{
    const {data}=await access(id,undefined,undefined,false,true)
    return data?validateSnapshot(data,id):null
  })
}
export function saveBackup(id:string){
  return serial(async()=>{
    const {data}=await access(id)
    const snapshot=validateSnapshot(data,id)
    snapshot.createdAt=new Date().toISOString()
    const previous=await access(id,undefined,undefined,true,true)
    await access(id,previous.rev,snapshot,false,true)
    return snapshot.createdAt
  })
}
