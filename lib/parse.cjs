'use strict'
const B=require('../ui/core.js')
const I=require('../ui/input-limits.js')
const {mark}=require('../ui/batch.js')
const asText=x=>String(x??'').normalize('NFKC').replace(/\uFEFF/g,'').replace(/−/g,'-').trim()
function parseDate(line,now){
 let day=now.slice(0,10),time=now.slice(11,16),hasDate=false,hasTime=false,second
 line=line.replace(/(?<![\d.])(?:(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})|(\d{1,2})[-/月](\d{1,2}))日?(?![\d.])|今天|今日|昨天|昨日|前天/,(s,y,m,d,mm,dd)=>{
  m=m||mm;d=d||dd
  day=m?(y||day.slice(0,4))+'-'+B.pad(m)+'-'+B.pad(d):B.shift(now,'day',s==='前天'?-2:s.startsWith('昨')?-1:0).slice(0,10)
  hasDate=true;return ' '
 }).replace(/(?:T|上午|下午|晚上|中午)?(\d{1,2}):(\d\d)(?::(\d\d))?/,(s,h,m,sec)=>{
  second=Number(sec??0)
  time=B.pad(+h+(/下午|晚上|中午/.test(s)&&+h<12?12:0))+':'+m
  hasTime=true;return ' '
 })
 if(!hasTime&&hasDate)time='12:00'
 return {line:line.trim(),at:day+'T'+time,hasDate,hasTime,second:second??(hasDate?0:undefined)}
}
function table(text,sep){
 let arr=[],row=[],field='',q=false
 for(let i=0;i<=text.length;i++){
  const c=text[i]??'\n'
  if(arr.length>I.rows+1)throw I.rowError()
  if(row.length>4096)throw Error('表格行数或列数过多，请分批或精简后导入')
  if(c==='"'){
   if(q&&text[i+1]==='"'){field+='"';i++}
   else q=!q
  }else if(!q&&(c===sep||c==='\n')){
   row.push(asText(field));field=''
   if(c==='\n'){if(row.some(Boolean))arr.push(row);row=[]}
  }else field+=c
 }
 if(q)throw Error('表格引号没有闭合，请检查 CSV')
 return arr
}
function fromTable(text,sep){
 const rows=table(text,sep)
 const i=rows.findIndex(row=>row.some(x=>/^(?:交易|收支|实付|支付|订单|消费)?金额(?:\(元\)|元)?$|^amount$/i.test(x)))
 if(i<0)return
 const header=rows[i]
 const index=re=>header.findIndex(x=>re.test(x))
 const keys={at:index(/交易时间|创建时间|付款时间|交易日期|^日期|^时间|^at$|^date/i),note:index(/^商品$|商品说明|项目|说明|摘要|备注内容|^名称$|^note$|^description$/i),merchant:index(/交易对方|对方名称|商户|备注|^merchant/i),amount:index(/^(?:交易|收支|实付|支付|订单|消费)?金额(?:\(元\)|元)?$|^amount$/i),kind:index(/收\/?支|收入支出|^方向$|^类型$|^kind$|^type$/i),status:index(/交易状态|当前状态/),label:index(/^分类$|^label$/i)}
 return rows.slice(i+1).map(row=>Object.fromEntries(Object.entries(keys).map(([k,n])=>[k,row[n]||''])))
}
const kindOf=t=>/^(?:in|income|收入|收款|入账|转入|\+)$/i.test(t)?'in':/^(?:out|expense|支出|付款|转出|消费|-)$/i.test(t)?'out':''
// Only unambiguous addition and unit-price times quantity are supported.
// Work in integer cents without evaluating arbitrary expressions.
function expression(line){
 if(line.length>240||!/[+*×xX]/.test(line))return
 const start=line.search(/\d/)
 if(start<=0)return
 const name=line.slice(0,start).trim()
 if(!/[\p{L}]/u.test(name)||/[-+÷=/*×.(]$/.test(name))return
 const text=line.slice(start).replace(/元\s*$/,'').trim()
 if(!/^[0-9. +*×xX\t]+$/.test(text)||!/[+*×xX]/.test(text))return
 let sum=0
 try{
  for(const part of text.split('+')){
   const factors=part.split(/[*×xX]/).map(x=>x.trim())
   if(factors.length>2)return
   if(factors.length===1)sum+=B.cents(factors[0])
   else{
    if(!/^\d{1,5}$/.test(factors[1]))factors.reverse()
    if(!/^\d{1,5}$/.test(factors[1]))return
    sum+=B.cents(factors[0])*Number(factors[1])
   }
   if(!Number.isSafeInteger(sum)||sum>=1e12)return
  }
  return {line:name+' '+B.decimal(sum),text}
 }catch{return}
}
function candidate(raw,source,now,force,known,header){
 let inferredDate,missingDay=false,clock,groupDate=false
 let note,amount,kind,label,at,second,why=[],blocked=false,formatted=typeof raw==='object'
 const clean=x=>asText(x).replace(/(?<=\d),(?=\d{3}(?:\D|$))/g,'')
 if(!formatted&&String(raw).length>4096){
  const kind=force||'out'
  return {note:asText(raw).slice(0,180),amount:'',kind,label:kind==='in'?'其他收入':'待分类',at:'',source,
   selected:false,learn:false,blocked:true,noModel:true,why:['单条文字超过 4,096 字符，仅展示开头。请按笔拆行后重试']}
 }
 if(formatted){
  const time=asText(raw.at??raw.date??raw['日期']??raw['交易时间'])
  const dt=parseDate(time.replace(/^(\d{1,2})\.(\d{1,2})(?=$|[ T])/,'$1/$2'),now)
  at=dt.at;second=dt.second
  if(!dt.hasDate){why.push('日期缺失，暂用今天');blocked=true}
  else if(!dt.hasTime)why.push('时间缺失，暂用 12:00')
  note=[raw.note,raw.description,raw['说明'],raw['商品'],raw.merchant,raw['交易对方']].map(asText).find(s=>s&&s!=='/')||''
  amount=clean(raw.amount??raw['金额']).replace(/^(?:¥|人民币)\s*|元$/g,'')
  const direction=asText(raw.kind||raw.type||raw['收支']||raw['收/支'])
  kind=kindOf(direction)
  if(direction&&!kind||/关闭|失败|已撤销|已全额退款|已取消/.test(asText(raw.status))){why.push('非正常收支，默认跳过');blocked=true}
  label=asText(raw.label||raw['分类'])
 }else{
  const dt=parseDate(clean(raw),now)
  at=dt.at;second=dt.second
  if(!dt.hasDate&&header?.md){
   const suffix=header.md+'T'+(dt.hasTime?dt.at.slice(11,16):'12:00')
   at=(header.year||Number(now.slice(0,4))+(header.offset||0))+suffix
   if(!header.year)inferredDate=suffix
   groupDate=true
   if(!dt.hasTime)second=0
   why.push((header.period?header.period+(header.year?' · 按学期推定年份':' · 按缺省年份'):'沿用日期行')+(dt.hasTime?'':'，时间暂用 12:00'))
  }else if(!dt.hasDate&&header?.period){
   at='';missingDay=true
   if(dt.hasTime)clock=dt.at.slice(11,16)
   why.push(header.period+' · 只写了时段，请补填日期')
  }else if(!dt.hasDate&&source!=='手动输入')why.push('未写日期，暂用今天')
  if(/(?:[-−]\s*[￥¥]|[￥¥]\s*[-−]|[（(]\s*[￥¥]?\d+(?:\.\d+)?[）)])/.test(dt.line)){why.push('可能包含负数，需核实金额');blocked=true}
  if(dt.hasDate&&!dt.hasTime)why.push('时间未写，暂用 12:00')
  const calculated=expression(dt.line)
  if(calculated){
   dt.line=calculated.line
   why.push('按算式 '+calculated.text+' 计算，请核对')
  }
  const tokens=[...dt.line.matchAll(/(?:[+-]\s*)?(?:¥\s*)?(?:\d+(?:\.\d+)?|\.\d+)\s*(?:元|块钱?|人民币)?/gu)]
  const marked=tokens.filter(m=>/[¥元块]|人民币/.test(m[0]))
  const m=marked.length===1?marked[0]:tokens.at(-1)
  amount=m?m[0].replace(/[¥元块钱人民币\s]/g,''):''
  note=m?(dt.line.slice(0,m.index)+' '+dt.line.slice(m.index+m[0].length)).trim():dt.line
  if(tokens.length>1&&marked.length!==1){why.push('存在多个数字，请拆分或核实');blocked=true}
  if(/订单号|单号|合计|总计|余额|交易关闭|失败|不计收支|退款成功.*支出/.test(dt.line)){why.push('可能是汇总或非流水，默认跳过');blocked=true}
  if(/美元|美金|港币|欧元|\$|€|USD|HKD|EUR/i.test(dt.line)){why.push('外币请先换算为人民币');blocked=true}
  if(/[-−]\s*[￥¥]/.test(dt.line)&&!amount.startsWith('-'))amount='-'+amount
  if(amount.startsWith('+')){if(tokens.length===1)kind='in';amount=amount.slice(1)}
  if(/^(支出|消费|付款|支付|收入|收款|入账|转入)/.test(note))kind=kindOf(note.slice(0,2))||'out'
  note=note.replace(/^(记一笔|帮我记|记账|支出|消费|收入|付款|支付|花了|收款|入账|转入)[\s,:]*/,'').replace(/(?:花了?|付了?|消费|支付|支出|收入|[:;,])\s*$/,'').trim()||note
 }
 if(second>59){why.push('秒数无效，请核对时间');second=0;blocked=true}
 if(at&&!B.valid(at)){why.push('日期无效');at='';if(!inferredDate)blocked=true}
 if(!note){why.push('说明缺失');blocked=true}
 if(note.length>180){why.push('说明已截短，请核对');note=note.slice(0,180);blocked=true}
 if(amount.startsWith('.'))amount='0'+amount
 try{B.cents(amount)}catch{why.push(!amount?'未找到金额':amount.startsWith('-')?'负数无法入账，请核实方向并手填非负金额':'金额格式有误');blocked=true}
 const auto=B.classify(note,force||kind,known)
 kind=auto.kind
 if(B.cat(label)?.kind===kind)why.push('使用原始分类')
 else {label=auto.label;why.push(auto.why)}
 const row={note,amount,kind,label,at,second,why,source,selected:!blocked&&!!at,learn:false}
 if(blocked)row.blocked=true
 if(inferredDate){row.inferredDate=inferredDate;row.yearOffset=header.offset||0}
 if(header?.period)row.period=header.period
 if(missingDay){row.missingDay=true;if(clock)row.clock=clock}
 if(groupDate)row.groupDate=true
 return row
}
// A date must either occupy the entire line, or precede an item and its
// own amount. A decimal after an item is always handled by candidate().
function heading(s){
 if(s.length>40)return
 const m=/^(?:(\d{4})[年./-])?(\d{1,2})[月./-](\d{1,2})日?\s*:?$/.exec(asText(s))
 if(!m||+m[2]<1||+m[2]>12||+m[3]<1||+m[3]>31)return
 return {year:m[1],md:'-'+B.pad(m[2])+'-'+B.pad(m[3]),month:+m[2]}
}
// Recognize academic headings without making up dates for an undated item.
// A year anchor must come from the source, not from a guessed graduation year.
function term(s,last){
 if(s.length>70)return
 const m=/^([大研])([一二三四五六1-6])(?:年级)?\s*(上|下|寒假|暑假)(?:学期)?\s*(?:[(:]?\s*((?:19|20|21)\d\d)[./年-](\d{1,2})(?:月)?\s*[-~至—–]\s*((?:19|20|21)\d\d)[./年-](\d{1,2})月?\s*\)?)?$/.exec(asText(s))
 if(!m)return
 const grade=Number(m[2])||'一二三四五六'.indexOf(m[2])+1
 const name=m[1]+m[2]+m[3]
 let start
 if(m[4])start=+m[4]-(+m[5]<8?1:0)
 else if(last?.start&&last.level===m[1]&&grade>=last.grade)start=last.start+grade-last.grade
 else if(last?.start&&last.level==='大'&&m[1]==='研'&&grade===1)start=last.start+1
 return {level:m[1],grade,phase:m[3],start,name}
}
function lineContext(){
 let period,year,month,header,offset=0
 return s=>{
  const normalized=asText(s)
  const next=term(normalized,period)
  if(next){period=next;header=null;year=month=undefined;offset=0;return null}
  if(/^(?:19|20|21)\d\d年\s*:?$/.test(normalized)){
   year=+normalized.slice(0,4);header=month=period=undefined;offset=0;return null
  }
  let current=heading(normalized),line=s
  if(!current){
   const inline=/^((?:\d{4}[年./-])?\d{1,2}[月./-]\d{1,2}日?)(?:\s*[:、]\s*|\s+|(?=[\p{Script=Han}]))([^\d.+\-*/×元块¥￥][\s\S]*\d[\s\S]*)$/u.exec(normalized)
   if(inline&&heading(inline[1])){current=heading(inline[1]);line=inline[2]}
  }
  if(current){
   if(current.year){year=+current.year;offset=0}
   else if(!period?.start&&month>=7&&current.month<=3){if(year)year++;else offset++}
   month=current.month
   const inferred=period?.start&&period.start+(period.phase==='上'&&month>=7?0:1)
   header={...current,year:year||inferred,period:period?.name,offset}
   if(line===s)return null
  }
  return {line,header:header||(period?{period:period.name}:year?{period:year+'年'}:null)}
 }
}
function parse(text,source='手动输入',now=B.stamp(),force='',known=[],max=I.rows){
 text=String(text).replace(/\r\n?/g,'\n').trim()
 if(!text)throw Error('没有可读取的文字，扫描件请先识别文字')
 if(text.length>3000000)throw Error('文字超过 300 万字符，请拆分')
 let entries
 if(/\.json$/i.test(source)||/^\s*\[\s*\{/.test(text)){
  let obj
  try{obj=JSON.parse(text)}catch{throw Error('JSON 格式错误')}
  entries=Array.isArray(obj)?obj:obj.transactions||obj.rows||[obj]
  if(!Array.isArray(entries))throw Error('需要流水数组')
 }else if(/[\t,]/.test(text)&&/金额|amount/i.test(text))entries=fromTable(text,text.includes('\t')?'\t':',')
 const index=known instanceof Map?known:B.learned(known)
 if(entries){
  if(entries.length>max)throw I.rowError()
  return entries.map(r=>candidate(r??'',source,now,force,index))
 }
 const lines=text.split(/\n+/).map(s=>s.trim()).filter(Boolean)
 const rows=[]
 const context=lineContext()
 for(let i=0;i<lines.length;i++){
  const content=lines.length===1&&heading(lines[i])?{line:lines[i]}:context(lines[i])
  if(!content)continue
  const {line,header}=content
  for(const part of line.split(/[;；]+|[，、,](?!\d{3}(?:\D|$))(?=[^;；，、,]*\d)/)){
   const raw=part.trim()
   if(!raw)continue
   if(rows.length>=max)throw I.rowError()
   rows.push(candidate(raw,source,now,force,index,header))
  }
 }
 return rows
}
module.exports={parse,mark,parseDate,table}
