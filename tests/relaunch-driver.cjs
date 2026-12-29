'use strict'
// Launch via Electron's real Windows relauncher with an isolated userData directory.
// The only action permitted by this driver is a hidden verification run.
const {app,Menu}=require('electron')
const restart=require('../lib/restart.cjs'),path=require('node:path'),fs=require('node:fs')
const plan=JSON.parse(process.env.LEDGER_HIDDEN_PLAN)
delete process.env.LEDGER_HIDDEN_PLAN
const root=fs.realpathSync.native('F:\\UserData\\Ledger')
if(!['verify','verify-reopen'].includes(plan.mode)||plan.args[3]!==plan.mode||plan.execPath!==path.join(restart.folder(root,plan.id),'LedgerUpdate.exe'))app.exit(2)
else{
 const profile=path.join(plan.dir,'Profile')
 fs.mkdirSync(profile,{recursive:true})
 app.setPath('userData',profile)
 app.setPath('sessionData',profile)
 app.setPath('temp',plan.dir)
 app.disableHardwareAcceleration()
 app.whenReady().then(()=>{
  Menu.setApplicationMenu(null)
  restart.handoff(app,plan)
  app.quit()
 }).catch(()=>app.exit(3))
}
