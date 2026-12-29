'use strict'
// No renderer or BrowserWindow. Network checks use the production Electron session.
const fs=require('node:fs'),path=require('node:path')
const assert=require('node:assert/strict')
const root=fs.realpathSync.native('F:\\UserData\\Ledger')
const arg=process.argv[2]||'check'
assert.ok(['probe','check','verify','--install-release'].includes(arg))
if(!process.versions.electron){
 const qa=path.join(root,'QA')
 fs.mkdirSync(qa,{recursive:true})
 const dir=fs.mkdtempSync(path.join(qa,'github-'))
 const env={...process.env,TEMP:dir,TMP:dir,ELECTRON_NO_ATTACH_CONSOLE:'1',LEDGER_GITHUB_QA:dir}
 delete env.ELECTRON_RUN_AS_NODE
 const {spawnSync}=require('node:child_process')
 const child=spawnSync(require('electron'),[__filename,arg,'--noerrdialogs','--disable-crash-reporter','--user-data-dir='+dir],{env,stdio:'inherit',windowsHide:true,timeout:300000})
 if(child.error)console.error(child.error)
 process.exitCode=child.status??1
}else{
 const {app,Menu}=require('electron')
 const dir=process.env.LEDGER_GITHUB_QA
 assert.ok(dir&&dir.startsWith(path.join(root,'QA','github-')))
 app.disableHardwareAcceleration()
 for(const name of ['userData','sessionData','temp','logs','crashDumps'])app.setPath(name,dir)
 async function run(){
  Menu.setApplicationMenu(null)
  const {fetchUpdate}=require('../lib/github.cjs')
  const fetch=async (url,opts)=>{
   const start=Date.now()
   const response=await fetchUpdate(url,opts)
   console.log(response.status,Date.now()-start+'ms',new URL(url).pathname)
   return response
  }
  if(arg==='probe'){
   const res=await fetch('https://github.com/shanggyx/Ledger/releases',{signal:AbortSignal.timeout(20000)})
   assert.equal(res.status,200)
   await res.body.cancel()
  }else if(arg==='--install-release'){
   await require('./verify-upgrade.cjs')(fetch)
  }else{
   const update=require('../lib/update.cjs')
   const next=require('../package.json').version
   const exe=path.join(process.env.LOCALAPPDATA,'Programs','Ledger','Ledger.exe')
   const prev=require('../ui/releases.js').slice(1).find(r=>!r.internal).version
   const current=await update.check(root,next,true,exe,{fetch})
   assert.equal(current,null)
   const online=require('../lib/online.cjs')
   const manifest=update.verify(await online.manifest(fetch))
   assert.equal(manifest.version,next)
   if(arg==='verify'){
    const release=await update.check(root,prev,true,exe,{fetch})
    assert.equal(release.version,next);assert.equal(release.online,true);assert.ok(release.delta)
    const part=await online.download(fetch,root,release)
    try{assert.equal(await update.sha(part),manifest.delta)}finally{fs.unlinkSync(part)}
   }
   console.log('Verified GitHub',next,'latest, signature and release metadata')
  }
 }
 app.whenReady().then(run).then(()=>app.exit(0),e=>{console.error(e);app.exit(1)})
}
