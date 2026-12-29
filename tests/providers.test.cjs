'use strict'
const test=require('node:test'),a=require('node:assert/strict')
const clients=require('../lib/assist-clients.cjs'),api=require('../lib/assist-api-providers.cjs')
const {executable}=require('../lib/assist-runtime.cjs')
const {newer,check,compatible}=require('../lib/update.cjs')
const fs=require('node:fs'),path=require('node:path')
for(const id of ['codex','cursor','gemini','agy'])test('CLI '+id+' 隔离目录、输入与响应（离线替身）',async()=>{
 const cmd=clients.describe(id,executable)
 if(!cmd.ready)clients.configure(id,process.execPath,executable)
 const signal=AbortSignal.timeout(5000)
 const run=async(bin,args,{input,cwd,onLog})=>{
  a.ok(path.isAbsolute(bin));a.ok(input.includes('测试汇总'));a.equal(fs.readdirSync(cwd).length,0)
  a.ok(args.includes(({codex:'read-only',cursor:'ask',gemini:'plan',agy:'plan'})[id]))
  onLog(id==='agy'?JSON.stringify({event:'result',result:{status:'SUCCESS',response:'结果'}}):'结果','stdout')
  return {code:0}
 }
 const result=await clients.request(id,'测试汇总',signal,executable,run)
 a.equal(result.text,'结果')
})
for(const id of api.ids)test(id+' 模拟成功、拒绝与不泄露密钥',async()=>{
 const model=api.describe(id).model
 const secret='LOCAL_TEST_KEY_1928_not_a_real_token'
 api.configure(id,secret,model)
 const original=global.fetch
 try{
  let received
  global.fetch=async(url,options)=>{
   received={url,options}
   return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'{"summary":"测试完成"}'}}]}))
  }
  const result=await api.request(id,'测试摘要')
  a.equal(JSON.parse(result.text).summary,'测试完成')
  a.equal(received.options.redirect,'error')
  a.match(received.url,/^https:\/\//);a.equal(received.options.headers.Authorization,'Bearer '+secret)
  a.ok(!JSON.stringify(api.describe(id)).includes(secret))
  a.ok(!received.options.body.includes(secret))
  global.fetch=async()=>new Response(secret,{status:401})
  await a.rejects(api.request(id,'测试'),e=>e.message.includes('401')&&!e.message.includes(secret))
 }finally{global.fetch=original;api.configure(id,null)}
})
test('更新顺序、篡改清单拒绝、基座缺失回退',async()=>{
 const root=fs.mkdtempSync('F:/UserData/Ledger/QA/feed-')
 fs.mkdirSync(path.join(root,'Builds'))
 a.ok(newer('0.1.10','0.1.9'));a.ok(!newer('0.1.1','0.2.0'));a.ok(!newer('0.1.1','0.1.1'))
 const latest={data:{version:'0.1.5'},signature:'AA=='}
 latest.data.version='0.9.9'
 fs.writeFileSync(path.join(root,'Builds/latest.json'),JSON.stringify(latest))
 await a.rejects(check(root,'0.1.0',true),/签名无效/)
 a.equal(await compatible(root,latest.data,process.execPath),false)
})
