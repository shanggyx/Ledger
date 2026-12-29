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
test('保留本地修正、按收支方向区分，核对与自动报告独立',()=>{
 const known=[{kind:'out',note:'小吃',learn:true,label:'外卖'}]
 const rows=parse('小吃 5\n收入 小吃 4','手动输入',undefined,'',known)
 assert.equal(rows[0].label,'外卖');assert.equal(api.collect(rows).length,1)
 const p=L.blank().prefs
 const next=L.preferences(p,{...p,provider:'local',choseReportModel:true,intake:'gpt-api',autoAI:true})
 assert.equal(next.provider,'local');assert.equal(next.autoAI,false);assert.equal(next.intake,'gpt-api')
 assert.throws(()=>L.preferences(p,{...p,intake:'invalid'}),/未知核对模式/)
})
