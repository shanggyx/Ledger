'use strict'
const {check,prepare,sha}=require('../lib/update.cjs')
const transfer=require('./transfer.cjs')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const next=require('../package.json').version,previous=require('../ui/releases.js')[1].version
const root=fs.realpathSync.native('F:\\UserData\\Ledger'),qa=path.join(root,'QA','Check')
const exe=path.join(process.env.LOCALAPPDATA,'Programs','Ledger','Ledger.exe')
const installed=path.join(path.dirname(exe),'resources','app')
const version=()=>JSON.parse(fs.readFileSync(path.join(installed,'package.json'),'utf8')).version
module.exports=async function verify(fetch){
 assert.equal(typeof fetch,'function')
 assert.equal(version(),previous)
 const release=await check(root,version(),true,exe,{fetch})
 assert.ok(release.delta);assert.equal(release.version,next)
 const boot=path.join(qa,'boot-'+next+'.json')
 const before=await sha(exe)
 const host=path.join(root,'Builds',next,'Ledger-win-x64','resources','app','LedgerUpdate.exe')
 const when=Date.now(),events=[]
 const progress=(percent,phase,detail)=>events.push({percent,phase,detail,ms:Date.now()-when})
 // Bootstrap the first online release with its signed, headless update helper.
 const plan=await prepare(root,previous,release,{exe,mode:'apply-check',fetch,progress,host:{path:host,hash:release.host}})
 assert.equal(events.at(-1).percent,47)
 assert.ok(events.every((v,i)=>!i||v.percent>=events[i-1].percent))
 console.log('Package prepared from GitHub',plan.id,events.at(-1).ms+'ms')
 const reopen=await require('../lib/restart.cjs').applyInApp(plan,progress)
 assert.equal(events.at(-1).percent,92)
 assert.ok(events.some(v=>v.percent>=48&&v.percent<92))
 assert.ok(events.every((v,i)=>!i||v.percent>=events[i-1].percent))
 console.log('Incremental install verified, handing off to hidden relaunch',events.at(-1).ms+'ms')
 const result=await transfer(reopen)
 assert.equal(result.status,'ready',JSON.stringify(result))
 assert.equal(version(),next)
 assert.equal(await sha(exe),before)
 assert.ok(fs.statSync(boot).mtimeMs>=when)
 const data=JSON.parse(fs.readFileSync(boot,'utf8'))
 assert.equal(data.ready,true);assert.equal(data.visible,false)
 assert.equal(data.job,plan.id);assert.equal(data.version,next)
 assert.equal(await check(root,version(),true,exe,{fetch}),null)
 const timeline=fs.readFileSync(path.join(root,'QA','restart-'+next+'.log'),'utf8').split('\n').filter(s=>s.includes(plan.id.slice(0,8)))
 const audit={before,release,boot:data,result,timeline,events,at:new Date().toISOString()}
 fs.writeFileSync(path.join(qa,'incremental-'+next+'.json'),JSON.stringify(audit,null,2))
 console.log('Verified upgrade, isolated ready signal, unchanged runtime',data,result)
 console.log(timeline.join('\n'))
}
