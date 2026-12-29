'use strict'
const B=require('../ui/core.js'),T=B.Time
const ymd=s=>s.slice(0,10)
const shift=(s,n)=>ymd(B.shift(s,'day',n))
const num=s=>{
 if(/^\d+$/.test(s))return +s
 if(s==='两')return 2
 const digits='零一二三四五六七八九',i=s.indexOf('十')
 if(i<0)return s.length===1?digits.indexOf(s):-1
 if(!/^[一二三四五六七八九]?十[一二三四五六七八九]?$/.test(s))return -1
 return (i?digits.indexOf(s[0]):1)*10+(s[i+1]?digits.indexOf(s[i+1]):0)
}
const slots={凌晨:'凌晨',清晨:'早上',早上:'早上',早晨:'早上',上午:'上午',中午:'中午',午间:'中午',下午:'下午',傍晚:'晚上',晚上:'晚上',夜里:'晚上',深夜:'深夜'}
const meals=[[/早餐|早饭|早点|早茶/,'早上'],[/午饭|午餐/,'中午'],[/下午茶/,'下午'],[/晚餐|晚饭/,'晚上'],[/宵夜|夜宵/,'深夜']]
function meal(note){
 const hits=meals.filter(([pattern])=>pattern.test(note))
 if(hits.length!==1)return
 const [pattern,slot]=hits[0]
 return {slot,basis:'从「'+note.match(pattern)[0]+'」推断为'+slot}
}
function explicitClock(line,context){
 let clock,second,slot,bad=false
 line=line.replace(/(?:T(?=\d)|(?:凌晨|清晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|深夜)\s*)?(?:(?<![\d.])(\d{1,2}):(\d\d)(?::(\d\d))?(?![\d:])|(?<![\d.])(\d{1,2}|[零一二两三四五六七八九十]{1,3})点(?!点|心|餐|外卖|奶茶)(?:(半|一刻|三刻)|(\d{1,2}|[零一二三四五六七八九十]{1,3})分?)?)/,(s,h,m,sec,spoken,fraction,minutes)=>{
  let hh=num(h||spoken)
  const mm=m?+m:fraction?({半:30,一刻:15,三刻:45})[fraction]:minutes?num(minutes):0
  const explicit=Object.keys(slots).find(x=>s.trim().startsWith(x))
  const period=explicit||context||''
  if(hh===12&&/凌晨|深夜/.test(period))hh=0
  else if((/下午|傍晚|晚上|夜里|深夜/.test(period)&&hh<12)||(/中午/.test(period)&&hh>=1&&hh<=4))hh+=12
  second=Number(sec||0)
  if(hh<0||hh>23||mm<0||mm>59||second>59||period&&hh>12&&/早|上午|凌晨/.test(period))bad=true
  clock=B.pad(hh)+':'+B.pad(mm)
  return ' '
 })
 if(!clock)line=line.replace(/凌晨|清晨|早上|早晨|上午|中午|午间|下午(?!茶)|傍晚|晚上|夜里|深夜/,s=>{slot=slots[s];return ' '})
 return {line:line.trim(),clock,second,slot,bad}
}
// Work with local calendar days. No file timestamps or cloud guesses.
// A date without a clock stays a day, not an artificial noon transaction.
function parseDate(input,now=B.stamp(),anchor){
 // Most rows below a date heading contain only a description and price.
 // Bypass full date/clock tokenization when no time tokens can occur.
 if(!/[-/:年月今昨前周星礼刚现忘记不某午早晨凌晚夜点]|\d{4}\.\d{1,2}\.\d/.test(input))
  return {line:input.trim(),hasDate:false,hasTime:false,at:''}
 let line=input.trim().replace(/月份/g,'月').replace(/(?<=\d)\s+(?=[年月号日点分])|(?<=[年月])\s+(?=\d{1,2}\s*[月日号])/g,''),from='',to='',reason='',bad=false,unknown=false,proposal,instant=false
 let namedSlot
 const set=(s,a,b=a,why='')=>{from=a;to=b;reason=why;return ' '}
 const named=(s,a,b)=>set(s,a,b||a,'按「'+s.trim()+'」推断')
 const yearOf=token=>+now.slice(0,4)-(token==='去年'?1:token==='前年'?2:0)
 const range=/^(\d{4}-\d\d-\d\d)\s*[~至—]\s*(\d{4}-\d\d-\d\d)/
 if(range.test(line))line=line.replace(range,(s,a,b)=>set(s,a,b,'原始日期范围'))
 if(!from)line=line.replace(/(今年|去年|前年)(\d{1,2}|[一二三四五六七八九十]{1,3})月(\d{1,2}|[一二三四五六七八九十]{1,3})(?:日|号)/,(s,yr,m,d)=>named(s,yearOf(yr)+'-'+B.pad(num(m))+'-'+B.pad(num(d))))
 if(!from)line=line.replace(/(上上|上|这|本)个?月(\d{1,2}|[一二三四五六七八九十]{1,3})(?:日|号)/,(s,month,d)=>named(s,B.shift(now,'month',month==='上上'?-2:month==='上'?-1:0).slice(0,7)+'-'+B.pad(num(d))))
 if(!from)line=line.replace(/(?<![\d.])(?:(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})|(\d{1,2})[-/月](\d{1,2}))(?:日|号)?(?![\d.])/,(s,y,m,d,mm,dd)=>{
  const date=(y||anchor?.year||now.slice(0,4))+'-'+B.pad(m||mm)+'-'+B.pad(d||dd)
  return set(s,date,date,y?'':'按'+date.slice(0,4)+'年补全年份')
 })
 if(!from)line=line.replace(/(?:(\d{4})年|(今年|去年|前年))?([一二三四五六七八九十]{1,3})月([一二三四五六七八九十]{1,3})(?:日|号)/,(s,y,yr,m,d)=>named(s,(y||(yr?yearOf(yr):anchor?.year||now.slice(0,4)))+'-'+B.pad(num(m))+'-'+B.pad(num(d))))
 if(!from)line=line.replace(/大前天|前天|昨天|昨日|今天|今日|昨晚|昨早|今早|今晚|昨夜|今夜|刚刚|刚才|现在|(?:\d{1,3}|[一二两三四五六七八九十]{1,3})天前/,s=>{
  instant=/刚刚|刚才|现在/.test(s)
  if(/晚|夜/.test(s))namedSlot='晚上'
  if(/早/.test(s))namedSlot='早上'
  const n=s==='大前天'?3:s==='前天'?2:s.startsWith('昨')?1:s.endsWith('天前')?num(s.slice(0,-2)):0
  if(n<0)bad=true
  return named(s,shift(now,-n))
 })
 if(!from)line=line.replace(/(上上|上|这|本)?(?:个)?(?:周|星期|礼拜)([一二三四五六日天末1-7])|(?:上上|上|这|本)(?:个)?(?:周|星期|礼拜)(?![一二三四五六日天末1-7])/, (s,prefix,weekday)=>{
  const monday=B.period('week',now)[0],n=s.startsWith('上上')?-14:s.startsWith('上')?-7:0
  if(!weekday||weekday==='末')return named(s,shift(monday,n+(weekday?5:0)),shift(monday,n+6))
  const d=Number(weekday)||'一二三四五六日天'.indexOf(weekday)+1
  let a=shift(monday,n+Math.min(d,7)-1)
  if(!prefix&&a>ymd(now))a=shift(a+'T12:00',-7)
  return named(s,a)
 })
 if(!from)line=line.replace(/(?<!\d)(?:(?:(\d{4})年|(今年|去年|前年))?(\d{1,2}|[一二三四五六七八九十]{1,3})月(?![\d一二三四五六七八九十])|((?:上上|上|这|本)个?月)|(\d{4})-(\d{1,2})(?![\d-]))(上旬|中旬|下旬|初|底|末)?/,(s,y,yr,m,rel,iso,im,part)=>{
  const year=y||iso||(yr?+now.slice(0,4)-(yr==='去年'?1:yr==='前年'?2:0):anchor?.year||now.slice(0,4))
  const month=rel?B.shift(now,'month',rel.startsWith('上上')?-2:rel.startsWith('上')?-1:0).slice(0,7):year+'-'+B.pad(num(m||im))
  try{return named(s,...T.month(month,part==='初'?'上旬':/底|末/.test(part)?'下旬':part))}
  catch{bad=true;return ' '}
 })
 if(!from&&!bad)line=line.replace(/^(?:(\d{4})年|今年|去年|前年)(?!\d)/,(s,n)=>{
  const y=n||(+now.slice(0,4)-(s==='去年'?1:s==='前年'?2:0))
  return named(s,y+'-01-01',y+'-12-31')
 })
 if(!from&&!bad)line=line.replace(/(?:日期|时间)?(?:忘了|忘记了|记不清了?|不详|不确定|不记得了?)(?:日期|时间)?|不知道(?:哪天|时间)|前几天|某一天|某天/,s=>{
  unknown=true
  if(s==='前几天')proposal=[shift(now,-7),shift(now,-1),'前几天，建议近一周']
  return ' '
 })
 const time=explicitClock(line,namedSlot)
 let {clock,second,slot}=time
 if(instant&&!clock){clock=now.slice(11,16);second=undefined}
 if(!clock&&!slot)slot=namedSlot
 if(from&&(!T.day(from)||!T.day(to)||to<from))bad=true
 return {line:time.line,from,to,reason,unknown,proposal,hasDate:!!from,hasTime:!!clock,clock,slot,second,bad:bad||time.bad,
  at:from&&!bad&&!time.bad?from+'T'+(clock||T.hour(slot||'day')):''}
}
function assign(row,dt,header){
 const {why}=row
 const guess=!dt.clock&&!dt.slot?meal(row.note):null
 const slot=dt.clock?'exact':dt.slot||guess?.slot||'day'
 const whySlot=guess?.basis||(dt.slot&&!/昨晚|昨早|今早|今晚|昨夜|今夜/.test(dt.reason)?'原文时段 · '+dt.slot:'')
 let {from,to,reason}=dt
 if(header?.period)row.period=header.period
 if(dt.bad||header?.invalid&&!from&&!dt.unknown){
  why.push('日期或时刻无效，请核实原文')
  row.badDate=true;row.missingDay=true;row.unsure=true
  row.dateOnlyError=!row.blocked;row.blocked=true
  return
 }
 if(!from&&!dt.unknown&&header?.from){
  from=header.from;to=header.to||from
  reason=header.reason
  row.groupDate=true
  if(header.md&&!header.year){
   row.inferredDate=header.md+'T'+(dt.clock||T.hour(slot))
   row.yearOffset=header.offset||0
  }
 }
 if(!from){
  row.missingDay=true
  if(dt.clock){row.clock=dt.clock;row.second=dt.second}
  else if(slot!=='day')row.slot=slot
  if(whySlot)row.slotReason=whySlot
  if(dt.proposal||header?.proposal)row.proposal=dt.proposal||header.proposal
  if(dt.unknown)row.unsure=true
  return
 }
 const basis=[reason,whySlot].filter(Boolean).join(' · ')||(dt.clock?'':'原文只写了日期')
 if(!T.day(from)||!T.day(to)){
  why.push('日期无效')
  if(!row.inferredDate)row.blocked=true
  else row.timing={slot,basis}
  return
 }
 Object.assign(row,T.make(from,to,slot,dt.clock,basis,dt.second))
 if(dt.hasTime&&dt.second===undefined)delete row.second
 if(!B.valid(row.at)){row.at='';why.push('日期无效');row.blocked=true}
}
// Only infer a day from two agreeing, explicit neighbours in the same part
// of a document. Different anchors describe a possible range for the picker.
function neighbors(rows,source){
 const filename=/(?:^|\D)((?:19|20|21)\d\d)[_.年-](\d{1,2})(?:[_.月-](\d{1,2}))?(?!\d)/.exec(source)
 let fileHint
 if(filename){
  const month=filename[1]+'-'+B.pad(filename[2]),a=month+'-'+B.pad(filename[3]||1)
  if(T.day(a))fileHint=[a,filename[3]?a:T.monthEnd(month),'文件名中的日期']
 }
 let group=0
 for(let i=0;i<rows.length;){
  const first=rows[i]
  if(!first.missingDay){i++;continue}
  let j=i+1
  while(j<rows.length&&rows[j].missingDay&&first.block===rows[j].block&&!!first.badDate===!!rows[j].badDate)j++
  const anchor=r=>r?.at&&r.block===first.block&&!r.inferredDate&&!T.broad(r)?ymd(r.at):''
  const before=anchor(rows[i-1]),after=anchor(rows[j])
  const near=before?[before,before,'上一笔的日期']:after?[after,after,'下一笔的日期']:null
  const range=before&&after?[before<after?before:after,before<after?after:before,'前后两笔的日期']:null
  for(let k=i;k<j;k++){
   const r=rows[k]
   if(range&&before===after&&!r.unsure){
    Object.assign(r,T.make(before,before,r.clock?'exact':r.slot||'day',r.clock,['前后两笔同日',r.slotReason].filter(Boolean).join(' · '),r.second))
    delete r.missingDay
    if(!r.blocked)r.selected=true
   }else{
    const proposal=r.unsure?r.proposal||fileHint:range||r.proposal||fileHint||near
    if(proposal)r.proposal=proposal
    else delete r.proposal
    r.dateGroup=group
   }
  }
  group++;i=j
 }
 for(const r of rows)delete r.block
 return rows
}
// Learn only a time-of-day pattern. Never infer the date from a purchase
// habit. Use one vote per distinct calendar day, ignoring mixed days,
// approximate clocks and the noon placeholder used by earlier versions.
function habits(rows,known){
 if(known.length<4)return
 const key=r=>r.kind+'|'+B.norm(r.note)
 const eligible=r=>!r.blocked&&(r.missingDay?!r.clock&&!r.slot:r.at&&r.timing?.slot==='day')
 const patterns=new Map()
 for(const r of rows)if(eligible(r))patterns.set(key(r),null)
 if(!patterns.size)return
 for(const r of known){
  if(T.rough(r)||!r.at||!r.timing&&r.at.endsWith('T12:00')&&!r.second)continue
  const k=key(r)
  if(!patterns.has(k))continue
  let dates=patterns.get(k)
  if(!dates)patterns.set(k,dates=new Map())
  const day=ymd(r.at),part=T.partAt(+r.at.slice(11,13))
  dates.set(day,!dates.has(day)||dates.get(day)===part?part:'')
 }
 const reliable=new Map()
 for(const [k,dates] of patterns){
  if(!dates||dates.size<4)continue
  const counts=new Map()
  for(const slot of dates.values())if(slot)counts.set(slot,(counts.get(slot)||0)+1)
  for(const [slot,n] of counts)if(n>=4&&n/dates.size>=0.8){
   reliable.set(k,{slot,reason:'同名'+(k.startsWith('in|')?'收入':'支出')+'有 '+n+'/'+dates.size+' 天在'+slot})
  }
 }
 for(const r of rows){
  if(!eligible(r))continue
  const rule=reliable.get(key(r))
  if(!rule)continue
  if(!r.at){r.slot=rule.slot;r.slotReason=rule.reason;continue}
  const basis=r.timing.basis==='原文只写了日期'?rule.reason:r.timing.basis+' · '+rule.reason
  Object.assign(r,T.make(ymd(r.at),T.end(r),rule.slot,'',basis))
  if(r.inferredDate)r.inferredDate=r.at.slice(4)
 }
}
module.exports={parseDate,assign,neighbors,meal,habits}
