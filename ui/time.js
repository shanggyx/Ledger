'use strict'
// Shared by the parser, ledger and UI. "at" is also a sort key. For a range
// it uses the first day, and for an imprecise clock it uses a stable sort hour.
// Only the precision recorded in timing is displayed or used for filtering.
const LedgerTime=(()=>{
 const pad=n=>String(n).padStart(2,'0')
 const days=['day','凌晨','早上','上午','中午','下午','晚上','深夜']
 const partStarts=[0,6,9,11,14,18,22,24]
 const partAt=n=>days[partStarts.findIndex(hour=>hour>n)]
 const clocks=['12:00','03:00','08:00','10:00','12:00','15:00','19:00','23:00']
 const hour=slot=>clocks[days.indexOf(slot)]
 let lastDay=''
 function day(s){
  if(s===lastDay&&s)return true
  if(typeof s!=='string'||!/^(?:19|20|21)\d\d-\d\d-\d\d$/.test(s))return false
  const d=new Date(s)
  if(isNaN(+d)||d.toISOString().slice(0,10)!==s)return false
  lastDay=s
  return true
 }
 const start=r=>r.at.slice(0,10)
 const end=r=>r.timing?.end||start(r)
 const broad=r=>!!r.timing?.end
 const unknownClock=r=>!!r.timing&&r.timing.slot!=='exact'
 const rough=r=>broad(r)||unknownClock(r)
 const crossMonth=r=>broad(r)&&start(r).slice(0,7)!==end(r).slice(0,7)
 const monthEnd=s=>s.slice(0,7)+'-'+pad(new Date(Date.UTC(+s.slice(0,4),+s.slice(5,7),0)).getUTCDate())
 function month(value,part=''){
  const base=value+'-'
  if(!day(base+'01'))throw Error('请选择有效月份')
  if(part==='上旬')return [base+'01',base+'10']
  if(part==='中旬')return [base+'11',base+'20']
  if(part==='下旬')return [base+'21',monthEnd(value)]
  return [base+'01',monthEnd(value)]
 }
 function normalize(at,timing){
  if(timing==null)return
  const {slot,end:until,basis}=timing
  if((slot!=='exact'&&(!hour(slot)||at.slice(11)!==hour(slot)))||
   (until!==undefined&&(!day(until)||until<=at.slice(0,10)))||
   typeof basis!=='string'||!basis.trim()||basis.length>120)throw Error('大致时间无效，请重新选择')
  return {slot,basis,...(until?{end:until}:{})}
 }
 function make(from,to,slot='day',clock='',basis='手选大致时间',second=0){
  if(!day(from)||!day(to)||to<from)throw Error('请选择有效日期，结束不能早于开始')
  const exact=slot==='exact'
  if(exact?!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(clock):!hour(slot))throw Error('请选择有效时刻或时段')
  const at=from+'T'+(exact?clock:hour(slot))
  const timing=!exact||from!==to||basis?normalize(at,{slot,basis:basis||'手选大致时间',...(from!==to?{end:to}:{})}):undefined
  return {at,second:exact?second:0,timing}
 }
 function label(a,b,short=false){
  if(!b||a===b)return short?a.slice(5):a
  const yr=a.slice(0,4),ym=a.slice(0,7),sa=a.slice(-2),sb=b.slice(-2)
  if(b.startsWith(yr)&&a.endsWith('-01-01')&&b.endsWith('-12-31'))return yr+' 年'
  if(b.startsWith(ym)){
   if(sa==='01'&&b===monthEnd(a))return ym
   if(sa==='01'&&sb==='10')return ym+' 上旬'
   if(sa==='11'&&sb==='20')return ym+' 中旬'
   if(sa==='21'&&b===monthEnd(a))return ym+' 下旬'
  }
  return a+' 至 '+(b.startsWith(yr)?b.slice(5):b)
 }
 function format(r,short=false,seconds=false){
  const a=start(r),slot=r.timing?.slot
  const t=slot==='day'?'':unknownClock(r)?slot:r.at.slice(11)+(seconds?':'+pad(r.second||0):'')
  return label(a,end(r),short)+(t?' '+t:'')
 }
 function csv(r,seconds=false){
  const slot=r.timing?.slot
  const time=slot==='day'?'':unknownClock(r)?slot:r.at.slice(11)+(seconds||r.second?':'+pad(r.second||0):'')
  return start(r)+(broad(r)?' ~ '+end(r):'')+(time?' '+time:'')
 }
 function contained(r,a,b){
  // A partial time is never attributed to a particular hour or live window.
  return a.length===16&&a<=start(r)+'T00:00'&&b>=end(r)+'T23:59'
 }
 function overlap(r,[a,b]){
  if(!rough(r)||start(r)>b.slice(0,10)||end(r)<a.slice(0,10)||contained(r,a,b))return false
  const first=a.slice(0,10),last=b.slice(0,10)
  const i=days.indexOf(r.timing.slot)
  if(i===0)return true
  // A multi-day estimate can intersect either edge or an entire middle day.
  // Compare seconds within each date. Live windows exclude the starting second.
  const seconds=t=>Number(t.slice(11,13))*3600+Number(t.slice(14,16))*60
  const low=seconds(a)+(a.length===16?0:Number(a.slice(17))+1)
  const high=seconds(b)+(b.length===16?59:Number(b.slice(17)))
  const lo=i>0?partStarts[i-1]*3600:seconds(r.at)+(r.second||0)
  const hi=i>0?partStarts[i]*3600-1:lo
  if(first===last)return hi>=low&&lo<=high
  if(start(r)<=first&&hi>=low||end(r)>=last&&lo<=high)return true
  if(start(r)>first&&start(r)<last||end(r)>first&&end(r)<last)return true
  return start(r)<=first&&end(r)>=last&&Date.parse(last)-Date.parse(first)>86400000
 }
 function bucket(r,size){
  if(unknownClock(r)&&size>10||broad(r)&&r.at.slice(0,size)!==end(r).slice(0,size))return '?'
  return r.at.slice(0,size)
 }
 return {days,hour,partAt,day,start,end,broad,unknownClock,rough,crossMonth,monthEnd,month,make,normalize,label,format,csv,contained,overlap,bucket}
})()
if(typeof module!=='undefined')module.exports=LedgerTime
