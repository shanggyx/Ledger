'use strict'
// The import worker and review screen use the same keys and date rules.
const Batch=(()=>{
 const core=typeof module==='undefined'?Book:require('./core.js')
 const T=core.Time
 const duplicate='同日同名同金额，疑似重复'
 const similar='同一范围内同名同金额，可能重复，请确认'
 const invalid='日期无效'
 const key=(row,cents)=>row.at.slice(0,10)+(row.timing?.end?'~'+row.timing.end:'')+'|'+row.kind+'|'+core.norm(row.note)+'|'+cents
 function mark(rows,known=[]){
  const keys=new Set()
  for(const row of known)keys.add(key(row,row.amount))
  for(const row of rows){
   const old=!!row.duplicate
   if(old){row.why=row.why.filter(x=>x!==duplicate&&x!==similar);delete row.duplicate}
   let id
   try{if(!row.at)continue;id=key(row,core.cents(row.amount))}catch{continue}
   if(keys.has(id)){
    row.why.unshift(T.broad(row)?similar:duplicate);row.duplicate=true
    if(!old||!row.touched)row.selected=false
   }else if(old&&!row.blocked&&!row.touched)row.selected=true
   keys.add(id)
  }
  return rows
 }
 function year(rows,value,known=[]){
  if(!Number.isInteger(value)||value<1900||value>2199)throw Error('年份须为 1900 至 2199 之间的整数')
  for(const r of rows){
   if(!r.inferredDate)continue
   const at=(value+(r.yearOffset||0))+r.inferredDate
   const wasInvalid=!r.at
   r.why=r.why.filter(x=>x!==invalid)
   if(core.valid(at)){
    r.at=at
    if(wasInvalid&&!r.blocked&&!r.touched)r.selected=true
   }else{
    r.at='';r.why.unshift(invalid);r.selected=false
   }
  }
  return mark(rows,known)
 }
 // Reuse validated time choices across the batch. Each edit replaces the
 // complete timing value, never a field inside a shared object.
 function setTime(row,value){
  Object.assign(row,value)
  if(row.dateOnlyError){delete row.blocked;delete row.dateOnlyError}
  if(row.badDate||row.why.includes(invalid)){
   row.why=row.why.filter(x=>x!==invalid&&x!=='日期或时刻无效，请核实原文')
   delete row.badDate
  }
  row.missingDay=false
  if(row.inferredDate)delete row.inferredDate
  if(row.groupDate)delete row.groupDate
  if(row.clock)delete row.clock
  if(row.slot){delete row.slot;delete row.slotReason}
  if(row.proposal)delete row.proposal
  if(!row.touched&&!row.blocked)row.selected=true
 }
 function fill(rows,targets,choice,known=[]){
  if(!targets.length)throw Error('没有待补时间的记录')
  const {from,to=from,slot='auto',clock,second=0,basis='手选大致时间',now}=choice
  const standard=T.make(from,to,slot==='auto'?'day':slot,clock,slot==='exact'&&from===to?'':basis,second)
  const immediate=now?{at:now.slice(0,16),second:+now.slice(17),timing:undefined}:null
  const reusable=new Map()
  for(const r of targets){
   const auto=slot==='auto'
   const preserve=(auto||choice.keepClock)&&!!r.clock
   const mode=preserve?'exact':auto?r.slot||'day':slot
   let date=standard
   if(preserve)date=T.make(from,to,'exact',r.clock,from===to?'':basis,r.second)
   else if(immediate&&auto)date=immediate
   else if(auto&&r.slot){
    const why=r.slotReason?basis+' · '+r.slotReason:basis
    const key=mode+'|'+why
    date=reusable.get(key)
    if(!date){
     date=T.make(from,to,mode,'',why)
     if(reusable.size<64)reusable.set(key,date)
    }
   }
   setTime(r,date)
  }
  mark(rows,known)
  return targets.length
 }
 function fillDay(rows,period,day,known=[]){
  if(!T.day(day))throw Error('请指定有效日期')
  return fill(rows,rows.filter(r=>r.missingDay&&r.period===period&&!r.at),{from:day,basis:'批量补填日期'},known)
 }
 // A review may contain many thousands of rows. Recalculate only the edited
 // item and the corresponding month/category budget buckets on each input.
 function tally(rows,known=[],limits={}){
  const months=new Map(),cache=new WeakMap(),over=new Map()
  const totals={selected:0,invalid:0,expense:0,income:0}
  const caps=Object.keys(limits).length
  function spend(at,label,amount,delta){
   if(!caps||!Object.hasOwn(limits,label))return
   const key=at.slice(0,7)+' · '+label
   let bucket=months.get(key)
   if(!bucket)months.set(key,bucket={amount:0,changed:0})
   bucket.amount+=amount;bucket.changed+=delta
   const surplus=bucket.amount-limits[label]
   if(bucket.changed>0&&surplus>0)over.set(key,surplus)
   else over.delete(key)
  }
  function budget(r,amount,delta){
   if(!caps||r.kind!=='out'||T.crossMonth(r))return
   spend(r.at,r.label,amount,delta)
   const group=core.cat(r.label)?.group
   if(group&&group!==r.label)spend(r.at,group,amount,delta)
  }
  function apply(v,direction){
   totals.selected+=direction
   if(!v){totals.invalid+=direction;return}
   totals[v.kind==='in'?'income':'expense']+=v.amount*direction
   budget(v,v.amount*direction,direction)
  }
  function update(r){
   if(cache.has(r)){apply(cache.get(r),-1);cache.delete(r)}
   if(!r.selected)return
   let v
   try{
    if(r.note.trim()&&core.valid(r.at)&&core.cat(r.label)?.kind===r.kind)
     v={at:r.at,timing:r.timing,label:r.label,kind:r.kind,amount:core.cents(r.amount)}
   }catch{}
   cache.set(r,v)
   apply(v,1)
  }
  if(caps)for(const r of known)budget(r,r.amount,0)
  for(const r of rows)update(r)
  function read(){
   const warnings=[]
   for(const [key,surplus] of over){
    warnings.push(key+' 超出 '+core.money(surplus))
    if(warnings.length===2)break
   }
   return {...totals,warnings}
  }
  return {update,read}
 }
 return {mark,year,setTime,fill,fillDay,tally}
})()
if(typeof module!=='undefined')module.exports=Batch
