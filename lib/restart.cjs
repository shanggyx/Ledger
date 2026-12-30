'use strict'
const {spawn}=require('node:child_process')
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto')
const {promises:disk}=fs
const digest=async file=>crypto.createHash('sha256').update(await disk.readFile(file)).digest('hex')
const idPattern=/^[0-9a-f]{32}$/
const folder=(base,id)=>{
 if(!idPattern.test(id))throw Error('更新任务编号无效')
 return path.join(base,'Temp','Updates',id)
}
async function stage({root,version,delta,hash,host,mode='apply',started=Date.now()}){
 if(!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version)||!/^[0-9a-f]{64}$/.test(hash)||!['verify','apply','apply-check','reopen','verify-reopen','finish'].includes(mode))throw Error('无效的安装参数')
 if(!Number.isSafeInteger(started))throw Error('更新开始时间无效')
 root=fs.realpathSync.native(root)
 const saved=require('./user-paths.cjs').location('Ledger')||path.join(process.env.LOCALAPPDATA,'Ledger')
 if(fs.realpathSync.native(saved).toLowerCase()!==root.toLowerCase())throw Error('更新工作区已改变')
 const id=crypto.randomUUID().replaceAll('-','')
 const dir=folder(root,id)
 const original=host?.path||path.join(__dirname,'..','LedgerUpdate.exe')
 const expected=host?.hash||require('../package.json').updateHost
 if(!expected||await digest(original)!==expected)throw Error('更新辅助程序校验失败，请使用完整安装包')
 await disk.mkdir(path.dirname(dir),{recursive:true})
 await disk.mkdir(dir)
 if(fs.realpathSync.native(dir).toLowerCase()!==dir.toLowerCase())throw Error('更新临时目录不在预期位置')
 const execPath=path.join(dir,'LedgerUpdate.exe')
 await disk.copyFile(original,execPath,fs.constants.COPYFILE_EXCL)
 if(await digest(execPath)!==expected)throw Error('更新辅助程序复制校验失败')
 const args=[version,delta?'Update':'Setup',hash,mode,started].map(String)
 return {execPath,args,dir,id,mode,version,root}
}
// Only the relaunch (or a full runtime replacement) needs to wait for app exit.
function handoff(app,plan){
 if(!['reopen','finish','verify','verify-reopen'].includes(plan.mode))throw Error('无效的重启类型')
 app.relaunch({execPath:plan.execPath,args:plan.args})
}
async function runHidden(plan){
 if(!(plan.mode==='reopen'&&process.argv[2]==='--open-once')&&!['verify','apply','apply-check','verify-reopen'].includes(plan.mode)||plan.mode!==plan.args[3])throw Error('未授权的后台更新任务')
 const {execPath,args,dir,root}=plan
 const temp=path.join(root,'Temp')
 const env={...process.env,TEMP:temp,TMP:temp}
 delete env.ELECTRON_RUN_AS_NODE
 const code=await new Promise((resolve,reject)=>{
  const child=spawn(execPath,args,{windowsHide:true,stdio:'ignore',cwd:dir,env})
  child.once('error',reject)
  child.once('exit',resolve)
 })
 const expected=['apply','apply-check'].includes(plan.mode)?'installed':'ready'
 let result
 try{result=JSON.parse(await disk.readFile(path.join(dir,'result.json'),'utf8'))}catch{}
 if(code!==0||result?.status!==expected||result.mode!==plan.mode||result.version!==plan.version||result.id!==plan.id)
  throw Error(result?.message||'未确认拾账已就绪，请检查更新日志')
 return result
}
async function applyInApp(plan,progress){
 if(!['apply','apply-check'].includes(plan.mode)||plan.args[1]!=='Update')throw Error('仅增量更新支持在应用内安装')
 let last=47
 const poll=()=>{
  let n
  try{n=Number(fs.readFileSync(path.join(plan.dir,'setup-progress.txt'),'ascii').trim())}catch{return}
  if(!Number.isSafeInteger(n)||n<35||n>90)return
  const percent=48+Math.floor((n-35)*42/55)
  if(percent<=last)return
  last=percent
  if(n<59)progress(percent,'正在检查安装环境','正在核对运行时和共享依赖',false)
  else if(n<87)progress(percent,'正在安装增量更新','正在写入程序文件，完成后将自动重启',false)
  else progress(percent,'正在完成安装','正在核对程序文件和系统入口',false)
 }
 progress(48,'正在启动安装程序','安装期间请勿关闭拾账',false)
 const timer=setInterval(poll,80)
 try{await runHidden(plan);poll()}finally{clearInterval(timer)}
 const mode=plan.mode==='apply'?'reopen':'verify-reopen'
 progress(92,'安装已完成','正在准备打开 v'+plan.version,false)
 return {...plan,mode,args:plan.args.map((v,i)=>i===3?mode:v)}
}
function acknowledge(root,id,version,win){
 if(!idPattern.test(id)||win.isDestroyed?.()||!win.isVisible()||win.webContents.isCrashed())return false
 const dir=folder(root,id)
 const h=win.getNativeWindowHandle()
 const handle=h.length===8?h.readBigUInt64LE().toString():String(h.readUInt32LE())
 const file=path.join(dir,'window-ready.txt')
 fs.writeFileSync(file+'.tmp',[version,id,process.pid,handle].join('\r\n'),'utf8')
 fs.renameSync(file+'.tmp',file)
 return true
}
function previous(root,version){
 try{
  const data=JSON.parse(fs.readFileSync(path.join(root,'Logs','last-update.json'),'utf8'))
  if(!/^\d+\.\d+\.\d+$/.test(data.version)||!Number.isFinite(data.seconds))return
  if(data.status==='ready'&&version===data.version)return {version,status:'ready',seconds:data.seconds,mode:data.mode}
  if(['failed','reopen-failed'].includes(data.status))return {version:data.version,status:data.status}
 }catch{}
}
module.exports={stage,handoff,runHidden,applyInApp,acknowledge,previous,folder,digest}
