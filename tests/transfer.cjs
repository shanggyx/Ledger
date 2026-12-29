'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {spawn}=require('node:child_process')
const {setTimeout:pause}=require('node:timers/promises')
async function transfer(plan,timeout=130000){
 assert.ok(['verify','verify-reopen'].includes(plan.mode)&&plan.args[3]===plan.mode)
 const env={...process.env,ELECTRON_NO_ATTACH_CONSOLE:'1',TEMP:plan.dir,TMP:plan.dir,LEDGER_HIDDEN_PLAN:JSON.stringify(plan)}
 delete env.ELECTRON_RUN_AS_NODE
 let state
 const child=spawn(process.versions.electron?process.execPath:require('electron'),['tests/relaunch-driver.cjs','--noerrdialogs','--disable-crash-reporter','--user-data-dir='+path.join(plan.dir,'Profile')],{windowsHide:true,env,stdio:'ignore'})
 child.on('error',e=>{state=e});child.on('exit',code=>{state=code})
 const start=Date.now()
 const file=path.join(plan.dir,'result.json')
 while(Date.now()-start<timeout){
  if(state!=null&&state!==0)throw Error('Driver failed: '+state)
  if(fs.existsSync(file)){
   let result
   try{result=JSON.parse(fs.readFileSync(file,'utf8'))}catch{}
   if(result?.id===plan.id&&result.mode===plan.mode)return result
  }
  await pause(100)
 }
 throw Error('No installation receipt for '+plan.id)
}
module.exports=transfer
