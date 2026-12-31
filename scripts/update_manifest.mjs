import {access,mkdtemp,readFile,rm,symlink,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {spawn} from 'node:child_process'

const app=JSON.parse(await readFile('client/nsh.json','utf8'))
const release=resolve('output',`v${app.version}`,'release')
const notes=resolve('output',`v${app.version}`,'release-notes.md')
const archives=['linux-x64.tar.gz','mac-arm64.zip','windows-x64.zip']
  .map(suffix=>join(release,`Richman-${app.version}-${suffix}`))
const configDir=await mkdtemp(join(tmpdir(),'richman-release-'))

try{
  await access(notes)
  await writeFile(join(configDir,'nsh.json'),JSON.stringify({
    id:'dev.pages.richmanfamily.ledger',name:app.name,version:app.version,
    updater:{github:'mrsai/richman'},
  }))
  await symlink(resolve('client/App.tsx'),join(configDir,'App.tsx'))
  const args=['update-manifest','--entry',configDir,
    '--link','android=https://richman-download.pages.dev/#download',
    '--link','ios=https://richman-family.pages.dev/',
    '--base-url',`https://github.com/mrsai/richman/releases/download/v${app.version}`,
    '--notes',notes,'--out',release,...archives]
  const code=await new Promise((accept,reject)=>{
    const child=spawn(process.env.NSH??'nsh',args,{stdio:'inherit'})
    child.once('error',reject)
    child.once('exit',code=>accept(code??1))
  })
  if(code!==0)process.exitCode=code
  else{
    const path=join(release,'latest.json')
    const manifest=JSON.parse(await readFile(path,'utf8'))
    // Match NSH's runtime platform names to its archive naming shorthand.
    for(const [from,to] of Object.entries({
      'linux-x64':'linux-x86_64',
      'mac-arm64':'macos-aarch64',
      'windows-x64':'windows-x86_64',
    }))if(manifest.platforms[from]){
      manifest.platforms[to]=manifest.platforms[from]
      delete manifest.platforms[from]
    }
    for(const platform of ['android','ios','linux-x86_64','macos-aarch64','windows-x86_64'])
      if(!manifest.platforms[platform])throw Error(`The release is missing the ${platform} update target`)
    await writeFile(path,JSON.stringify(manifest,null,2)+'\n')
  }
}finally{
  await rm(configDir,{recursive:true,force:true})
}
