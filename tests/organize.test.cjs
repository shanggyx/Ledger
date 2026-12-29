'use strict'
const {test}=require('node:test'),a=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {zipSync}=require('fflate')
const O=require('../lib/organize.cjs'),{ingest}=require('../lib/import.cjs')
const B=require('../ui/core.js'),L=require('../lib/ledger.cjs')
const providers=require('../lib/assist-clients.cjs'),api=require('../lib/assist-api-providers.cjs')
const doc=text=>({documents:[{source:'private.xlsx',text}]})
const line=(note,amount,kind='out',n=1,date='2026-05-01',label='')=>({line:n,note,amount,kind,date,label})
const reply=(...items)=>({text:JSON.stringify({items})})
test('仅在主动整理时读取非标准原文。按来源隔离，Word、ZIP、CSV 和文本均可预览',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ai-import-'))
 const name=path.join(dir,'sample.zip')
 const s='2026-05-01|午餐|实付=18.50'
 const word=zipSync({'word/document.xml':Buffer.from('<w:document><w:p><w:r><w:t>'+s+'</w:t></w:r></w:p></w:document>')})
 fs.writeFileSync(name,zipSync({'source.docx':word,'bad.csv':Buffer.from('何时,项目名,实际到账\n2026-05-01,兼职,300')}))
 const req={input:'2026-05-01|公交|实付=2',files:[name]}
 a.ok(!('documents' in await ingest(req)))
 const sources=await ingest({...req,organize:true})
 a.equal(sources.documents.length,3);a.deepEqual(sources.issues,[])
 const task=O.create(sources,'gpt-api')
 a.equal(task.preview().batches,3)
 a.equal(task.preview(1).lines[0].text,s)
 a.throws(()=>task.preview(3))
 let answer
 for(const entry of [line('公交','2'),line('午餐','18.50'),line('兼职','300','in',2)]){
  answer=await task.next(async()=>reply(entry))
 }
 a.equal(answer.rows.length,3);a.deepEqual(answer.issues,[])
 a.ok(answer.rows.every(r=>r.selected))
 const book=L.apply(L.blank(),'add',{revision:0,items:answer.rows}).next
 a.equal(B.stats(book.rows).expense,2050);a.equal(B.stats(book.rows).income,30000)
 a.deepEqual(L.apply(book,'undo',{revision:1}).next.rows,[])
})
test('非标准 CSV 和空格记账的三位数价格不会被误当成日期或手机号，长行不截断',async()=>{
 const task=O.create(doc('2026-05-01,123,书籍\n2026-05-01 300 材料\n2026-05-01 1,299.80 元 显示器'),'gpt-api')
 const result=await task.next(async()=>reply(line('书籍','123'),line('材料','300','out',2),line('显示器','1299.8','out',3)))
 a.deepEqual(result.rows.map(r=>r.amount),['123','300','1299.80'])
 const draft='路'.repeat(100000)
 const pages=O.pagesFor(doc(draft).documents)
 a.equal(pages.flatMap(p=>p.lines.map(r=>r.text)).join(''),draft)
 a.equal(O.redact('卡号 6222 7777 3333 1111 手机号 133 0000 1111').includes('7777'),false)
})
test('全部已接入的客户端及 API 使用同一整理流程，用户修正优先，脱敏预览不发起模型请求',async t=>{
 const before=[providers.request,api.request]
 t.after(()=>{[providers.request,api.request]=before})
 let asked=0
 providers.request=api.request=async(id,prompt,opts)=>{
  asked++
  if(id==='gpt-api')a.equal(opts.schema.json_schema.strict,true)
  a.doesNotMatch(prompt,/private\.xlsx|13300001111|PL12453|example\.org|mypassword|bob@|abcdefghijklmnop/)
  a.match(prompt,/19\.50/);a.match(prompt,/2026-05-01/)
  return reply(line('小店','19.5','out',1,undefined,'正餐'))
 }
 const book=[{note:'小店',label:'外卖',kind:'out',learn:true,amount:1000,at:'2026-03-02T12:00'}]
 for(const id of providers.ids){
  const task=O.create(doc('2026-05-01|小店|实付 19.50 订单号:PL12453 手机号 13300001111 bob@example.org 密码 mypassword Bearer abcdefghijklmnop'),id,'',book)
  const n=asked
  a.match(task.preview().lines[0].text,/已隐藏/)
  a.equal(asked,n)
  const {rows}=await task.next()
  a.equal(rows[0].label,'外卖');a.equal(rows[0].amount,'19.50');a.equal(asked,n+1)
 }
})
test('杜绝编造金额、日期、说明，重复金额不重复采用，负数和含糊方向需核对',async()=>{
 const task=O.create(doc('2026-05-01|午饭 38.50 / 地铁 4\n2026-05-01|便利店 -12\n超市 8\n2026-05-01|书店 5'),'gpt-api')
 const r=await task.next(async()=>reply(
  line('午饭','8.50'),line('午饭','2026'),line('不存在','38.5'),line('午饭','38.5'),
  line('午饭','38.50'),line('地铁','4'),line('便利店','12','out',2),
  line('超市','8','out',3,'2026-02-01'),line('书店','5','unknown',4)))
 a.equal(r.rows.length,5);a.equal(r.rows[0].amount,'38.50')
 a.equal(r.rows[2].amount,'-12');a.equal(r.rows[2].selected,false)
 a.ok(r.rows[3].why.some(x=>x.includes('日期无法')))
 a.equal(r.rows[4].selected,false)
 a.ok(r.issues.join().includes('4 条建议'))
})
test('多批次保留表头和日期，模型中断可重试，取消后丢弃迟到响应',async()=>{
 const task=O.create(doc(['何时,项目,实付','2026-05-01',...Array(25).fill('午饭,25')].join('\n')),'gpt-api')
 a.equal(task.preview().batches,2)
 a.deepEqual(task.preview(1).context,['何时,项目,实付','2026-05-01'])
 await a.rejects(task.next(async()=>({text:'{"bad":1}'})),/格式/)
 a.equal(task.preview().done,0)
 const result=await task.next(async()=>reply(line('午饭','25','out',3)))
 a.equal(result.done,1);a.equal(result.finished,false)
 let resolve,signal
 const late=task.next((id,prompt,opts)=>new Promise(r=>{resolve=r;signal=opts.signal}))
 await a.rejects(task.next(),/稍候/)
 task.stop();resolve(reply());a.equal(signal.aborted,true)
 await a.rejects(late,/取消/);await a.rejects(task.next(),/结束/)
})
test('已有流水去重、强制方向、未识别行有原因且不执行模型文字',async()=>{
 const data=doc('2026-05-01 地铁 2\n2026-05-01 余额 50\n待确认 1')
 const task=O.create(data,'codex','out',[{at:'2026-05-01T12:00',amount:200,kind:'out',note:'地铁',label:'公共交通'}])
 const result=await task.next(async()=>reply(line('地铁','2','in'),line('余额','50','in',2)))
 a.ok(result.rows[0].duplicate&&!result.rows[0].selected)
 a.equal(result.rows[0].kind,'out');a.equal(result.rows[1].selected,false)
 a.match(result.issues.join(),/第 3 行/)
})
