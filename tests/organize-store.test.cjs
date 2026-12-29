'use strict'
const {test}=require('node:test'),a=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {randomBytes}=require('node:crypto')
const Store=require('../lib/organize-store.cjs'),{Vault,migrate}=require('../lib/vault.cjs')
const svc={id:'gpt-api',ready:true,label:'GPT API',model:'gpt-test',env:'NEVER_STORE_ENV',location:'NEVER_STORE_PATH'}
const cli={id:'codex',label:'Codex CLI',model:'客户端设置',ready:true}
function vaults(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ledger-progress-')),all=new Set()
 t.after(()=>{
  for(const v of all)if(v.db.isOpen)v.close()
  a.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()))
  a.match(path.basename(dir),/^ledger-progress-[a-zA-Z0-9]+$/)
  fs.rmSync(dir,{recursive:true,force:true})
 })
 return ()=>{
  const master=randomBytes(32),file=path.join(dir,migrate(dir,'fixture',master))
  const open=()=>{const v=new Vault({master,file:()=>file});all.add(v);return v}
  return Object.assign(open,{master,file})
 }
}
const input='测试草稿'
const seed=(n=51,force='')=>Store.prepare({documents:[{source:'示例.txt',text:Array.from({length:n},(_,i)=>'昨天|餐厅|实付='+(i+1)+' 账号:ABCD').join('\n')}]},svc,force,[],input,'2026-05-02T10:00')
function simulate(log){
 return async(id,prompt)=>{
  const {lines}=JSON.parse(prompt.split('\n').at(-1))
  a.doesNotMatch(prompt,/ABCD/)
  log.push([id,+lines[0][1].match(/实付=(\d+)/)[1]])
  return {text:JSON.stringify({items:lines.map(([line,text])=>({line,amount:text.match(/实付=(\d+)/)[1],note:'餐厅',date:'昨天',kind:'out',label:'正餐'}))})}
 }
}
test('逐批加密并跨会话重建，换模型仅处理剩余批次，日期沿用原参照日，账户互相隔离',async t=>{
 const factory=vaults(t),open=factory(),other=factory()(),calls=[],run=simulate(calls)
 let v=open()
 const first=seed()
 a.equal(Store.status(v),null)
 a.equal(first.preview().batches,3)
 const batch=await Store.step(v,first,svc,run)
 a.equal(batch.done,1);a.equal(batch.count,24)
 const id=batch.saved.id
 a.equal(JSON.stringify(batch.saved).includes('餐厅'),false)
 a.equal(Store.status(other),null)
 a.throws(()=>Store.resume(other,id,cli,[],input),/进度/)
 a.throws(()=>Store.accept(v,id,{}),/完成整理/)
 a.throws(()=>Store.resume(v,id,null,[],input),/选择/)
 await a.rejects(Store.step(v,seed(1),svc,run),/已有/)
 a.doesNotMatch(JSON.stringify(v.read('organize.source')),/ABCD/)
 a.doesNotMatch(JSON.stringify(v.read('organize.meta')),/NEVER_STORE|测试草稿/)
 for(const {value} of v.db.prepare("SELECT value FROM data WHERE name GLOB 'organize.*'").all()){
  for(const token of ['餐厅','实付','示例.txt','gpt-test','ABCD'])a.ok(!Buffer.from(value).includes(Buffer.from(token)))
 }
 first.stop();v.close();v=open()
 const {job,result}=Store.resume(v,id,cli,[],'新草稿')
 a.notEqual(job.id,first.id);a.equal(result.index,1);a.equal(result.sameText,false)
 a.equal(result.saved.model,'gpt-test')
 await a.rejects(Store.step(v,job,svc,run),/模型/)
 await Store.step(v,job,cli,run)
 v.close();v=open()
 const last=Store.resume(v,id,cli,[],input)
 a.equal(last.result.index,2);a.equal(last.result.sameText,true)
 const out=await Store.step(v,last.job,cli,run)
 a.equal(out.count,51);a.equal(out.finished,true)
 a.deepEqual(calls,[['gpt-api',1],['codex',25],['codex',49]])
 a.ok(out.rows.every((r,i)=>Number(r.amount)===i+1&&r.at.startsWith('2026-05-01')))
 const offline=Store.resume(v,id,null,[],input)
 a.ok(!offline.job&&offline.result.finished)
 a.deepEqual(offline.result.rows.map(r=>r.amount),out.rows.map(r=>r.amount))
})
test('已完成的核对修改可离线恢复，新流水重新查重，清除时不影响其他账本数据',async t=>{
 const open=vaults(t)(),v=open()
 const x=await Store.step(v,seed(2),svc,simulate([]))
 const id=x.saved.id
 x.rows[1].note='已补充的说明'
 Store.saveReview(v,{id,rows:x.rows,year:2026,page:0})
 v.write('draft','新草稿')
 v.write('book',{title:'原始账本'})
 v.close()
 const other=open()
 const r=Store.resume(other,id,null,[{kind:'out',at:'2026-05-01T12:00',note:'餐厅',amount:100,label:'正餐'}],'').result
 a.ok(r.rows[0].duplicate&&!r.rows[0].selected)
 a.equal(r.rows[1].note,'已补充的说明')
 a.equal(r.savedYear,2026)
 a.throws(()=>Store.discard(other,id,false),/确认/)
 a.throws(()=>Store.discard(other,'旧会话',true),/进度/)
 a.ok(Store.status(other))
 Store.discard(other,id,true)
 a.equal(Store.status(other),null)
 a.equal(other.read('draft'),'新草稿')
 a.equal(other.read('book').title,'原始账本')
 a.equal(other.db.prepare("SELECT count(*) n FROM data WHERE name GLOB 'organize.*'").get().n,0)
})
test('断网和异常中断留下可重试的原批次，两个请求不能并发覆盖同一进度',async t=>{
 const open=vaults(t)(),v=open(),job=seed(30),calls=[]
 let reject
 const p=Store.step(v,job,svc,()=>new Promise((_,r)=>{reject=r}))
 const {id,done,flight}=Store.status(v)
 a.equal(done,0);a.equal(flight,true)
 await a.rejects(Store.step(v,job,svc,simulate(calls)),/上一批/)
 reject(Error('断网'))
 await a.rejects(p,/断网/)
 v.close()
 const restored=open(),retry=Store.resume(restored,id,svc,[],input)
 a.equal(retry.result.saved.flight,true)
 a.equal(retry.result.index,0)
 const result=await Store.step(restored,retry.job,svc,simulate(calls))
 a.equal(result.done,1);a.equal(result.saved.flight,false)
 a.deepEqual(calls,[['gpt-api',1]])
 job.stop()
})
test('模拟磁盘拒写时原子回滚。同一会话重试落盘不重复请求，入账后没有残留进度',async t=>{
 const v=vaults(t)()(),job=seed(4),calls=[]
 v.write('draft',input);v.write('book',{rows:[]})
 v.db.exec("CREATE TRIGGER denyCursor BEFORE INSERT ON data WHEN new.name='organize.meta' AND EXISTS(SELECT 1 FROM data WHERE name='organize.batch.0') BEGIN SELECT RAISE(ABORT,'写入失败'); END")
 await a.rejects(Store.step(v,job,svc,simulate(calls)),/写入失败/)
 a.equal(v.read('organize.batch.0',null),null)
 a.equal(Store.status(v).done,0)
 v.db.exec('DROP TRIGGER denyCursor')
 const out=await Store.step(v,job,svc,simulate(calls))
 a.equal(calls.length,1);a.equal(out.count,4)
 const id=out.saved.id
 v.db.exec("CREATE TRIGGER denyClear BEFORE DELETE ON data WHEN old.name='organize.meta' BEGIN SELECT RAISE(ABORT,'清除失败'); END")
 a.throws(()=>Store.accept(v,id,{rows:out.rows}),/清除失败/)
 a.equal(v.read('draft'),input);a.equal(v.read('book').rows.length,0)
 a.equal(Store.status(v).done,1)
 v.db.exec('DROP TRIGGER denyClear')
 Store.accept(v,id,{rows:out.rows})
 a.equal(v.read('book').rows.length,4);a.equal(v.read('draft'),'')
 a.equal(Store.status(v),null)
 a.throws(()=>Store.accept(v,id,{rows:out.rows}),/进度/)
})

test('Word 202 批在第 13 批后关闭账本，新进程打开不需要原文件，完成时 4848 笔按序无重发',async t=>{
 const open=vaults(t)(),v=open()
 const {zipSync}=require('fflate'),{ingest}=require('../lib/import.cjs')
 const {spawnSync}=require('node:child_process')
 const loc=open.file,file=path.join(path.dirname(loc),'bill.docx')
 const paras=Array.from({length:4848},(_,i)=>'<w:p><w:r><w:t>昨天|餐厅|实付='+(i+1)+'</w:t></w:r></w:p>')
 fs.writeFileSync(file,zipSync({'word/document.xml':Buffer.from('<w:document>'+paras.join('')+'</w:document>')}))
 const job=Store.prepare(await ingest({files:[file],organize:true}),svc,'',[],input,'2026-05-02T10:00')
 a.equal(job.preview().batches,202)
 const calls=[],run=simulate(calls)
 for(let n=0;n<13;n++)await Store.step(v,job,svc,run)
 const {id}=Store.status(v)
 a.equal(Store.status(v).count,312)
 job.stop()
 // A fresh Node process has no access to the parent job, renderer, draft or document.
 fs.renameSync(file,file+'.moved')
 v.close()
 const child=spawnSync(process.execPath,[require.resolve('./organize-reopen.cjs')],{
  windowsHide:true,encoding:'utf8',timeout:90000,input:JSON.stringify({file,loc,id,master:open.master.toString('base64')})
 })
 a.equal(child.status,0,child.stderr)
 calls.push(...JSON.parse(child.stdout))
 a.deepEqual(calls,Array.from({length:202},(_,i)=>['gpt-api',i*24+1]))
 const last=open()
 const complete=Store.resume(last,id,null,[],input).result
 a.ok(complete.finished);a.equal(complete.saved.done,202);a.equal(complete.rows.length,4848)
})
