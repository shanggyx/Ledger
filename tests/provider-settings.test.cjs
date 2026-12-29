'use strict'
const {test}=require('node:test'),a=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {randomBytes}=require('node:crypto')
const api=require('../lib/assist-api-providers.cjs'),clients=require('../lib/assist-clients.cjs')
const Address=require('../ui/api-address.js'),{Vault,migrate}=require('../lib/vault.cjs')
const Reports=require('../lib/ledger.cjs'),Intake=require('../lib/intake-ai.cjs')
const Organize=require('../lib/organize.cjs'),Store=require('../lib/organize-store.cjs')
const official={
 'gpt-api':'https://api.openai.com/v1/chat/completions',
 'gemini-api':'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
 'deepseek-api':'https://api.deepseek.com/chat/completions'
}
const first='gpt-api',token='fixture-credential',url='https://relay.example/a/v1'
const endpoint=url+'/chat/completions'
function clear(){for(const id of api.ids)api.configure(id,null)}
function isolated(t){
 clear()
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ledger-provider-'))
 const keys=['OPENAI_API_KEY','DEEPSEEK_API_KEY','GEMINI_API_KEY','LEDGER_GPT_MODEL','LEDGER_GEMINI_MODEL','LEDGER_DEEPSEEK_MODEL']
 const env=new Map(keys.map(k=>[k,process.env[k]]))
 for(const k of keys)delete process.env[k]
 const all=[]
 t.after(()=>{
  clear();clients.reset()
  for(const v of all)if(v.db.isOpen)v.close()
  for(const [k,value] of env)if(value===undefined)delete process.env[k];else process.env[k]=value
  a.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()))
  a.match(path.basename(dir),/^ledger-provider-[a-zA-Z0-9]+$/)
  fs.rmSync(dir,{recursive:true,force:true})
 })
 function account(){
  const master=randomBytes(32),file=path.join(dir,migrate(dir,'demo',master))
  return ()=>{
   clear()
   const v=new Vault({master,file:()=>file})
   all.push(v)
   for(const [id,config] of Object.entries(v.read('credentials',{})))api.configure(id,config.key,config.model,config)
   return v
  }
 }
 return {dir,account}
}
function data(id,p={}){
 const original=api.describe(id)
 return {id,url:original.url,model:original.model,locked:original.locked,exact:original.exact,key:'',
  originalUrl:original.url,originalLocked:original.locked,originalExact:original.exact,...p}
}
test('三种默认地址和自定义前缀、完整地址均有唯一请求去向',()=>{
 for(const id of api.ids){
  const go=(url,exact=false)=>Address.resolve(id,url,exact).endpoint
  a.equal(go(),official[id]);a.equal(go(new URL(official[id]).origin),official[id])
  a.equal(go(official[id]+'/'),official[id])
  a.equal(go(url),endpoint);a.equal(go(' '+url+'/ '),endpoint)
  a.equal(go('https://Relay.Example:6443/'),'https://relay.example:6443/v1/chat/completions')
  a.equal(go('https://relay.example/team/v1beta/openai/'),'https://relay.example/team/v1beta/openai/chat/completions')
  a.equal(go(endpoint),endpoint)
  a.equal(go(url+'/invoke/',true),url+'/invoke/')
  a.equal(go('http://127.0.0.1:18781/v1'),'http://127.0.0.1:18781/v1/chat/completions')
  a.equal(go('http://[::1]:18781/entry',true),'http://[::1]:18781/entry')
 }
 for(const bad of ['',null,{},'http://relay.example','http://localhost.example','//relay.example','ftp://site','file:///temp',
  'https://user:p@site','https://k@site','https://site/api?key=test','https://site/#token','https://relay.example:0',
  'https://relay.example/bad path','https://relay.example/\nextra','https://relay.example/sk-0123456789abcdef','https://relay.example\\wrong',
  'https://site/'+'a'.repeat(2048)])a.throws(()=>Address.resolve(first,bad))
 a.throws(()=>Address.resolve('__proto__',url))
})
test('升级兼容老密钥，固定状态跨会话保持、只在保存时改变，锁定不影响换模型与单独清除密钥',t=>{
 const {account}=isolated(t),open=account(),other=account()
 const v=open()
 v.write('credentials',{[first]:{model:'gpt-demo',key:token}})
 v.close()
 const v1=open()
 a.equal(api.describe(first).ready,true)
 a.equal(api.describe(first).destination,'')
 const draft=data(first,{url,model:'vendor/alias',locked:true})
 a.throws(()=>api.save(v1,{...draft,confirmed:true}),/重新输入/)
 a.throws(()=>api.save(v1,{...draft,key:'relay-only'}),/确认/)
 api.save(v1,{...draft,confirmed:true,key:'relay-only'})
 a.equal(api.describe(first).destination,endpoint)
 a.ok(!JSON.stringify(api.describe(first)).includes('relay-only'))
 a.throws(()=>api.save(v1,{...draft,confirmed:true,key:'relay-new'}),/配置已变化/)
 for(const attack of [{url:url+'/other'},{exact:true},{locked:false}])a.throws(()=>api.save(v1,data(first,{...attack,key:'relay-new',confirmed:true})),/解锁/)
 api.save(v1,data(first,{model:'alias-v2:72b'}))
 a.equal(v1.read('credentials')[first].key,'relay-only')
 for(const {value} of v1.db.prepare("SELECT value FROM data WHERE name='credentials'").all()){
  for(const term of ['relay-only','alias-v2','relay.example'])a.ok(!Buffer.from(value).includes(Buffer.from(term)))
 }
 v1.close()
 other().close()
 a.equal(api.describe(first).locked,false);a.equal(api.describe(first).ready,false)
 const v2=open()
 a.equal(api.describe(first).model,'alias-v2:72b');a.equal(api.describe(first).locked,true)
 a.throws(()=>api.save(v2,{id:first,clear:true}),/确认/)
 api.save(v2,{id:first,clear:true,confirmed:true})
 a.equal(api.describe(first).locked,true);a.equal(api.describe(first).ready,false)
 a.equal(api.describe(first).url,url);a.equal(api.describe(first).temporary,false)
 api.save(v2,data(first,{url:url+'/custom',exact:true,locked:false,unlocked:true,confirmed:true}))
 v2.close();open()
 a.equal(api.describe(first).locked,false)
 a.equal(api.describe(first).destination,url+'/custom')
})
test('系统密钥不转发到自定义地址，未配置不发请求，写盘失败不改变生效配置',async t=>{
 const v=isolated(t).account()()
 process.env.OPENAI_API_KEY='fixture-env-credential'
 a.equal(api.describe(first).ready,true)
 api.save(v,data(first,{url,confirmed:true}))
 a.equal(api.describe(first).ready,false)
 const original=global.fetch
 t.after(()=>{global.fetch=original})
 let used=0
 global.fetch=async()=>{used++;throw Error('unexpected fetch')}
 await a.rejects(api.request(first,'演示'),/密钥/)
 a.equal(used,0)
 for(const p of [{url:url+'/'+token,key:token},{model:token,key:token},{key:'bad'},{model:'sk-key-key-key'},{model:'http://model'}]){
  a.throws(()=>api.save(v,data(first,{...p,confirmed:true})))
 }
 const before=api.describe(first)
 a.throws(()=>api.save({read:()=>({}),write(){throw Error('模拟磁盘错误')}},data(first,{locked:true,key:token})),/磁盘错误/)
 a.deepEqual(api.describe(first),before)
 api.save(v,data(first,{url:Address.defaults[first],confirmed:true}))
 a.equal(api.describe(first).ready,true)
})
test('四个本机文件选择器只返回路径，不执行、不保存，取消及无效文件不改原路径',async t=>{
 const {dir}=isolated(t),exe=path.join(dir,'中文 路径.exe'),script=path.join(dir,'运行 入口.mjs')
 fs.writeFileSync(exe,'test only');fs.writeFileSync(script,'throw Error("must not run")')
 const bin=()=>process.execPath
 for(const id of ['codex','gemini','agy','cursor']){
  const expected=id==='codex'?exe:script
  clients.configure(id,process.execPath,bin)
  const result=await clients.choose(id,expected,bin,async options=>{
   a.equal(options.defaultPath,expected)
   a.deepEqual(options.properties,['openFile','dontAddToRecent'])
   a.deepEqual(options.filters[0].extensions,id==='codex'?['exe']:['exe','js','mjs','cjs'])
   return {filePaths:[expected],canceled:false}
  })
  a.equal(result,expected)
  a.equal(await clients.choose(id,'',bin,async()=>({canceled:true,filePaths:[expected]})),'')
  a.equal(clients.describe(id,bin).custom,process.execPath)
  a.throws(()=>clients.configure(id,result,bin,()=>{throw Error('模拟磁盘错误')}),/磁盘错误/)
  a.equal(clients.describe(id,bin).custom,process.execPath)
  clients.configure(id,result,bin)
  a.equal(clients.describe(id,bin).location,expected)
  await a.rejects(clients.choose(id,expected,bin,async()=>({filePaths:[exe+' --extra']})))
  if(id==='codex')await a.rejects(clients.choose(id,exe,bin,async()=>({filePaths:[script]})))
  clients.configure(id,'',bin)
  a.equal(clients.describe(id,bin).custom,'')
 }
 await a.rejects(clients.choose(first,exe,bin,async()=>a.fail('unexpected dialog')),/CLI/)
})
test('真实本机中转站同时收到三种 API 的分类、整理、手动及定期报告，重定向拒绝转发',async t=>{
 const v=isolated(t).account()(),seen=[]
 const server=require('node:http').createServer(async(req,res)=>{
  let data=''
  for await(const chunk of req)data+=chunk
  const body=JSON.parse(data),prompt=body.messages[1].content
  seen.push({path:req.url,key:req.headers.authorization,model:body.model,prompt})
  if(req.url==='/redirect'){
   res.writeHead(307,{Location:'/should-not-receive'});res.end();return
  }
  const out=prompt.includes('说明] ')?{items:[{id:0,category:1}]}:
   prompt.includes('"lines":')?{items:[{line:1,note:'午餐',amount:'12.5',date:'2026-06-01',kind:'out',label:'正餐'}]}:
   {summary:'演示汇总'}
  res.setHeader('Content-Type','application/json')
  res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(out)}}]}))
 })
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
 t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}))
 const base='http://127.0.0.1:'+server.address().port
 for(const id of api.ids){
  const path='/'+id+'/v1',key='fixture-'+id,model='example/'+id
  api.save(v,data(id,{url:base+path,key,model,confirmed:true}))
  const index=seen.length
  const classification=await Intake.create([{kind:'out',note:'午餐',why:[],amount:'12.50'}],id).next()
  a.equal(classification.finished,true);a.equal(classification.updates[0].label,'正餐')
  const organize=Organize.create({documents:[{source:'示例.txt',text:'2026-06-01 午餐 12.5'}]},id)
  const organized=await organize.next()
  a.equal(organized.rows[0].note,'午餐');a.equal(+organized.rows[0].amount,12.5)
  for(const auto of [true,false]){
   const report=await Reports.analyze({auto,span:['2026-06-01T00:00','2026-06-01T23:59'],mode:'out',missing:[],
    sections:[{kind:'out',total:1250,detail:[],trend:[],count:1}]},id,AbortSignal.timeout(5000))
   a.equal(report.ai,'演示汇总')
  }
  a.equal(seen.length-index,4)
  for(const request of seen.slice(index)){
   a.equal(request.path,path+'/chat/completions');a.equal(request.model,model)
   a.equal(request.key,'Bearer '+key);a.ok(!request.prompt.includes(key))
  }
 }
 api.save(v,data(first,{url:base+'/redirect',exact:true,confirmed:true,key:token}))
 await a.rejects(api.request(first,'模拟请求'),/重定向/)
 a.equal(seen.length,13);a.equal(seen.at(-1).path,'/redirect')
})
test('整理暂停后更换同一模型的地址，不能静默复用旧预览，继续时不重发已完成批次',async t=>{
 const v=isolated(t).account()()
 api.save(v,data(first,{url,model:'gpt-demo',key:token,confirmed:true}))
 const svc=api.describe(first)
 const job=Store.prepare({documents:[{source:'示例.txt',text:Array.from({length:26},(_,i)=>'午餐 '+(i+1)).join('\n')}]},svc,'',[],'demo')
 const seen=[]
 const respond=async(id,prompt)=>{
  const {lines}=JSON.parse(prompt.split('\n').at(-1));seen.push(...lines.map(([,text])=>Number(text.slice(3))))
  return {text:JSON.stringify({items:lines.map(([line,text])=>({line,note:'午餐',amount:text.slice(3),date:'2026-01-01',kind:'out',label:'正餐'}))})}
 }
 const result=await Store.step(v,job,svc,respond)
 a.equal(result.done,1)
 api.save(v,data(first,{url:url+'/new',key:token,confirmed:true}))
 const next=api.describe(first)
 await a.rejects(Store.step(v,job,next,respond),/重新预览/)
 const resumed=Store.resume(v,result.saved.id,next,[],'demo')
 a.equal(resumed.result.saved.destination,endpoint)
 a.notEqual(next.destination,resumed.result.saved.destination)
 const end=await Store.step(v,resumed.job,next,respond)
 a.equal(end.saved.destination,next.destination)
 a.deepEqual(seen,Array.from({length:26},(_,i)=>i+1))
})
test('中转站响应正文回显密钥时，不进入报告或核对页面',async t=>{
 const v=isolated(t).account()()
 api.save(v,data(first,{url,model:'vendor/model',key:token,confirmed:true}))
 const original=global.fetch
 t.after(()=>{global.fetch=original})
 global.fetch=async()=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify({summary:token})}}]}))
 await a.rejects(api.request(first,'输入'),e=>e.message.includes('密钥')&&!e.message.includes(token))
})
