'use strict'
const assert=require('node:assert/strict'),{test}=require('node:test')
const B=require('../ui/core.js'),L=require('../lib/ledger.cjs')
const api=require('../lib/intake-ai.cjs')
const {parse}=require('../lib/parse.cjs')
const labels=B.categories.filter(x=>x.label!=='待分类')
const code=name=>labels.findIndex(c=>c.label===name)+1
const row=(note,other={})=>({note,kind:'out',source:'do-not-share.docx',at:'2022-01-02T12:00',amount:'651.75',why:[],...other})
const reply=items=>({text:JSON.stringify({items})})
const rowsFrom=prompt=>JSON.parse(prompt.slice(prompt.lastIndexOf('说明] ')+4))
test('GPT 只收到去重的项目说明和方向，跳过手改和已有分类',async()=>{
 const list=[row('公交 651.75'),row('公交'),row('商户 https://example.invalid/receipt a@example.invalid 账号 ABCD'),row('公交',{kind:'in'}),
  row('已有修正',{why:['沿用你的修正']}),row('导入分类',{why:['使用原始分类']}),row('手工',{learn:true}),row('991')]
 const job=api.create(list)
 assert.equal(job.info().count,3)
 const res=await job.next(async (id,prompt,options)=>{
  assert.equal(id,'gpt-api');assert.equal(options.schema.json_schema.strict,true)
  assert.doesNotMatch(prompt,/651\.75|2022-01|do-not-share|example\.invalid|ABCD|已有修正|导入分类|手工/)
  assert.deepEqual(rowsFrom(prompt),[[0,'out','公交'],[1,'out','商户'],[2,'in','公交']])
  return reply([{id:2,category:code('公共交通')},{id:1,category:0},{id:0,category:code('公共交通')}])
 })
 assert.equal(res.finished,true)
 assert.deepEqual(res.updates[2],{indices:[0,1],kind:'out',label:'公共交通'})
 assert.equal(res.updates[0].label,null)
 assert.equal(res.updates[1].label,null)
 assert.equal(list[0].amount,'651.75');assert.ok(!list[0].label)
 assert.equal(api.clean('服务 电话 13300001111 Bearer examplevalue C:\\Temp\\bill.txt'),'服务')
})
test('结构不符、重复 ID、越界和缺失时保持可重试，不推进游标',async()=>{
 const job=api.create([row('诊所'),row('便利店')])
 for(const items of [[],[{id:0,category:1},{id:0,category:1}],[{id:1,category:-1},{id:0,category:1}],[{id:2,category:0},{id:0,category:1}],[{id:0,category:999},{id:1,category:0}]]){
  await assert.rejects(job.next(async()=>reply(items)),/GPT API/)
  assert.equal(job.info().done,0)
 }
 await assert.rejects(job.next(async()=>({text:'not JSON'})),/条数/)
 assert.ok((await job.next(async()=>reply([{id:1,category:0},{id:0,category:0}]))).finished)
})
test('实时分批拒绝并发、第二批可重试、停止后迟到结果无效',async()=>{
 const job=api.create(Array.from({length:167},(_,i)=>row('项目'+String.fromCharCode(0x4e00+i))))
 assert.deepEqual([job.info().count,job.info().batches],[167,3])
 const request=async(id,prompt)=>reply(rowsFrom(prompt).map(([id])=>({id,category:0})))
 assert.equal((await job.next(request)).done,16)
 await assert.rejects(job.next(async()=>{throw Error('connection failure')}))
 assert.equal(job.info().done,16)
 const second=await job.next(request)
 assert.equal(second.done,96);assert.equal(second.updates[0].indices[0],16)
 let release,active
 const late=job.next((id,prompt,{signal})=>new Promise(resolve=>{active=signal;release=()=>resolve(request(id,prompt))}))
 await assert.rejects(job.next(request),/等待/)
 job.stop();assert.ok(active.aborted);release()
 await assert.rejects(late,/停止/)
 await assert.rejects(job.next(request),/结束/)
})
test('收支总结是唯一选择，本机模式不会发送项目，切换服务关闭原定期授权',()=>{
 const known=[{kind:'out',note:'小吃',learn:true,label:'外卖'}]
 const rows=parse('小吃 5\n收入 小吃 4','手动输入',undefined,'',known)
 assert.equal(rows[0].label,'外卖');assert.equal(api.collect(rows).length,1)
 const defaults=L.blank().prefs
 assert.equal(L.activePreferences(defaults,false).provider,'local')
 assert.equal(L.activePreferences(defaults,true).provider,'gpt-api')
 const active=L.selectModel(defaults,'gpt-api')
 const auto=L.preferences(active,{...active,autoAI:true},true)
 assert.equal(auto.autoAI,true)
 assert.equal(L.selectModel(auto,'gpt-api').autoAI,true)
 assert.equal(L.selectModel(auto,'deepseek-api').autoAI,false)
 const local=L.selectModel(auto,'local')
 assert.equal(L.activePreferences(local,true).provider,'local')
 assert.equal(local.autoAI,false)
 assert.ok(!('intake' in local))
 assert.throws(()=>L.selectModel(local,'invalid'),/未知模型/)
 assert.throws(()=>L.classificationService(local,'gpt-api'),/选择已改变/)
 assert.equal(L.classificationService(active,'local'),'local')
 assert.equal(L.classificationService(active,'gpt-api'),'gpt-api')
 assert.equal(L.classificationService(active,undefined),'local')
 assert.equal(L.preferences(local,{...local,provider:'gpt-api',autoAI:true},true).provider,'local')
})
test('升级兼容旧设置，保留明确的本机选择，未确认时不扩大外发范围',()=>{
 for(const provider of ['local','gpt-api','codex','gemini-api']){
  for(const intake of ['gpt-api','local',undefined]){
   const legacy={...L.blank().prefs,provider,intake,choseReportModel:true}
   const current=L.activePreferences(legacy,true)
   assert.equal(current.provider,provider)
   assert.ok(!('intake' in current))
   if(provider!=='local'&&(provider!=='gpt-api'||intake==='local')){
    assert.equal(current.needsModelSave,true)
    assert.throws(()=>L.classificationService(current,provider),/选择已改变/)
    assert.equal(L.classificationService(current,'local'),'local')
    const general=L.preferences(legacy,{...legacy,remind:false},true)
    assert.equal(L.activePreferences(general,true).needsModelSave,true)
   }else assert.equal(current.needsModelSave,false)
   const saved=L.selectModel(legacy,provider)
   assert.ok(!('intake' in saved)&&!('choseReportModel' in saved))
   assert.equal(L.activePreferences(saved,true).needsModelSave,false)
   assert.equal(L.classificationService(saved,provider),provider)
  }
 }
})
test('所有已选服务均用于分类及总结，报告不含逐笔说明，分类不含金额和附件',async t=>{
 const providers=require('../lib/assist-clients.cjs'),requests=require('../lib/assist-api-providers.cjs')
 const book=L.apply(L.blank(),'add',{revision:0,items:[{...row('虚构小店'),label:'正餐'}]}).next
 const rep=L.prepareReport(book,B.period('month','2022-01-02T12:00'),'out')
 const originalClient=providers.request,originalApi=requests.request
 t.after(()=>{providers.request=originalClient;requests.request=originalApi})
 const calls=[]
 function fake(id,text,opts){
  const summary=text.includes('"summary":')
  calls.push([id,summary?'report':'classify'])
  if(summary){assert.doesNotMatch(text,/虚构小店/);return {text:'{"summary":"本月仅一笔"}'}}
  assert.match(text,/虚构小店/);assert.doesNotMatch(text,/651\.75|2022-01|do-not-share/)
  if(id==='gpt-api')assert.equal(opts.schema.json_schema.strict,true)
  const answer=reply([{id:0,category:code('正餐')}])
  return id==='codex'?{text:'```json\n'+answer.text+'\n```'}:answer
 }
 providers.request=requests.request=fake
 for(const id of providers.ids){
  const p=L.activePreferences(L.selectModel(book.prefs,id),true)
  const job=api.create([row('虚构小店')],L.classificationService(p,id))
  assert.equal((await job.next()).updates[0].label,'正餐')
  const output=await L.analyze(rep,p.provider,AbortSignal.timeout(3000))
  assert.equal(output.provider,id);assert.equal(output.ai,'本月仅一笔')
  assert.deepEqual(calls.splice(0),[[id,'classify'],[id,'report']])
 }
 assert.equal(await L.analyze(rep,'local',AbortSignal.timeout(3000)),rep)
 assert.deepEqual(calls,[])
})
