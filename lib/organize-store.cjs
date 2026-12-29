'use strict'
// One unfinished organizer per encrypted account. The source is the redacted
// preview, never a file, API credential, client path or unvalidated model reply.
// Append one decoded page and advance its cursor in the same SQLite transaction.
const {createHash}=require('node:crypto')
const O=require('./organize.cjs'),{mark}=require('./parse.cjs')
const META='organize.meta',SOURCE='organize.source',EDITS='organize.edits'
const fingerprint=input=>createHash('sha256').update(input,'utf8').digest('hex')
const identity=({id,label,model,destination=''})=>({provider:id,label,model,destination})
const read=v=>v.read(META,null)
function summary(meta){
 if(!meta)return null
 const {id,provider,label,model,destination,done,batches,count,flight,updated,force}=meta
 return {id,provider,label,model,destination,done,batches,count,flight,updated,force}
}
const status=v=>summary(read(v))
function check(v,id){
 const m=read(v)
 if(!id||!m||m.id!==id)throw Error('整理进度已变化，请重新打开')
 if(m.version!==1)throw Error('此整理进度需要使用对应版本的拾账打开')
 return m
}
function prepare(data,service,force,known,input,now){
 const job=O.create(data,service.id,force,known,now)
 return Object.assign(job,{service:identity(service),inputId:fingerprint(input)})
}
function bind(v,job){
 const {id,batches,done}=job.info()
 if(job.savedId){
  const m=check(v,job.savedId)
  if(m.done!==done||m.batches!==batches)throw Error('已保存的批次发生变化，请重新打开进度')
  return m
 }
 if(read(v))throw Error('已有一份未完成的整理，请先继续或放弃该进度')
 const source=job.source()
 const m={version:1,id,batches,count:0,done:0,force:source.force,inputId:job.inputId,...job.service,updated:Date.now(),flight:false}
 v.transaction(()=>{
  v.write(SOURCE,source)
  v.write(META,m)
 })
 job.savedId=id
 return m
}
async function step(v,job,service,run){
 if(job.running)throw Error('上一批仍在处理，请稍候')
 if(!service?.ready||job.provider!==service.id||job.service.model!==service.model||job.service.destination!==(service.destination||''))throw Error('模型已更改，请返回后重新预览剩余批次')
 const m=bind(v,job)
 if(m.done>=m.batches)throw Error('整理已完成，请打开核对')
 Object.assign(m,job.service,{flight:true,updated:Date.now()})
 v.write(META,m)
 job.running=true
 try{
  const result=await job.next(run,(index,part)=>{
   if(index!==m.done||check(v,m.id).done!==index)throw Error('整理进度已变化，请重新打开')
   v.transaction(()=>{
    v.write('organize.batch.'+index,part)
    m.done++;m.count+=part.rows.length;m.updated=Date.now();m.flight=false
    v.write(META,m)
   })
  })
  return {...result,saved:summary(m)}
 }finally{job.running=false}
}
function resume(v,id,service,known,input){
 const m=check(v,id),complete=m.done===m.batches
 if(!complete&&!service?.ready)throw Error('请先在「模型服务」中选择可用的客户端或 API。已完成的批次会保留。')
 const data=v.read(SOURCE)
 if(!data||data.pages.length!==m.batches||m.done<0||m.done>m.batches)throw Error('整理记录不完整，已停止发送')
 function* parts(){
  for(let i=0;i<m.done;i++)yield v.read('organize.batch.'+i)
 }
 const job=O.resume(data,complete?m.provider:service.id,known,parts())
 if(job.info().count!==m.count)throw Error('整理笔数校验未通过，已停止发送')
 const meta={saved:summary(m),sameText:m.inputId===fingerprint(input)}
 if(complete){
  const result=job.finish(),edits=v.read(EDITS,null)
  if(edits){
   result.rows=mark(edits.rows,known)
   result.savedYear=edits.year
   result.savedPage=edits.page
  }
  return {result:{...result,...meta}}
 }
 Object.assign(job,{savedId:id,service:identity(service),inputId:m.inputId})
 return {job,result:{...job.preview(m.done),...meta}}
}
function saveReview(v,p){
 const m=check(v,p.id)
 if(m.done!==m.batches||!Array.isArray(p.rows)||p.rows.length!==m.count||
  p.rows.some(r=>!r||!Array.isArray(r.why)||typeof r.note!=='string'||typeof r.amount!=='string'))throw Error('核对记录未保存，请检查本次整理')
 v.transaction(()=>{
  v.write(EDITS,{rows:p.rows,year:p.year,page:p.page})
  m.updated=Date.now()
  v.write(META,m)
 })
 return summary(m)
}
function clear(v){
 v.db.prepare("DELETE FROM data WHERE name GLOB 'organize.*'").run()
}
function discard(v,id,confirmed){
 if(confirmed!==true)throw Error('请先确认放弃整理进度')
 check(v,id)
 v.transaction(()=>clear(v))
}
function accept(v,id,next,keepDraft){
 const m=check(v,id)
 if(m.done!==m.batches||!m.count)throw Error('请先完成整理并核对流水')
 v.transaction(()=>{
  v.write('book',next)
  if(!keepDraft&&m.inputId===fingerprint(v.read('draft','')))v.write('draft','')
  clear(v)
 })
}
module.exports={status,prepare,step,resume,saveReview,discard,accept}
