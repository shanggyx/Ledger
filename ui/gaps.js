'use strict'
// Shared by model extraction and the local review dialog. Pending answers
// exist only in the review, never in the saved transaction or model prompt.
const Gaps=(()=>{
 const core=typeof module==='undefined'?Book:require('./core.js')
 const math=typeof module==='undefined'?AmountMath:require('./calculation.js')
 const names={note:'项目说明',kind:'收支方向',amount:'金额',label:'分类'}
 const order=Object.keys(names)
 const ambiguous=r=>r.why.some(w=>/^(未识别分类|有多个可能分类)/.test(w))
 const classification=/^(未识别分类|有多个可能分类|关键词匹配|沿用你的修正|手动分类|使用原始分类)/
 function prepare(r,{number,unknown,reason,label,snippet,doc}){
  r.originLine=number
  r.originDoc=doc
  r.gaps=[]
  if(!r.note)r.gaps.push('note')
  if(unknown)r.gaps.push('kind')
  if(!r.amount)r.gaps.push('amount')
  const certain=r.why.includes('沿用你的修正')||core.cat(label)?.kind===r.kind&&label!=='待分类'
  if(!certain&&ambiguous(r))r.gaps.push('label')
  // A missing field is recoverable. Keep unrelated warnings (negative
  // amount, foreign currency, summary, etc.) blocking after an answer.
  r.why=r.why.filter(w=>w!=='未找到金额'&&w!=='说明缺失')
  const hard=reason.length>0||r.why.some(w=>!classification.test(w)&&!/^日期/.test(w))
  if(hard){r.blocked=true;delete r.dateOnlyError}
  else if(r.badDate){r.blocked=true;r.dateOnlyError=true}
  else if(r.gaps.length)delete r.blocked
  if(r.gaps.length){
   r.snippet=snippet
   if(unknown&&core.cat(label)&&label!=='待分类')r.suggestedLabel=label
  }
  if(r.gaps.length||r.blocked||r.missingDay)r.selected=false
  return r
 }
 const pending=r=>!!r.gaps?.length
 function key(r,field){
  // Preserve digits and punctuation so separate plans or merchants are
  // never silently merged, even when the classifier normalizes them.
  const name=r.note.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim()
  const kind=r.gaps.includes('kind')?'':r.kind
  return JSON.stringify([field,kind,name||[r.originDoc,r.source,r.label]])
 }
 function groups(rows,field){
  const byName=new Map()
  for(const r of rows){
   if(!r.gaps?.includes(field)||r.blocked&&!r.dateOnlyError)continue
   if(order.slice(0,order.indexOf(field)).some(k=>r.gaps.includes(k)))continue
   const id=key(r,field)
   if(!byName.has(id))byName.set(id,{field,rows:[]})
   byName.get(id).rows.push(r)
  }
  return [...byName.values()]
 }
 function valid(r,field,v){
  v=String(v??'').trim()
  if(field==='note'){
   if(!v||v.length>180)throw Error('请填写 1 至 180 个字符的项目说明')
  }else if(field==='kind'){
   if(!['in','out'].includes(v))throw Error('请选择收入或支出')
  }else if(field==='amount'){
   v=math.read(v)
  }else if(field!=='label'||core.cat(v)?.kind!==r.kind)throw Error('请选择对应的分类')
  return v
 }
 function refresh(r,field,choices){
  if(!r.gaps)return
  if(r.gaps.includes(field)){
   try{valid(r,field,r[field])}catch{r.selected=false;return}
   r.gaps=r.gaps.filter(k=>k!==field)
  }
  if(field==='note'||field==='kind'){
   const known=core.classify(r.note,r.kind,choices)
   const prior=field==='kind'?r.suggestedLabel:r.label
   const explicit=field==='kind'&&core.cat(r.suggestedLabel)?.kind===r.kind
   const keep=core.cat(prior)?.kind===r.kind&&prior!=='待分类'&&(explicit||!r.gaps.includes('label'))
   if(known.why!=='沿用你的修正'&&explicit){
    r.label=prior
    r.why=r.why.filter(w=>!classification.test(w))
   }else if(!keep||known.why==='沿用你的修正'){
    r.label=known.label
    r.why=r.why.filter(w=>!classification.test(w))
    r.why.push(known.why)
   }
   r.gaps=r.gaps.filter(k=>k!=='label')
   if(ambiguous(r))r.gaps.push('label')
   if(field==='kind')delete r.suggestedLabel
  }
  if(field==='label'){
   r.why=r.why.filter(w=>!classification.test(w))
   r.why.push('手动分类')
  }
  if(!r.gaps.length)delete r.snippet
  if(r.gaps.length||r.blocked||!r.at||r.duplicate)r.selected=false
  else if(!r.touched)r.selected=true
 }
 function apply(group,answers,choices){
  const {field,rows}=group,edits=[]
  for(const [index,value] of answers){
   const row=rows[index]
   if(!row?.gaps?.includes(field))throw Error('这笔信息已修改，请返回核对')
   edits.push([row,valid(row,field,value)])
  }
  if(!edits.length)throw Error('请先填写，或跳过这一组')
  // Validate every answer before altering any record.
  for(const [r,v] of edits){
   if(field==='amount'){
    r.amount=v.amount
    math.annotate(r,v)
   }else r[field]=v
   r.edited=true
   refresh(r,field,choices)
   if(!r.why.includes('已手动补充'))r.why.push('已手动补充')
  }
  return edits.length
 }
 return {names,order,prepare,pending,groups,refresh,apply}
})()
if(typeof module!=='undefined')module.exports=Gaps
