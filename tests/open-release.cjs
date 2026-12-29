'use strict'
// Only run after the user has requested one visible window. No installation is performed here.
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict')
const {stage,runHidden}=require('../lib/restart.cjs')
const {check,sha}=require('../lib/update.cjs')
const root=fs.realpathSync.native('F:\\UserData\\Ledger'),qa=path.join(root,'QA','Check')
const dir=path.join(process.env.LOCALAPPDATA,'Programs','Ledger','resources','app')
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'))
async function show(){
 assert.equal(process.argv[2],'--open-once')
 const installed=read(path.join(dir,'package.json'))
 const {version,updateHost}=installed
 const release=read(path.join(root,'Builds','latest.json')).data
 assert.equal(version,release.version);assert.equal(version,require('../package.json').version)
 assert.equal(updateHost,release.host)
 await check(root,version,true)
 const proof=read(path.join(qa,'incremental-'+version+'.json'))
 assert.equal(proof.result.status,'ready')
 const file=path.join(qa,'opened-'+version+'.json')
 assert.ok(!fs.existsSync(file),'The one-time visible window has already been requested')
 const binary=path.join(dir,'LedgerUpdate.exe')
 assert.equal(await sha(binary),updateHost)
 const plan=await stage({root,version,delta:true,hash:release.delta,mode:'reopen',host:{path:binary,hash:updateHost}})
 fs.writeFileSync(file,JSON.stringify({id:plan.id,status:'opening'}),{flag:'wx'})
 const result=await runHidden(plan)
 const receipt=fs.readFileSync(path.join(plan.dir,'window-ready.txt'),'utf8').split(/\r?\n/)
 assert.equal(receipt[0],version);assert.equal(receipt[1],plan.id)
 const pid=Number(receipt[2])
 assert.ok(pid>0);assert.ok(Number(receipt[3])>0)
 const record={...result,pid,visible:true}
 fs.writeFileSync(file,JSON.stringify(record,null,2))
 console.log('Confirmed a visible, ready Ledger window',record)
}
show().catch(e=>{console.error(e);process.exitCode=1})
