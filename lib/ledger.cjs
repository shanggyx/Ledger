'use strict'
const B=require('../ui/core.js')
const Operations=require('./operation-history.cjs')
const InputLimits=require('../ui/input-limits.js')
const {randomUUID,randomBytes,scryptSync,timingSafeEqual}=require('node:crypto')
const blank=()=>({rows:[],limits:{},history:[],revision:0,reports:[],ack:'',prefs:{time:'21:00',remind:true,frequency:'week',autoAI:false,provider:'local',verify:'password',automatic:true}})
const text=(s,n)=>typeof s==='string'?s.trim().slice(0,n):''
const allowedLimits=new Set(B.categories.filter(c=>c.kind==='out').flatMap(c=>[c.label,c.group]))
function entry(args,old){
 const {at,kind,label}=args,amount=B.cents(args.amount)
 if(!B.valid(at))throw Error('请填写有效日期时间（1900 至 2199 年）')
 if(!B.cat(label)||B.cat(label).kind!==kind)throw Error('收支分类不匹配')
 const note=text(args.note,180)
 if(!note||args.note.trim().length>180)throw Error('请填写 1 到 180 字的说明')
 const now=new Date()
 const timing=B.Time.normalize(at,Object.hasOwn(args,'timing')?args.timing:old?.at===at?old.timing:undefined)
 const second=timing&&timing.slot!=='exact'?0:old?.at===at?(old.second??0):args.second??(at===B.stamp(now)?now.getSeconds():0)
 if(!Number.isInteger(second)||second<0||second>59)throw Error('秒数必须在 0 至 59 之间')
 return {id:old?.id||randomUUID(),at,second,...(timing?{timing}:{}),kind,label,amount,note,learn:!!args.learn,source:old?.source||text(args.source,90)||'手动输入'}
}
function guardRequired(book,action,p){
 if(action==='historyApply')return Operations.preview(book,p).protected
 if(action==='remove')return true
 if(action==='edit'){
  const before=book.rows.find(r=>r.id===p.id)
  return !before||before.amount!==B.cents(p.amount)||before.kind!==p.kind
 }
 if(action==='undo')return !!book.history.at(-1)?.protected
 return false
}
function apply(book,action,p){
 book=Operations.migrate(book)
 const next={...book,history:[...book.history],revision:book.revision+1}
 if(p.revision!==book.revision)throw Error('账本已经更新，请重新核对')
 let affected=[],change={protected:guardRequired(book,action,p)},alerts=[]
 let original=['remove','edit'].includes(action)?book.rows.find(r=>r.id===p.id):null
 if(action==='add'){
  if(!Array.isArray(p.items)||!p.items.length)throw Error('请至少选择一笔有效流水')
  if(p.items.length>InputLimits.rows)throw InputLimits.rowError()
  affected=p.items.map(r=>entry(r))
  change.title='新增 '+affected.length+' 笔'
  change.ids=affected.map(r=>r.id)
  next.rows=[...affected,...book.rows]
 }else if(action==='remove'||action==='edit'){
  if(!original)throw Error('流水不存在，请刷新')
  change.old=original;change.index=book.rows.indexOf(original)
  next.rows=book.rows.filter(r=>r.id!==p.id)
  if(action==='edit'){
   affected=[entry(p,original)]
   if(!Operations.diff(original,affected[0]).length)return {next:book,alerts:[],unchanged:true}
   next.rows.unshift(...affected)
  }
  change.title=(action==='edit'?'修改':'删除')+'「'+original.note.slice(0,18)+'」'
  Operations.record(next,change,action,original,affected[0]||null)
 }else if(action==='historyApply'){
  if(p.confirmed!==true)throw Error('请先确认这次更改')
  const plan=Operations.preview(book,p),{before,after}=plan
  original=before
  affected=[after]
  next.rows=book.rows.slice()
  if(before){
   change.old=before;change.index=book.rows.indexOf(before)
   next.rows[change.index]=after
  }else{
   change.index=Math.min(plan.index??0,next.rows.length)
   next.rows.splice(change.index,0,after)
   change.ids=[after.id];change.amount=after.amount
  }
  change.title=(before?'撤回修改':'恢复流水')+'「'+after.note.slice(0,18)+'」'
  Operations.record(next,change,plan.action,before||null,after,p.eventId)
 }else if(action==='limits'){
  // One save may include several edited tabs. Validate the entire request
  // before returning a new book, and keep the old monthly undo format.
  const updates=p.periods===undefined?{[p.unit??'month']:p.limits}:p.periods
  if(!updates||typeof updates!=='object'||Array.isArray(updates)||!Object.keys(updates).length)throw Error('请选择要保存的预算周期')
  const units=Object.keys(updates)
  for(const unit of units){
   if(!Object.hasOwn(B.budgetUnits,unit))throw Error('未知预算周期')
   const values=updates[unit],limits={}
   if(!values||typeof values!=='object'||Array.isArray(values))throw Error('预算内容无效')
   for(const [key,v] of Object.entries(values)){
    if(!allowedLimits.has(key))throw Error('未知预算分类')
    if(v!==''){
     try{limits[key]=B.cents(v)}catch(e){throw Error(B.budgetUnits[unit]+'预算 · '+key+' · '+e.message)}
    }
   }
   if(unit==='month'){
    change.limits=book.limits;next.limits=limits
   }else{
    change.periodLimits=book.periodLimits||{}
    next.periodLimits={...next.periodLimits,[unit]:limits}
   }
  }
  change.title='调整'+units.map(u=>B.budgetUnits[u]).join('、')+'预算'
  change.budgetUnits=units
  alerts=B.currentOver(next,B.stamp(),units).map(x=>(x.unit==='month'&&units.length===1?'':B.budgetUnits[x.unit]+'预算 · ')+x.label+' 超出 '+B.money(x.used-x.limit))
 }else if(action==='undo'){
  change=next.history.pop()
  if(!change)throw Error('暂无可撤回操作')
  if(change.limits)next.limits=change.limits
  if(change.periodLimits)next.periodLimits=change.periodLimits
  if(change.ids){const ids=new Set(change.ids);next.rows=book.rows.filter(r=>!ids.has(r.id))}
  if(change.old){
   original=book.rows.find(r=>r.id===change.old.id)
   next.rows=book.rows.filter(r=>r.id!==change.old.id)
   next.rows.splice(change.index,0,change.old)
   const old=change.old
   // A reversal can reintroduce an expense into a different budget window.
   if(old.kind==='out'&&(!original||original.kind!=='out'||old.amount>original.amount||
    old.label!==original.label||B.Time.start(old)!==B.Time.start(original)||B.Time.end(old)!==B.Time.end(original)))affected=[old]
  }
  if(change.eventId){
   const before=change.old?original:book.rows.find(r=>r.id===change.ids[0])
   Operations.record(next,change,'undo',before||null,change.old||null,change.eventId)
  }
 }else throw Error('未知操作')
 if(action!=='undo')next.history=[...next.history.slice(-99),change]
 B.stats(next.rows)
 if(affected.length)alerts=B.warnings(next.rows,next.limits,affected,next.periodLimits)
 // All views are computed from source rows. Discard stale analyses for affected intervals.
 if(next.rows!==book.rows){
  const touched=affected.concat(original||[],change.old||[])
  if(action==='undo'&&change.ids){const ids=new Set(change.ids);for(const row of book.rows)if(ids.has(row.id))touched.push(row)}
  const relevant=rep=>touched.some(r=>(B.inside(r,rep.span)||B.Time.overlap(r,rep.span))&&(rep.mode==='both'||rep.mode===r.kind))
  next.reports=book.reports.filter(rep=>!relevant(rep))
  if(action==='undo'){
   for(const {rep,index} of change.previous||[])next.reports.splice(index,0,rep)
   next.reports=next.reports.slice(0,80)
  }else change.previous=book.reports.flatMap((rep,index)=>relevant(rep)?[{rep,index}]:[])
 }
 return {next,alerts,title:change.title}
}
// Older accounts could choose different services for summaries and classification.
// Until they save the joint choice, never send descriptions to a new recipient.
function activePreferences(stored,gptReady=false){
 const {intake,choseReportModel,...prefs}=stored
 if(!prefs.modelSelected&&!choseReportModel&&prefs.provider==='local'&&intake!=='local'&&gptReady)prefs.provider='gpt-api'
 const needsModelSave=!prefs.modelSelected&&prefs.provider!=='local'&&(prefs.provider!=='gpt-api'||intake==='local')
 return {...prefs,needsModelSave}
}
function selectModel(old,provider){
 if(provider!=='local'&&!require('./assist-clients.cjs').ids.includes(provider))throw Error('未知模型')
 const {intake,choseReportModel,...prefs}=old
 return {...prefs,modelSelected:true,provider,autoAI:provider!=='local'&&provider===old.provider&&!!old.autoAI}
}
function classificationService(prefs,requested){
 if(!requested||requested==='local')return 'local'
 if(prefs.needsModelSave||requested!==prefs.provider)throw Error('模型选择已改变，请重新提交')
 return prefs.provider
}
function preferences(old,p,gptReady=false){
 if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(p.time)||!['off','day','week','month'].includes(p.frequency))throw Error('请检查提醒时间和总结频率')
 const {provider}=activePreferences(old,gptReady)
 return {...old,provider,time:p.time,frequency:p.frequency,remind:!!p.remind,autoAI:!!p.autoAI&&provider!=='local',automatic:!!p.automatic}
}
const pinKey=(s,salt)=>scryptSync(String(s),salt,32,{N:32768,r:8,p:2,maxmem:64*1024*1024})
function setGuard(book,p){
 if(!['password','pin','repeat'].includes(p.verify))throw Error('请选择验证方式')
 const next={...book,prefs:{...book.prefs,verify:p.verify},pin:null}
 if(p.verify==='pin'){
  if(!/^\d{6,12}$/.test(p.pin)||/^(\d)\1+$|^123456|^654321/.test(p.pin))throw Error('请输入 6 至 12 位不易猜测的数字')
  const salt=randomBytes(16).toString('hex')
  next.pin={salt,key:pinKey(p.pin,salt).toString('hex')}
 }
 return next
}
async function verify(accounts,book,p,action){
 if(Date.now()<accounts.retryAt)throw Error('尝试次数过多，请稍后再试')
 const mode=action==='guard'?'password':book.prefs.verify
 if(mode==='password'){
  const id=accounts.user.id
  const k=await accounts.check(p.proof,accounts.db.prepare('SELECT * FROM accounts WHERE id=?').get(id),accounts.vault(id))
  k.fill(0)
 }else if(mode==='pin'){
  if(!book.pin||!/^\d{6,12}$/.test(p.proof)||!timingSafeEqual(pinKey(p.proof,book.pin.salt),Buffer.from(book.pin.key,'hex')))accounts.wrong('独立数字码不正确')
 }else if(mode==='repeat'){
  const last=book.history.at(-1)
  const expected=action==='historyApply'?Operations.preview(book,p).after.amount:action==='undo'?(last?.old?.amount??last?.amount):action==='remove'?book.rows.find(r=>r.id===p.id)?.amount:B.cents(p.amount)
  if(B.cents(p.proof)!==expected)throw Error('两次金额不一致')
 }else throw Error('验证方式异常')
 accounts.attempts=accounts.retryAt=0
}
function expose({rows,limits,periodLimits={},history,prefs,revision,reports,ack}){
 const last=history.at(-1)
 return {rows,limits,periodLimits,revision,prefs,reports,ack,undo:last&&{title:last.title,budgetUnits:last.budgetUnits,protected:last.protected,amount:last.old?.amount??last.amount}}
}
function prepareReport(book,span,mode,auto=false){
 const {summary,missing,sections,days,covered}=B.report(book.rows,span,mode)
 return {id:randomUUID(),at:B.stamp(),span,mode,auto,summary,missing,sections,days,covered}
}
async function analyze(rep,provider,signal){
 const client=require('./assist-clients.cjs'),{executable,processRun}=require('./assist-runtime.cjs')
 const {span,mode,sections,missing,covered,days}=rep
 if(provider==='local'||!sections.some(s=>s.count))return rep
 const input={span,mode,days,covered,missing,sections:sections.map(({kind,total,count,detail,trend})=>({kind,total,count,detail,trend:trend.slice(-36)}))}
 const prompt='你是中文个人记账助手，只分析以下已核对的统计。金额单位为人民币分，请换算为元。out 表示支出，in 表示收入，both 表示两者和差额。只谈选中的范围。不要把无记录视为零，不推测原因。趋势中 ? 表示无法细分的大致时间，不把它归入具体时点。给出具体占比、集中时段和一条记账建议。不调用任何工具。仅返回 JSON 对象 {"summary":"最多 350 字中文"}。\n'+JSON.stringify(input)
 try{
  const result=await client.request(provider,prompt,signal,executable,processRun)
  let raw=result.text.trim().replace(/^\x60{3}(?:json)?\s*/,'').replace(/\x60{3}$/,'')
  if(raw.startsWith('{'))raw=JSON.parse(raw).summary
  if(typeof raw!=='string'||!raw.trim())throw Error('没有收到有效文字')
  return {...rep,ai:raw.trim().slice(0,3000),provider}
 }catch(e){
  const reason=e instanceof SyntaxError?'模型返回的格式不完整':text(e.message,150)
  return {...rep,missing:[...missing,'AI 总结未生成（'+reason+'），已保留本地统计。']}
 }
}
function due(book,now=B.stamp()){
 const {frequency,remind,time}=book.prefs,today=now.slice(0,10)
 const span=B.autoSpan(frequency,now)
 const needsSummary=span&&!book.reports.some(r=>r.auto&&r.span.join()===span.join())
 return {reminder:remind&&now.slice(11)>=time&&book.ack!==today&&!book.rows.some(r=>!B.Time.broad(r)&&r.at.startsWith(today)),span:needsSummary?span:null}
}
module.exports={Operations,blank,entry,apply,preferences,activePreferences,selectModel,classificationService,guardRequired,setGuard,verify,expose,prepareReport,analyze,due}
