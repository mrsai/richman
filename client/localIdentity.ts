import {ApiError} from './api'
import {Storage} from 'nsh'
import {scope,readFamily} from './localDb'

const key=(family:string,user:string)=>scope+'pin:'+JSON.stringify([family,user])
const sessions=new Map<string,{family:string;user:string}>()
export const identity=(token?:string)=>sessions.get(token??'')
export const logout=(token:string)=>sessions.delete(token)
function checkPin(pin:unknown){
  if(typeof pin!=='string'||!/^\d{6}$/.test(pin))throw new ApiError(400,'请输入 6 位 PIN。')
}
async function hash(pin:string,salt:string){
  const encoder=new TextEncoder()
  const secret=await crypto.subtle.importKey('raw',encoder.encode(pin),'PBKDF2',false,['deriveBits'])
  const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',iterations:120000,salt:encoder.encode(salt)},secret,256)
  return btoa(String.fromCharCode(...new Uint8Array(bits)))
}
async function setPin(family:string,user:string,pin:string,keep?:string){
  checkPin(pin)
  const salt=crypto.randomUUID()
  await Storage.setItem(key(family,user),JSON.stringify({salt,hash:await hash(pin,salt),attempts:0,end:0}))
  for(const [token,s] of sessions)if(token!==keep&&s.family===family&&s.user===user)sessions.delete(token)
}
export async function recoverParentPin(family:string,parent:string,pin:string){
  if(await Storage.getItem(key(family,parent)))await setPin(family,parent,pin)
}
// The user ID is fresh and not visible until the family revision is committed.
export async function createChildPin(family:string,user:string,pin:string){
  const k=key(family,user)
  if(await Storage.getItem(k))throw new ApiError(409,'成员已存在')
  await setPin(family,user,pin)
  return ()=>Storage.removeItem(k)
}
export async function changePin(token:string,oldPin:string,newPin:string){
  const current=identity(token)
  if(!current)throw new ApiError(401,'请重新解锁')
  checkPin(newPin)
  try{await verifyPin(current.family,current.user,oldPin)}catch(e){
    if(e instanceof ApiError&&e.status===401)throw new ApiError(400,'当前 PIN 不正确')
    throw e
  }
  if(identity(token)!==current)throw new ApiError(401,'请重新解锁')
  await setPin(current.family,current.user,newPin,token)
}
let queue:Promise<unknown>=Promise.resolve()
export function verifyPin(family:string,user:string,pin:string){
  const verify=async()=>{
    checkPin(pin)
    const k=key(family,user)
    const credential=JSON.parse(await Storage.getItem(k)??'null')
    if(!credential)throw new ApiError(401,'请家长先设置本机 PIN。')
    if(credential.end<=Date.now()){credential.attempts=0;credential.end=Date.now()+900000}
    if(credential.attempts>=5)throw new ApiError(429,'尝试次数过多，请 15 分钟后再试。')
    credential.attempts++
    await Storage.setItem(k,JSON.stringify(credential))
    if(credential.hash!==await hash(pin,credential.salt))throw new ApiError(401,'PIN 不正确，请再试一次。')
    credential.attempts--
    await Storage.setItem(k,JSON.stringify(credential))
  }
  const result=queue.then(()=>{
    const locks=(globalThis as any).navigator?.locks
    return locks?locks.request(key(family,user),verify):verify()
  })
  queue=result.catch(()=>{})
  return result
}
export async function unlock(family:string,user:string,pin:string){
  await verifyPin(family,user,pin)
  if(!(await readFamily(family))?.tables.users.some(u=>u.id===user))throw new ApiError(401,'请重新选择身份。')
  const token='local:'+crypto.randomUUID()
  sessions.set(token,{family,user})
  return token
}

const accountKey=(account:string)=>scope+'account:'+account.trim().toLowerCase()
export async function lookupAccount(account:string):Promise<{familyId:string;parentId:string}|null>{
  return JSON.parse(await Storage.getItem(accountKey(account))??'null')
}
export async function missingPins(familyId:string){
  const snapshot=await readFamily(familyId)
  if(!snapshot)throw new ApiError(404,'请先导入家庭账本')
  const missing:string[]=[]
  for(const user of snapshot.tables.users)if(!await Storage.getItem(key(familyId,user.id)))missing.push(user.id)
  return missing
}
// Called after verified parent login and successful import. Never reset existing PINs on restore.
export async function setupLocalPins(account:string,familyId:string,parentId:string,pins:Record<string,string>){
  const snapshot=await readFamily(familyId)
  if(!account.trim()||!snapshot?.tables.users.some(u=>u.id===parentId&&u.role==='parent'))
    throw new ApiError(403,'家长身份与账本不匹配')
  const missing=await missingPins(familyId)
  for(const id of missing)checkPin(pins[id])
  for(const id of missing)await setPin(familyId,id,pins[id])
  await Storage.setItem(accountKey(account),JSON.stringify({familyId,parentId}))
  for(const [token,s] of sessions)if(s.family===familyId)logout(token)
}
