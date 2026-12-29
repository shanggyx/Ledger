'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const qa='F:/UserData/Ledger/QA'
const root=path.resolve(process.env.LEDGER_UI_PATH||process.cwd())
if(!process.versions.electron){
 fs.mkdirSync(qa,{recursive:true})
 const dir=fs.mkdtempSync(path.join(qa,'typing-'))
 const env={...process.env,LEDGER_TYPE_DIR:dir,TEMP:dir,TMP:dir,ELECTRON_NO_ATTACH_CONSOLE:'1'}
 delete env.ELECTRON_RUN_AS_NODE
 const scale=process.env.LEDGER_SCALE
 if(scale)assert.ok(['1','1.25','1.5','1.75','2'].includes(scale))
 const p=spawnSync(require('electron'),[__filename,...(scale?['--force-device-scale-factor='+scale]:[]),'--noerrdialogs','--disable-crash-reporter','--user-data-dir='+dir],{windowsHide:true,env,stdio:'inherit',timeout:300000})
 console.log(dir)
 if(p.error)throw p.error
 process.exitCode=p.status??1
}else{
 const {app,Menu,BrowserWindow,ipcMain}=require('electron')
 const dir=process.env.LEDGER_TYPE_DIR
 for(const name of ['userData','sessionData','temp','logs','crashDumps'])app.setPath(name,dir)
 app.disableHardwareAcceleration()
 const version=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version
 const prefs={inputCaps:{chars:500000,count:20,single:20,total:64,members:150,expanded:64}}
 const state={version,draft:'',prefs,rows:[],reports:[],limits:{},session:{name:'输入测试',generation:1}}
 ipcMain.handle('ledger',(_e,action,p)=>{
  if(action==='draft'){state.draft=p.text;return {value:true}}
  if(action==='state')return {value:state}
  if(action==='session')return {value:state.session}
  throw Error(action)
 })
 async function test(){
  Menu.setApplicationMenu(null)
  const win=new BrowserWindow({show:false,width:1320,height:904,frame:false,webPreferences:{backgroundThrottling:false,preload:path.join(root,'preload.cjs'),contextIsolation:true,sandbox:true}})
  win.on('show',()=>app.exit(4))
  const wc=win.webContents,run=code=>wc.executeJavaScript(code)
  const boot=new Promise(res=>ipcMain.once('page-ready',res))
  await win.loadFile(path.join(root,'ui/index.html'))
  await boot
  assert.ok(await run("!!$('#input')"),await run("document.body.innerText.slice(-250)"))
  console.log('Testing Ledger',version,process.versions.electron)
  if(process.env.LEDGER_SCENARIO){
   const scenario=require(path.resolve(process.env.LEDGER_SCENARIO))
   return scenario({dir,win,wc,run,state,version})
  }
  const results=[]
  const sizes=JSON.parse(process.env.LEDGER_LENGTHS||'[1000,10000,100000,499900]')
  for(const n of sizes)for(const kind of ['lines','plain']){
   const rounds=n>200000?6:n>50000?16:44
   const data=await run('('+batch.toString()+')('+n+',"'+kind+'",'+rounds+')')
   assert.equal(data.length,n+rounds)
   assert.equal(data.length,state.draft.length)
   assert.equal(win.isVisible(),false)
   console.log(JSON.stringify(data))
   results.push(data)
   fs.writeFileSync(path.join(dir,'typing.json'),JSON.stringify({version,electron:process.versions.electron,results},null,2))
  }
 }
 // Browser text insertion followed by style and layout. No system input or clipboard.
 async function batch(n,kind,rounds){
  const seed=kind==='lines'?'今天在食堂午饭 18 元，晚上地铁 5 元\n':'今天在食堂午饭 18 元，晚上地铁 5 元。'
  const initial=seed.repeat(Math.ceil(n/seed.length)).slice(0,n)
  const api=typeof draftEditor==='undefined'?null:draftEditor
  const wait=ms=>new Promise(r=>setTimeout(r,ms))
  const layout=()=>document.querySelector('.compose').getBoundingClientRect().bottom
  const start=performance.now()
  const box=$('#input')
  if(api)api.set(initial)
  else{box.value=initial;box.dispatchEvent(new InputEvent('input',{bubbles:true}))}
  const place=p=>{if(api)api.place(p);else{box.focus({preventScroll:true});box.setSelectionRange(p,p);box.scrollTop=box.scrollHeight}}
  place(n);layout()
  const load=performance.now()-start
  await wait(135)
  const times=[]
  for(let i=0;i<rounds;i++){
   if(i===Math.floor(rounds/2)){place(Math.floor(n/2));layout();await wait(75)}
   const then=performance.now()
   if(!document.execCommand('insertText',false,'记'))throw Error('insertText did not run')
   await Promise.resolve()
   layout()
   times.push(performance.now()-then)
   await wait(2)
  }
  await wait(65)
  const length=api?api.read().length:box.value.length
  const saving=performance.now()
  await flush()
  const flushMs=performance.now()-saving
  times.sort((a,b)=>a-b)
  const pct=p=>+times[Math.min(rounds-1,Math.ceil(rounds*p)-1)].toFixed(2)
  return {n,kind,rounds,length,load:+load.toFixed(2),p50:pct(.5),p95:pct(.95),max:pct(1),over16:times.filter(x=>x>16.7).length,flushMs:+flushMs.toFixed(2)}
 }
 app.whenReady().then(test).then(()=>app.exit(0),e=>{console.error(e);app.exit(1)})
}
