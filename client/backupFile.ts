import {Picker,platform} from 'nsh'
import {revealPath} from 'nsh/desktop'
import {mkdir,readdir,unlink,writeFile} from 'fs/promises'
import {homedir} from 'os'
import process from 'process'
import {backupLimitMiB,digest,validateSnapshot,type SnapshotV2} from './snapshot'

const limit=backupLimitMiB*1024*1024
// Native Shell writes at most 8 MiB per file. The header travels with each part.
const partSize=8*1024*1024-128
const maxParts=Math.ceil(limit/partSize)
const tooLarge=()=>new Error('账本和照片合计不能超过 '+backupLimitMiB+' MiB。')
const damaged=()=>new Error('备份文件不完整或已损坏，请选择同一份备份的全部文件。')

export async function encodeBackup(snapshot:SnapshotV2){
  const data=new TextEncoder().encode(JSON.stringify(validateSnapshot(snapshot,snapshot.familyId)))
  if(data.length>limit)throw tooLarge()
  const hash=await digest(data)
  const size=platform.os==='web'?limit:partSize
  const count=Math.ceil(data.length/size)
  const name='Richman-'+new Date(snapshot.createdAt).toISOString().slice(0,19).replace(/:/g,'-')+'-'+hash.slice(0,8)
  return Array.from({length:count},(_,index)=>{
    const header=new TextEncoder().encode('Richman/2 '+hash+' '+(index+1)+'/'+count+'\n')
    const part=data.subarray(index*size,(index+1)*size)
    const bytes=new Uint8Array(header.length+part.length)
    bytes.set(header)
    bytes.set(part,header.length)
    return {name:name+(count>1?'-'+(index+1)+'of'+count:'')+'.richman',bytes}
  })
}

export async function decodeBackup(files:File[],family:string){
  if(files.length>maxParts||files.reduce((n,f)=>n+f.size,0)>limit+128*maxParts)throw tooLarge()
  const parts:Uint8Array[]=[]
  let hash='',length=0
  for(const file of files){
    const bytes=new Uint8Array(await file.arrayBuffer())
    const line=bytes.subarray(0,128).indexOf(10)
    if(line<0)throw damaged()
    const header=/^Richman\/2 ([0-9a-f]{64}) ([1-9]\d*)\/([1-9]\d*)$/.exec(new TextDecoder().decode(bytes.subarray(0,line)))
    if(!header||hash&&hash!==header[1]||Number(header[3])!==files.length)throw damaged()
    hash=header[1]
    const index=Number(header[2])-1
    if(index>=files.length||parts[index]||bytes.length<=line+1)throw damaged()
    parts[index]=bytes.subarray(line+1)
    length+=parts[index].length
  }
  if(length>limit)throw tooLarge()
  const data=new Uint8Array(length)
  let offset=0
  for(const part of parts){data.set(part,offset);offset+=part.length}
  if(await digest(data)!==hash)throw damaged()
  try{return validateSnapshot(JSON.parse(new TextDecoder().decode(data)),family)}
  catch{throw new Error('文件中的账本无效，或不属于当前家庭。')}
}

export async function pickBackup(family:string){
  const picked=await Picker.pickFiles({multiple:true,limit:maxParts,maxSize:limit+128})
  if(!picked.length)return null
  return decodeBackup(picked.map(item=>{
    if(!item.file)throw tooLarge()
    return item.file
  }),family)
}

// The mobile entry registers the system share sheet. Desktop and web need no native extension.
export const mobileExport:{share?:(files:string[])=>Promise<boolean>}={}

export async function exportBackup(snapshot:SnapshotV2){
  const files=await encodeBackup(snapshot)
  if(platform.os==='web'){
    const link=(globalThis as any).document.createElement('a')
    link.download=files[0].name
    const url=URL.createObjectURL(new Blob([files[0].bytes],{type:'application/octet-stream'}))
    link.href=url
    link.click()
    setTimeout(()=>URL.revokeObjectURL(url),60000)
    return '已请求下载，请检查浏览器的下载记录。'
  }
  const mobile=platform.os==='ios'||platform.os==='android'
  if(mobile&&!mobileExport.share)throw new Error('请使用支持系统分享的移动端安装包。')
  const folder=mobile?process.dataDir+'/exports':homedir()+'/Downloads/Richman'
  await mkdir(folder,{recursive:true,mode:0o700})
  if(mobile){
    // Android may still be reading the files after the chooser returns.
    for(const old of await readdir(folder)){
      if(old.startsWith('Richman-')&&old.endsWith('.richman'))await unlink(folder+'/'+old)
    }
  }
  const paths=files.map(f=>folder+'/'+f.name)
  for(const [i,file] of files.entries())await writeFile(paths[i],file.bytes)
  if(!mobile){
    await revealPath(paths[0]).catch(()=>{})
    return '已导出 '+files.length+' 个文件到 '+folder
  }
  let shared=false
  try{
    shared=await mobileExport.share!(paths)
    return shared?'已交给系统处理，请确认已保存全部 '+files.length+' 个文件。':'已取消导出。'
  }finally{
    if(!shared||platform.os==='ios')for(const path of paths)await unlink(path).catch(()=>{})
  }
}
