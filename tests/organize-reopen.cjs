'use strict'
// Reopen a synthetic test-only vault in a separate process without the Word file.
const a=require('node:assert/strict'),fs=require('node:fs')
const {Vault}=require('../lib/vault.cjs'),Store=require('../lib/organize-store.cjs')
async function execute(){
 const {file,loc,master,id}=JSON.parse(fs.readFileSync(0,'utf8'))
 a.equal(fs.existsSync(file),false)
 const v=new Vault({master:Buffer.from(master,'base64'),file:()=>loc})
 const svc={id:'gpt-api',ready:true,label:'GPT API',model:'gpt-test'}
 const {job,result}=Store.resume(v,id,svc,[],'')
 a.equal(result.index,13)
 const calls=[]
 async function run(provider,prompt){
  const {lines}=JSON.parse(prompt.split('\n').at(-1))
  calls.push([provider,+lines[0][1].split('=')[1]])
  return {text:JSON.stringify({items:lines.map(([line,s])=>({line,amount:s.split('=')[1],note:'餐厅',date:'昨天',kind:'out',label:'正餐'}))})}
 }
 let out
 do{out=await Store.step(v,job,svc,run)}while(!out.finished)
 a.equal(out.rows.length,4848)
 a.ok(out.rows.every((r,i)=>Number(r.amount)===i+1))
 v.close()
 console.log(JSON.stringify(calls))
}
execute().catch(e=>{console.error(e);process.exitCode=1})
