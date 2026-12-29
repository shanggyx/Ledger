'use strict'
const {app,BrowserWindow,ipcMain,dialog,safeStorage,Menu}=require('electron')
const path=require('node:path'),fs=require('node:fs'),{Worker}=require('node:worker_threads')
const {pathToFileURL}=require('node:url')
const {Accounts}=require('./lib/accounts.cjs'),{Vault}=require('./lib/vault.cjs')
const InputLimits=require('./ui/input-limits.js')
const B=require('./ui/core.js'),L=require('./lib/ledger.cjs'),Report=require('./ui/report.js')
const clients=require('./lib/assist-clients.cjs'),api=require('./lib/assist-api-providers.cjs')
const {executable}=require('./lib/assist-runtime.cjs')
const update=require('./lib/update.cjs')
const check=process.argv.includes('--ledger-check'),test=!app.isPackaged&&process.env.LEDGER_TEST==='1'
const hidden=check||test
const base='F:\\UserData\\Ledger'
const root=check?path.join(base,'QA','Check'):test?path.join(base,'QA',process.env.LEDGER_RUN?.replace(/\W/g,'')||'test'):base
const workspace=path.join(root,'Workspace')
const ui=path.join(__dirname,'ui/index.html')
let win,accounts,vault,book,abort=new AbortController(),latest,working=false,storageError=''
function log(error){
 if(test)console.error(error);try{fs.appendFileSync(path.join(root,'ledger.log'),new Date().toISOString()+' '+String(error.code||error.name||'工作区错误')+'\n')}catch{}
}
process.on('uncaughtException',e=>{log(e);app.exit(1)})
process.on('unhandledRejection',log)
app.setAppUserModelId('io.github.shanggyx.Ledger')
app.disableHardwareAcceleration()
app.commandLine.appendSwitch('disable-breakpad')
app.commandLine.appendSwitch('disable-crash-reporter')
app.commandLine.appendSwitch('disable-background-networking')
try{
 fs.mkdirSync('F:\\UserData',{recursive:true})
 const real=fs.realpathSync.native('F:\\UserData')
 if(!/^F:\\/i.test(real)||fs.existsSync(base)&&!/^F:\\/i.test(fs.realpathSync.native(base)))throw Error('数据路径不在 F 盘')
 const st=fs.statfsSync(real)
 if(st.bavail*st.bsize<256*1024**2)throw Error('F 盘剩余不足 256 MB')
 for(const [name,sub] of [['userData','Profile'],['sessionData','Profile'],['temp','Temp'],['crashDumps','Temp/Crashes'],['logs','Logs']]){
  const dir=path.join(root,sub)
  fs.mkdirSync(dir,{recursive:true});app.setPath(name,dir)
 }
 process.env.TEMP=process.env.TMP=fs.realpathSync.native(app.getPath('temp'))
 fs.mkdirSync(workspace,{recursive:true})
}catch(e){
 // No workspace is ever opened elsewhere. An explicit launch can display a local error page.
 storageError='F 盘空间不足、不可写或未连接。账本位置已保留，请检查 F 盘后重新启动。'
 if(hidden)app.exit(2)
}
const trusted=e=>win&&!win.isDestroyed()&&e.sender===win.webContents&&e.senderFrame===win.webContents.mainFrame&&e.senderFrame.url===pathToFileURL(ui).href
const notify=why=>{if(win&&!win.isDestroyed())win.webContents.send('change',why)}
function closeVault(){
 abort.abort();abort=new AbortController()
 clients.reset()
 for(const id of api.ids)api.configure(id,null)
 vault?.close();vault=null;book=null
}
function openVault(){
 if(!vault&&accounts.user){
  vault=new Vault(accounts)
  try{
   book=vault.read('book',L.blank())
   for(const [id,config] of Object.entries(vault.read('credentials',{})))api.configure(id,config.key,config.model)
   for(const [id,loc] of Object.entries(vault.read('clients',{})))try{clients.configure(id,loc,executable)}catch{}
  }catch(e){closeVault();throw Error('账本读取失败，已停止写入。请保留原工作区。')}
 }
}
function commit(next){
 if(accounts.expired())throw Error('登录已过期')
 vault.write('book',next);book=next
}
const providers=()=>clients.ids.map(id=>clients.describe(id,executable))
function snapshot(){
 openVault()
 return {...L.expose(book),session:accounts.status(),version:app.getVersion(),workspace,providers:providers(),reminder:L.due(book).reminder,latest,updateStatus}
}
function worker(arg){
 return new Promise((resolve,reject)=>{
  const w=new Worker(path.join(__dirname,'lib/import.cjs'),{workerData:{...arg,known:book.rows,job:'import',now:B.stamp()},resourceLimits:{maxOldGenerationSizeMb:384}})
  const timer=setTimeout(()=>{reject(Error('解析超时，请拆分文件后重试'));w.terminate()},60000)
  w.once('message',m=>{clearTimeout(timer);w.terminate();m.error?reject(Error(m.error)):resolve(m.data)})
  w.once('error',e=>{clearTimeout(timer);reject(e)})
  w.once('exit',()=>{clearTimeout(timer);reject(Error('文件解析已停止，请核对格式或减小文件'))})
 })
}
async function runReport(p,auto=false){
 const id=book.revision,owner=accounts.user.id,signal=abort.signal
 const data=L.prepareReport(book,p.span,p.mode,auto)
 const provider=p.ai?book.prefs.provider:'local'
 const report=await L.analyze(data,provider,signal)
 if(signal.aborted||id!==book?.revision||owner!==accounts.user?.id)throw Error('账本已变化，请重新生成')
 if(accounts.expired())throw Error('登录已过期')
 if(auto&&!L.due(book).span)return
 commit({...book,reports:[report,...book.reports].slice(0,80)})
 return report
}
let updateController,autoController,installingFiles=false,leavingForUpdate=false
// Never pass cookies, a renderer URL, user input or a local account to GitHub.
const fetchUpdate=test?async()=>{throw Error('offline test')}:require('./lib/github.cjs').fetchUpdate
const restart=require('./lib/restart.cjs')
const updateId=process.argv.find(x=>/^--ledger-update-id=[0-9a-f]{32}$/.test(x))?.split('=')[1]
const afterUpdate=process.argv.includes('--ledger-after-update')
let updateStatus=restart.previous(base,app.getVersion())
function progress(percent,phase,detail,cancellable=true){
 if(!win||win.isDestroyed())return
 if(!hidden)win.setProgressBar(percent<0?-1:percent/100)
 win.webContents.send('update-progress',{percent,phase,detail,cancellable})
}
async function changeVersion(action,p){
 if(updateController||leavingForUpdate)throw Error('已有更新任务正在进行')
 const install=action==='install'
 if(install){
  if(!app.isPackaged||hidden||!fs.existsSync(path.join(path.dirname(process.execPath),'Ledger.install.ini')))throw Error('请使用安装版进行更新。便携版请从 GitHub Releases 下载新版。')
  if(!p.confirmed||!latest||p.version!==latest.version)throw Error('请重新检查并确认更新版本')
  if(accounts.active>1||working||ticking)throw Error('请等待正在进行的账本操作完成后重试')
 }
 autoController?.abort()
 const controller=updateController=new AbortController(),signal=controller.signal
 try{
  if(!install){
   latest=null
   latest=await update.check(base,app.getVersion(),true,process.execPath,{progress,signal,fetch:fetchUpdate})
   checked=Date.now()
   if(signal.aborted)throw Error('已取消更新')
   return {...snapshot(),checked:true}
  }
  let plan=await update.prepare(base,app.getVersion(),latest,{progress,signal,fetch:fetchUpdate})
  if(signal.aborted)throw Error('已取消更新')
  if(accounts.expired())throw Error('登录已过期，请登录后重新检查更新')
  installingFiles=true
  if(plan.mode==='apply'){
   plan=await restart.applyInApp(plan,progress)
   progress(94,'正在重启拾账','已安装 v'+plan.version+'，即将打开新版',false)
  }else progress(86,'即将替换运行时','拾账将暂时关闭，安装完成后会自动打开',false)
  restart.handoff(app,plan)
  leavingForUpdate=true
  // The renderer already awaited the encrypted draft write; a second close
  // handshake here could strand the relauncher waiting for an old instance.
  win.allowClose=true
  setImmediate(()=>app.quit())
  return true
 }finally{
  if(!leavingForUpdate){installingFiles=false;updateController=null;if(!hidden&&!win.isDestroyed())win.setProgressBar(-1)}
 }
}
async function handle(action,p){
 openVault()
 if(action==='state')return {...snapshot(),draft:vault.read('draft','')}
 if(action==='draft'){
  vault.write('draft',InputLimits.assertText(p.text,InputLimits.get(book.prefs)));return true
 }
 if(action==='import'){
  const caps=InputLimits.get(book.prefs)
  const input=InputLimits.assertText(p.input??'',caps),files=p.files??[]
  if(!Array.isArray(files)||files.some(f=>typeof f!=='string'))throw Error('文件列表无效')
  InputLimits.assertCount(files.length+InputLimits.usage(input,[]).links,caps)
  return worker({input,files,caps,force:['in','out'].includes(p.force)?p.force:''})
 }
 if(action==='report'){
  const rep=await runReport(p)
  return {report:rep,state:snapshot()}
 }
 if(action==='export'){
  const old=book.reports.find(r=>r.id===p.id)
  const rep=B.report(book.rows,old?.span||p.span,old?.mode||p.mode)
  if(old)Object.assign(rep,old)
  const csv=p.format==='csv',ext=csv?'csv':'html'
  const dir=path.join(root,'Reports');fs.mkdirSync(dir,{recursive:true})
  const target=path.join(dir,'拾账-'+Report.name[rep.mode]+'-'+rep.span[0].slice(0,10)+'-'+rep.span[1].slice(0,10)+'.'+ext)
  const res=hidden?{filePath:target}:await dialog.showSaveDialog(win,{title:'保存报告',defaultPath:target,filters:[{name:csv?'CSV 明细':'可交互 HTML 报告',extensions:[ext]}]})
  if(res.canceled)return ''
  if(path.extname(res.filePath).toLowerCase()!=='.'+ext)throw Error('文件扩展名应为 .'+ext)
  const content=csv?Report.csv(rep):Report.download(rep,fs.readFileSync(path.join(__dirname,'ui/report.css'),'utf8'))
  await fs.promises.writeFile(res.filePath,content,'utf8')
  return res.filePath
 }
 if(action==='check'||action==='install')return changeVersion(action,p)
 if(working)throw Error('请等待前一笔操作完成')
 working=true
 try{
  let alerts=[],title=''
  if(['add','edit','remove','limits','undo'].includes(action)){
   if(L.guardRequired(book,action,p))await L.verify(accounts,book,p,action)
   const change=L.apply(book,action,p)
   commit(change.next);alerts=change.alerts;title=change.title
  }else if(action==='prefs')commit({...book,prefs:L.preferences(book.prefs,p)})
  else if(action==='inputCaps'){
   const caps=InputLimits.validate(p.caps)
   InputLimits.assertBatch(vault.read('draft',''),[],caps)
   commit({...book,prefs:{...book.prefs,inputCaps:caps}})
  }else if(action==='guard'){await L.verify(accounts,book,p,action);commit(L.setGuard(book,p))}
  else if(action==='ack')commit({...book,ack:B.stamp().slice(0,10)})
  else if(action==='client'){
   const dir=clients.configure(p.id,p.location,executable)
   vault.write('clients',{...vault.read('clients',{}),[p.id]:dir})
  }else if(action==='key'){
   const configs=vault.read('credentials',{})
   if(!api.ids.includes(p.id))throw Error('无效的模型接口')
   if(p.clear){delete configs[p.id];api.configure(p.id,null)}
   else{api.configure(p.id,p.key,p.model);configs[p.id]={key:p.key.trim(),model:p.model.trim()}}
   vault.write('credentials',configs)
  }else throw Error('不支持的操作')
  return {state:snapshot(),alerts,title}
 }finally{working=false}
}
ipcMain.handle('ledger',async(e,action,p,generation)=>{
 try{
  if(!trusted(e)||storageError)throw Error(storageError||'来源无效')
  if(!['session','register','login','useSaved','resetPassword','logout','recoveryCode','updateProfile','forgetPassword','setRemember','state','import','draft','add','edit','remove','undo','limits','prefs','inputCaps','guard','ack','key','client','report','export','check','install'].includes(action))throw Error('未知操作')
  if(leavingForUpdate||updateController&&action!=='state'&&action!=='draft')throw Error('更新正在进行，请稍候')
  if(p?.confirmed!==true){
   const sensitive=['logout','forgetPassword','updateProfile','resetPassword','remove','undo'].includes(action)
    ||action==='register'&&accounts.user
    ||action==='guard'&&book?.prefs.verify==='pin'
    ||action==='recoveryCode'&&accounts.user&&accounts.status().recovery
    ||action==='key'&&(p.clear||api.ids.includes(p.id)&&api.describe(p.id).temporary)
    ||action==='login'&&!p.remember&&accounts.status().remembered?.some(x=>x.name.toLowerCase()===String(p.name).normalize('NFKC').trim().toLowerCase())
   if(sensitive)throw Error('请先确认此操作')
   if(action==='client'){
    const old=clients.describe(p.id,executable).custom
    if(old&&old!==p.location)throw Error('请先确认更改已有路径')
   }
  }
  const value=await accounts.dispatch(action,p,generation,handle,closeVault)
  if(action==='state'&&!hidden)setTimeout(tick,200)
  return {value,generation:accounts.generation}
 }catch(e){log(e);return {error:e.code==='ENOSPC'?'F 盘空间不足，未迁移或更换账本':String(e.message).slice(0,300)}}
})
ipcMain.on('window',(e,action)=>{
 if(!trusted(e))return
 if(action==='close')win.close()
 if(hidden)return
 if(action==='min')win.minimize()
 if(action==='max')win.isMaximized()?win.unmaximize():win.maximize()
})
let ticking=false,checked=0,lastNotice=''
async function tick(){
 if(updateController||leavingForUpdate||ticking||!accounts||accounts.changing||!accounts.user)return
 ticking=true
 try{
  if(await accounts.expire(closeVault)){notify('lock');return}
  if(!book||accounts.expired())return
  const due=L.due(book)
  const today=due.reminder?B.stamp().slice(0,10):''
  if(today!==lastNotice){lastNotice=today;notify('reminder')}
  if(due.span&&book.rows.length){
   accounts.active++
   try{await runReport({span:due.span,mode:'out',ai:book.prefs.autoAI},true);notify('summary')}finally{accounts.active--}
  }
  if(!autoController&&!updateController&&book?.prefs.automatic&&Date.now()-checked>=21600000){
   checked=Date.now()
   const c=autoController=new AbortController()
   const user=accounts.user
   // Keep the reminder and account timers responsive during slow network requests.
   update.check(base,app.getVersion(),true,process.execPath,{fetch:fetchUpdate,signal:c.signal}).then(offer=>{
    if(c.signal.aborted||updateController||leavingForUpdate||user!==accounts.user||!book?.prefs.automatic)return
    latest=offer
    if(latest)notify('update')
   }).catch(e=>{
    if(!c.signal.aborted){
     checked=Date.now()-21600000+300000
     log(e)
    }
   }).finally(()=>{if(autoController===c)autoController=null})
  }
 }catch(e){log(e)}finally{ticking=false}
}
async function start(){
 Menu.setApplicationMenu(null)
 if(test)console.log('Starting isolated UI',root);if(!storageError)try{
  accounts=new Accounts(workspace,safeStorage)
  await accounts.restoreOnOpen()
 }catch(e){log(e);storageError='无法打开 F 盘账本。请检查权限和可用空间，原文件已保留。'}
 win=new BrowserWindow({width:1320,height:904,minWidth:920,minHeight:660,show:false,frame:false,backgroundColor:'#fafaf9',title:'拾账 Ledger',icon:path.join(__dirname,'ui/icon.png'),webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,preload:path.join(__dirname,'preload.cjs'),backgroundThrottling:false,devTools:!app.isPackaged}})
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
 win.webContents.on('will-navigate',e=>e.preventDefault())
 win.webContents.session.setPermissionRequestHandler((_,__,cb)=>cb(false))
 win.on('close',e=>{
  if(updateController&&!leavingForUpdate){e.preventDefault();if(!installingFiles)updateController.abort();return}
  if(!hidden&&!win.allowClose&&!storageError&&book&&!win.webContents.isCrashed()){
   e.preventDefault();notify('flush')
  }
 })
 ipcMain.on('flushed',e=>{if(trusted(e)){win.allowClose=true;win.close()}})
 let ready
 const page=new Promise(resolve=>{ready=resolve})
 ipcMain.on('page-ready',(e,info)=>{if(trusted(e))ready(info)})
 ipcMain.on('cancel-update',e=>{if(trusted(e)&&!leavingForUpdate&&!installingFiles)updateController?.abort()})
 await win.loadFile(ui)
 if(!hidden)win.showInactive()
 let timer
 const info=await Promise.race([page,new Promise(resolve=>{timer=setTimeout(()=>resolve({error:true}),15000)})])
 clearTimeout(timer)
 if(check){
  fs.writeFileSync(path.join(root,'boot-'+app.getVersion()+'.json'),JSON.stringify({...info,job:updateId,version:app.getVersion(),visible:win.isVisible(),exe:process.execPath,workspace,elapsedMs:Math.round(performance.now())}))
  app.quit()
 }else if(test)await require('./tests/desktop.cjs')({win,app,root,tick,progress})
 else{
  if(afterUpdate&&(info.login||info.ready)&&win.isVisible()){
   let confirmed=!updateId
   if(updateId)try{confirmed=restart.acknowledge(base,updateId,app.getVersion(),win)}catch(e){log(e)}
   if(confirmed){
    updateStatus={version:app.getVersion(),status:'ready',mode:'reopen'}
    win.webContents.send('update-progress',{percent:100,phase:'拾账已就绪',version:app.getVersion(),done:true})
   }
  }
  setInterval(tick,30000);setTimeout(tick,2500)
 }
}
if(app.requestSingleInstanceLock())app.whenReady().then(start).catch(e=>{log(e);if(test)console.error(e);app.exit(1)})
else app.quit()
app.on('window-all-closed',()=>app.quit())
app.on('will-quit',()=>{
 try{accounts?.saveForReopen();closeVault();accounts?.db.close()}catch(e){log(e)}
})
