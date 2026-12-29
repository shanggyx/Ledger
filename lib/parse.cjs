'use strict'
const B=require('../ui/core.js')
const I=require('../ui/input-limits.js')
const {mark}=require('../ui/batch.js')
const asText=x=>String(x??'').normalize('NFKC').replace(/\uFEFF/g,'').replace(/−/g,'-').trim()
const {parseDate,assign,neighbors}=require('./dates.cjs')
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
 const hour=index(/^(?:时刻|时间|time)$/i)
 const day=index(/^(?:交易)?日期|^date$/i)
 if(hour>=0&&day>=0)keys.at=day
 return rows.slice(i+1).map(row=>{
  const data=Object.fromEntries(Object.entries(keys).map(([k,n])=>[k,row[n]||'']))
  if(hour!==keys.at&&row[hour])data.at+=' '+row[hour]
  return data
 })
}
const kindOf=t=>/^(?:in|income|收入|收款|入账|转入|\+)$/i.test(t)?'in':/^(?:out|expense|支出|付款|转出|消费|-)$/i.test(t)?'out':''
const MathInput=require('../ui/calculation.js')
// Only the terminal price of one named transaction is arithmetic. Isolate it
// before date parsing, so dates and clocks cannot become operands or vice versa.
function expression(line){
 if(!/[×*+÷xX=]/.test(line))return
 line=line.replace(/[。!！]$/,'').trimEnd()
 let pos=line.length
 while(pos&&/[\d.¥元块钱人民币×*+÷xX=()/\s-]/.test(line[pos-1]))pos--
 // A final "x" in a merchant name and a trailing 元 in the description belong
 // to the description, unless the unit follows a price.
 while(pos<line.length&&/[元块钱人民币xX\s]/.test(line[pos]))pos++
 const name=line.slice(0,pos).trim(),suffix=line.slice(pos)
 if(!/[\p{L}]/u.test(name)||!/[\d]/.test(suffix)||/[-+×*÷/.(]$/.test(name))return
 // Lone slashes and dashes in prose may be dates or ranges. Require an
 // explicit "=" or another arithmetic operator for these cases.
 if(!/[\d)]\s*(?:元|块钱?|人民币)?\s*[-+*×÷xX/]/.test(suffix))return
 if(!/[+*×÷xX]/.test(suffix)&&!(/^=/.test(suffix)&&/[-/]/.test(suffix)))return
 if(/^\+\s*¥?\s*(?:\d+(?:\.\d+)?|\.\d+)\s*(?:元|块钱?|人民币)?$/.test(suffix))return
 if(/^\(\s*\d+(?:\.\d+)?\s*\)$/.test(suffix))return
 try{
  const calc=MathInput.read(suffix)
  if(calc.formula)return {name,calc}
 }catch(e){return {name,issue:e.message}}
}
function candidate(raw,source,now,force,known,header){
 let dt,note,amount,kind,label,calculation,calculationIssue,mixedAmounts=false,why=[],blocked=false,formatted=typeof raw==='object'
 const clean=x=>asText(x).replace(/(?<=\d),(?=\d{3}(?:\D|$))/g,'')
 if(!formatted&&String(raw).length>4096){
  const kind=force||'out'
  return {note:asText(raw).slice(0,180),amount:'',kind,label:kind==='in'?'其他收入':'待分类',at:'',source,
   selected:false,learn:false,blocked:true,noModel:true,why:['单条文字超过 4,096 字符，仅展示开头。请按笔拆行后重试']}
 }
 if(formatted){
  const time=[asText(raw.at??raw.date??raw['日期']??raw['交易时间']),asText(raw.time??raw['时间'])].filter(Boolean).join(' ')
  dt=parseDate(time.replace(/^(\d{1,2})\.(\d{1,2})(?=$|[ T])/,'$1/$2'),now)
  if(/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/i.test(time)&&!dt.bad){
   const local=new Date(time)
   if(!isNaN(+local))dt=parseDate(B.precise(local),now)
  }
  if(dt.line&&!dt.unknown&&!/^(?:-|—|\/|无|null|未知|N\/A)$/i.test(dt.line))dt.bad=true
  note=[raw.note,raw.description,raw['说明'],raw['商品'],raw.merchant,raw['交易对方']].map(asText).find(s=>s&&s!=='/')||''
  if(!dt.hasDate&&!dt.bad&&!dt.unknown&&/^(?:前天|昨天|昨日|今天|今日|昨晚|今早|今晚|上个?月|上周|上星期|上个星期|上礼拜|上个礼拜|这周|本周|[一二两三四五六七八九十\d]{1,3}天前|(?:19|20|21)\d\d[年/.~-]\d)/.test(note)){
   const clue=parseDate(note,now)
   if(clue.hasDate&&!clue.bad&&clue.line){
    if(dt.clock||dt.slot)Object.assign(clue,{clock:dt.clock,second:dt.second,slot:dt.slot,hasTime:dt.hasTime})
    dt=clue;note=clue.line
   }
  }
  amount=clean(raw.amount??raw['金额']).replace(/^(?:¥|人民币)\s*|元$/g,'')
  if(MathInput.candidate(amount)&&!/^\+?\d+(?:\.\d+)?$/.test(amount)){
   try{calculation=MathInput.read(amount);amount=calculation.amount}
   catch(e){calculationIssue=e.message;amount=''}
  }
  const direction=asText(raw.kind||raw.type||raw['收支']||raw['收/支'])
  kind=kindOf(direction)
  if(direction&&!kind||/关闭|失败|已撤销|已全额退款|已取消/.test(asText(raw.status))){why.push('非正常收支，默认跳过');blocked=true}
  label=asText(raw.label||raw['分类'])
 }else{
  const content=clean(raw),math=expression(content)
  dt=parseDate(math?math.name:content,now,header)
  if(math){
   note=dt.line
   mixedAmounts=/\d/.test(note)
   calculation=math.calc
   calculationIssue=math.issue
   amount=calculation?.amount||''
  }else{
   if(/(?:[-−]\s*[￥¥]|[￥¥]\s*[-−]|[（(]\s*[￥¥]?\d+(?:\.\d+)?[）)])/.test(dt.line)){why.push('可能包含负数，需核实金额');blocked=true}
   const tokens=[...dt.line.matchAll(/(?:[+-]\s*)?(?:¥\s*)?(?:\d+(?:\.\d+)?|\.\d+)\s*(?:元|块钱?|人民币)?/gu)]
   const marked=tokens.filter(m=>/[¥元块]|人民币/.test(m[0]))
   const m=marked.length===1?marked[0]:tokens.at(-1)
   amount=m?m[0].replace(/[¥元块钱人民币\s]/g,''):''
   note=m?(dt.line.slice(0,m.index)+' '+dt.line.slice(m.index+m[0].length)).trim():dt.line
   if(amount.startsWith('+')){if(tokens.length===1)kind='in';amount=amount.slice(1)}
   mixedAmounts=tokens.length>1&&/\d\s*(?:元|块钱?|人民币)?\s*[+×*÷]/.test(dt.line)
   if(!mixedAmounts&&tokens.length>1&&marked.length!==1){why.push('存在多个数字，请拆分或核实');blocked=true}
  }
  if(/订单号|单号|合计|总计|余额|交易关闭|失败|不计收支|退款成功.*支出/.test(dt.line)){why.push('可能是汇总或非流水，默认跳过');blocked=true}
  if(/美元|美金|港币|欧元|\$|€|USD|HKD|EUR/i.test(dt.line)){why.push('外币请先换算为人民币');blocked=true}
  if(/[-−]\s*[￥¥]/.test(dt.line)&&!amount.startsWith('-'))amount='-'+amount
  if(/^(支出|消费|付款|支付|收入|收款|入账|转入)/.test(note))kind=kindOf(note.slice(0,2))||'out'
  note=note.replace(/^(记一笔|帮我记|记账|支出|消费|收入|付款|支付|花了|收款|入账|转入)[\s,:]*/,'').replace(/(?:花了?|付了?|消费|支付|支出|收入|[:;,])\s*$/,'').trim()||note
 }
 if(mixedAmounts){
  why.push('同一行还含其他数字，请拆分或确认实际金额')
  blocked=true
 }
 if(calculation)why.push(MathInput.describe(calculation))
 if(calculationIssue){why.push(calculationIssue);blocked=true}
 if(!note){why.push('说明缺失');blocked=true}
 if(note.length>180){why.push('说明已截短，请核对');note=note.slice(0,180);blocked=true}
 if(amount.startsWith('.'))amount='0'+amount
 try{B.cents(amount)}catch{why.push(!amount?'未找到金额':amount.startsWith('-')?'负数无法入账，请核实方向并手填非负金额':'金额格式有误');blocked=true}
 const auto=B.classify(note,force||kind,known)
 kind=auto.kind
 if(B.cat(label)?.kind===kind)why.push('使用原始分类')
 else {label=auto.label;why.push(auto.why)}
 const row={note,amount,kind,label,at:'',why,source,selected:false,learn:false}
 if(mixedAmounts)row.mixedAmounts=true
 if(calculation)row.formula=calculation.formula
 if(calculationIssue)row.formulaIssue=calculationIssue
 if(blocked)row.blocked=true
 assign(row,dt,header)
 row.selected=!row.blocked&&!!row.at
 return row
}
// A date must either occupy the entire line, or precede an item and its
// own amount. A decimal after an item is always handled by candidate().
function heading(s){
 if(s.length>40)return
 const m=/^(?:(\d{4})[年./-])?(\d{1,2})[月./-](\d{1,2})(?:日|号)?\s*:?$/.exec(asText(s))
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
 let proposal
 if(m[4]){
  const a=m[4]+'-'+B.pad(m[5])+'-01',b=m[6]+'-'+B.pad(m[7])+'-01'
  if(B.Time.day(a)&&B.Time.day(b)&&a<=b)proposal=[a,B.Time.monthEnd(b),name+'标注的范围']
 }
 const seasons=last?.seasons||{}
 if(proposal&&start)seasons[m[3]]=[...proposal.slice(0,2).map(s=>[+s.slice(0,4)-start,s.slice(4,7)]),name]
 else if(start&&seasons[m[3]]){
  const [a,b,source]=seasons[m[3]],first=(start+a[0])+a[1]+'-01',lastMonth=(start+b[0])+b[1]
  if(B.Time.day(first)&&B.Time.day(lastMonth+'-01'))proposal=[first,B.Time.monthEnd(lastMonth),'参考'+source+'的月份']
 }
 return {level:m[1],grade,phase:m[3],start,name,proposal,seasons}
}
function lineContext(now){
 let period,year,month,header,offset=0,block=0
 return s=>{
  let normalized=asText(s)
  // A bare day number is usable only inside an anchored month.
  const monthAnchor=header?.from||(!header&&year&&month?year+'-'+B.pad(month)+'-01':'')
  if(monthAnchor&&!header?.invalid&&(!header?.to||header.to.slice(0,7)===monthAnchor.slice(0,7))){
   normalized=normalized.replace(/^(\d{1,2})(?:号|日)(?!线|店|楼|房|车)/,(_,d)=>monthAnchor.slice(0,8)+B.pad(d))
   s=normalized
  }
  const next=term(normalized,period)
  if(next){block++;period=next;header=null;year=month=undefined;offset=0;return null}
  if(/^(?:19|20|21)\d\d年\s*:?$/.test(normalized)){
   block++;year=+normalized.slice(0,4);header=month=period=undefined;offset=0;return null
  }
  let current=heading(normalized),line=s
  if(!current){
   const inline=/^((?:\d{4}[年./-])?\d{1,2}[月./-]\d{1,2}(?:日|号)?)(?:\s*[:、,]\s*|\s+|(?=[\p{Script=Han}]))([^\d.+\-*/×元块¥￥][\s\S]*\d[\s\S]*)$/u.exec(normalized)
   if(inline&&heading(inline[1])){current=heading(inline[1]);line=inline[2]}
  }
  if(current){
   if(current.year){year=+current.year;offset=0}
   else if(!period?.start&&month>=7&&current.month<=3){if(year)year++;else offset++}
   month=current.month
   const inferred=period?.start&&period.start+(period.phase==='上'&&month>=7?0:1)
   const base=year||inferred,from=(base||(+now.slice(0,4)+offset))+current.md
   const reason=period?.name&&inferred&&!year?period.name+' · 按学期推定年份':base?'沿用日期行':'沿用日期行 · 年份可调整'
   const value={...current,year:base,from,reason,period:period?.name,offset,invalid:!!base&&!B.Time.day(from)}
   if(line===s){header=value;block++;return null}
   header=null
   return {line,header:value,block}
  }
  // Relative dates and month labels may head a section. A single inline
  // date applies to the rest of that line without leaking into a new item.
  if(normalized.length<=48&&/年|月|昨|今|前|周|星期|礼拜|^\d{4}-\d/.test(normalized)){
   const date=parseDate(normalized.replace(/:$/,''),now,header||{year})
   if(!date.line&&!date.clock&&!date.slot&&(date.hasDate||date.bad)){
    block++
    if(!date.bad){year=+date.from.slice(0,4);month=+date.from.slice(5,7);offset=0}
    header={year:+date.from.slice(0,4),from:date.from,to:date.to,reason:date.reason||'沿用日期行',invalid:date.bad}
    return null
   }
  }
  if(header&&normalized.length<=4096){
   const first=normalized.split(/[;；，、,]/,1)[0]
   if(parseDate(first,now,header).hasDate)header=null
  }
  const context=period?{period:period.name,proposal:period.proposal}:year?{year,period:year+'年',proposal:[year+'-01-01',year+'-12-31','原文中的年份']}:null
  return {line,header:header||context,block}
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
  return neighbors(entries.map(r=>candidate(r??'',source,now,force,index)),source)
 }
 const lines=text.split(/\n+/).map(s=>s.trim()).filter(Boolean)
 const rows=[]
 const context=lineContext(now)
 for(let i=0;i<lines.length;i++){
  const content=lines.length===1&&heading(lines[i])?{line:lines[i]}:context(lines[i])
  if(!content)continue
  let {line,header,block}=content
  for(const part of line.split(/[;；]+|[，、,](?!\d{3}(?:\D|$))(?=[^;；，、,]*\d)/)){
   const raw=part.trim()
   if(!raw)continue
   if(rows.length>=max)throw I.rowError()
   const r=candidate(raw,source,now,force,index,header)
   r.block=block
   rows.push(r)
   if(r.at&&!r.groupDate)header={from:r.at.slice(0,10),to:r.timing?.end,reason:'沿用同一行的日期'}
   else if(r.badDate)header={invalid:true}
  }
 }
 return neighbors(rows,source)
}
module.exports={parse,mark,parseDate,table}
