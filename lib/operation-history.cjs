'use strict'
const {randomUUID}=require('node:crypto')
const B=require('../ui/core.js')

// One change per edited/deleted entry. Bulk additions stay in the ordinary
// undo stack and don't duplicate an entire import in the journal.
const fields={time:['at','second','timing'],category:['kind','label'],amount:['amount'],note:['note'],learn:['learn']}
const diff=(a,b)=>Object.keys(fields).filter(key=>fields[key].some(k=>JSON.stringify(a[k])!==JSON.stringify(b[k])))
function migrate(book){
 if(book.operations)return book
 if(!book.history.some(c=>c.old))return {...book,operations:[]}
 const operations=[],history=book.history.slice(),versions=new Map(book.rows.map(r=>[r.id,r]))
 for(let i=history.length-1;i>=0;i--){
  const {old,ids,index}=history[i]
  if(old){
   const after=versions.get(old.id)||null,id='legacy-'+i+'-'+old.id
   operations.push({id,at:null,action:after?'edit':'remove',before:old,after,index})
   history[i]={...history[i],eventId:id}
   versions.set(old.id,old)
  }
  if(ids)for(const id of ids)versions.delete(id)
 }
 return {...book,operations:operations.reverse(),history}
}
function record(next,change,action,before,after,target){
 const id=randomUUID()
 const item={id,action,at:new Date().toISOString(),before,after,target,index:change.index}
 // Restore ahead of the original neighbour, not ahead of newer corrections.
 if(!after)item.nextId=next.rows[change.index]?.id||null
 next.operations=[...next.operations,item]
 if(action!=='undo')change.eventId=id
}
const rowOf=item=>item.after||item.before
function indexOfBook(book,only){
 const voided=new Set(),latest=new Map(),writers=new Map(),rows=new Map()
 // Scan backwards so undoing a selective reversal reactivates its target.
 for(let i=book.operations.length-1;i>=0;i--){
  const e=book.operations[i],id=rowOf(e).id
  if(only&&only!==id)continue
  if(!latest.has(id))latest.set(id,e)
  if(voided.has(e.id))continue
  if(e.target)voided.add(e.target)
  if(e.action!=='edit')continue
  if(!writers.has(id))writers.set(id,new Map())
  const last=writers.get(id)
  for(const key of diff(e.before,e.after))if(!last.has(key))last.set(key,e)
 }
 for(const row of book.rows)if(only?row.id===only:latest.has(row.id))rows.set(row.id,row)
 return {voided,latest,writers,rows}
}
function status(e,idx){
 const id=rowOf(e).id
 if(!e.after)return idx.latest.get(id)===e&&!idx.rows.has(id)?'restore':'restored'
 if(idx.voided.has(e.id))return 'undone'
 if(e.action!=='edit')return ''
 if(!idx.rows.has(id))return 'missing'
 const keys=diff(e.before,e.after)
 if(!keys.length)return 'same'
 return keys.some(k=>idx.writers.get(id)?.get(k)===e)?'revert':'superseded'
}
function validate(book,p){
 if(p.revision!==book.revision)throw Error('账本已经更新，请重新打开操作历史')
}
function list(input,p){
 validate(input,p)
 const book=migrate(input),idx=indexOfBook(book,p.id),size=20
 const q=String(p.query||'').trim().toLowerCase().slice(0,180)
 const matchesAmount=B.amountMatcher(q)
 const matches=r=>r&&(matchesAmount(r)||[r.note,r.label,B.cat(r.label)?.group,r.at,r.source,r.kind==='in'?'收入':'支出'].join(' ').toLowerCase().includes(q))
 const found=[]
 for(let i=book.operations.length-1;i>=0;i--){
  const e=book.operations[i],id=rowOf(e).id
  if(p.id&&id!==p.id)continue
  if(p.deleted&&status(e,idx)!=='restore')continue
  if(q&&!matches(e.before)&&!matches(e.after)&&!matches(idx.rows.get(id)))continue
  found.push(e)
 }
 const page=Math.min(Math.max(0,Math.trunc(Number(p.page))||0),Math.max(0,Math.ceil(found.length/size)-1))
 const items=found.slice(page*size,page*size+size).map(e=>({...e,status:status(e,idx),keys:e.before&&e.after?diff(e.before,e.after):[]}))
 return {items,page,size,count:found.length,current:p.id?idx.rows.get(p.id)||null:undefined}
}
function preview(input,p){
 validate(input,p)
 const book=migrate(input),e=book.operations.find(x=>x.id===p.eventId)
 if(!e)throw Error('找不到这次操作，请刷新')
 const idx=indexOfBook(book,rowOf(e).id),action=status(e,idx)
 if(action==='restore'){
  const pos=e.nextId?book.rows.findIndex(r=>r.id===e.nextId):-1
  let index=e.nextId===undefined?e.index??0:pos<0?book.rows.length:pos
  // Legacy positions and moved neighbours may now precede the active
  // classification. Keep the same winner as classify() and learned().
  if(e.before.learn){
   const key=B.norm(e.before.note)
   const active=book.rows.findIndex(r=>r.learn&&r.kind===e.before.kind&&B.norm(r.note)===key)
   index=Math.max(index,active+1)
  }
  return {action,after:e.before,index,protected:true}
 }
 if(action!=='revert')throw Error('这次操作已撤回、被后续修改覆盖或流水已删除，请重新核对')
 const id=e.before.id,before=idx.rows.get(id),after={...before},skipped=[]
 // Resolve the previous active writer, not just e.before. An earlier edit
 // may itself have been selectively reversed in the meantime.
 for(const key of diff(e.before,e.after)){
  if(idx.writers.get(id).get(key)!==e){skipped.push(key);continue}
  let previous
  for(const past of book.operations){
   if(past===e)break
   if(past.action!=='edit'||past.before.id!==id||!diff(past.before,past.after).includes(key))continue
   if(!idx.voided.has(past.id))previous=past.after
   else previous??=past.before
  }
  previous??=e.before
  for(const k of fields[key]){
   if(Object.hasOwn(previous,k))after[k]=previous[k]
   else delete after[k]
  }
 }
 const keys=diff(before,after)
 return {action,before,after,skipped,keys,protected:before.amount!==after.amount||before.kind!==after.kind}
}
module.exports={migrate,record,list,preview,diff}
