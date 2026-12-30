import {spawn} from 'node:child_process'
import {mkdtemp,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createServer} from 'node:http'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'

const dir=new URL('../client/.nsh/out/家庭小富翁/',import.meta.url)
const profile=await mkdtemp(join(tmpdir(),'richman-web-'))
const server=createServer(async(req,res)=>{
  // Workers serves HTML at extensionless URLs.
  if(req.url==='/index.html'||req.url==='/shell.html'){
    res.writeHead(307,{Location:req.url==='/index.html'?'/':'/shell'}).end()
    return
  }
  const name=req.url==='/'?'index.html':req.url==='/shell'?'shell.html':req.url.slice(1)
  try{
    if(name.includes('..')||name.includes(':'))throw Error()
    const data=await readFile(new URL(name,dir))
    const mime={js:'application/javascript',wasm:'application/wasm',html:'text/html',css:'text/css',json:'application/json'}
    res.setHeader('Content-Type',mime[name.split('.').pop()]??'application/octet-stream')
    res.end(data)
  }catch{res.writeHead(404).end()}
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const url='http://127.0.0.1:'+server.address().port+'/'
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless','--remote-debugging-port=0','--user-data-dir='+profile,'--no-first-run','about:blank'],{stdio:'ignore'})
try{
  let port
  for(let i=0;i<100&&!port;i++){
    await delay(100)
    port=(await readFile(join(profile,'DevToolsActivePort'),'utf8').catch(()=>'')).split('\n')[0]
  }
  const tabs=await (await fetch('http://127.0.0.1:'+port+'/json')).json()
  const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl)
  await new Promise(resolve=>ws.onopen=resolve)
  let id=0
  const pending=new Map()
  const urls=new Map()
  ws.onmessage=e=>{
    const data=JSON.parse(e.data)
    if(data.method==='Network.requestWillBeSent')urls.set(data.params.requestId,data.params.request.url)
    if(data.method==='Network.loadingFailed')console.log(data.params.errorText,urls.get(data.params.requestId))
    pending.get(data.id)?.(data.result)
    pending.delete(data.id)
  }
  const send=(method,params={})=>new Promise(resolve=>{
    pending.set(++id,resolve)
    ws.send(JSON.stringify({id,method,params}))
  })
  const read=async expression=>(await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true}))?.result?.value
  await send('Network.enable')
  await send('Page.navigate',{url})
  const ready=async()=>{
    for(let i=0;i<80;i++){
      await delay(120)
      if(await read("document.body?.innerText.includes('家长登录')"))return true
    }
    console.log(await read('document.body?.innerText.slice(0,600)'))
    return false
  }
  assert(await ready(),'online startup')
  await delay(2000)
  await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0})
  await send('Page.reload')
  await delay(600)
  assert(await ready(),'offline restart')
  console.log('Chrome offline restart OK')
  ws.close()
}finally{server.close();chrome.kill()}
