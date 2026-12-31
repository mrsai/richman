// Only the phone builds need NSH's native share sheet and the Rust toolchain.
import {cp,mkdir,readFile,readdir,writeFile} from 'node:fs/promises'
import {watch} from 'node:fs'
import {spawn} from 'node:child_process'

const dir='client/.nsh/mobile'
const config=JSON.parse(await readFile('client/nsh.json','utf8'))
config.dependencies={'nsh-extra':{version:'=0.10.0',features:['share']}}
config.capabilities.share=true
delete config.capabilities.homeDir
config.capabilities.fs={read:['${dataDir}/exports'],write:['${dataDir}/exports']}
config.entry='Mobile.tsx'
await mkdir(dir,{recursive:true})
// NSH requires bundled assets to be inside the entry's directory.
async function copy(name){
  if(/^(artwork|icons|tsconfig\.json)$|\.tsx?$/.test(name))await cp('client/'+name,dir+'/'+name,{recursive:true})
}
await Promise.all((await readdir('client')).map(copy))
await cp('src/privacy.ts',dir+'/../src/privacy.ts')
await writeFile(dir+'/nsh.json',JSON.stringify(config,null,2))
await writeFile(dir+'/Mobile.tsx',`import {Share} from 'nsh-extra'
import {mobileExport} from './backupFile'
import './App'
mobileExport.share=async files=>(await Share.show({title:'保存家庭账本',files})).action==='shared'
`)
const [command,...args]=process.argv.slice(2)
if(command==='dev')watch('client',{persistent:false},(_,name)=>name&&copy(name))
spawn('nsh',[command,dir,...args],{stdio:'inherit'}).on('exit',code=>{process.exitCode=code??1})
