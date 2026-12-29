'use strict'
function composer(){
 return `<section class="compose"><div class="chips"></div>
 <div id="composeEditor"></div>
 <input id="files" hidden type="file" multiple accept=".txt,.md,.doc,.docx,.pdf,.zip,.xlsx,.csv,.tsv,.json,.html,.htm,.log">
 <div class="flex">${btn('pick','添加附件','paperclip','attach')}<select id="force" aria-label="收支方向">${options([['','自动识别'],['out','支出'],['in','收入']],force)}</select>
 ${btn('manual','手动填写','square-pen')}${btn('examples','格式示例','book-open','','title="本地记账格式与示例"')}<span class="grow"></span>
 ${btn('preview','','arrow-up','send','title="核对并记账 Enter" aria-label="核对并记账"')}</div>
 <div class="sub" id="aiHint"></div>
 <div class="input-help"><span class="muted">Enter 核对　Shift + Enter 换行</span>${btn('inputCaps','<span id="chatUsage"></span><span id="fileUsage"></span>'+icon('sliders-horizontal'),'','','id="meter"')}</div><div role="status" id="composeIssue"></div><div class="resize" title="拖动调节高度，双击复位"></div></section>`
}
function attach(list){
 const next=files.slice(),limits=InputLimits.get(state.prefs)
 try{
  for(const file of list){
   if(next.some(f=>f.name===file.name&&f.size===file.size&&f.lastModified===file.lastModified))continue
   InputLimits.assertCount(next.length+1,limits)
   InputLimits.assertSize(file.size,0,limits)
   next.push(file)
  }
  InputLimits.assertBatch(currentDraft(),next,limits)
 }catch(e){toast(e.message+'。本次选择未加入，已保留原附件。');return}
 files=next;chips()
}
function chips(){
 if(!$('#input'))return
 $('.chips').innerHTML=files.map((f,i)=>btn('detach','<span class="clip">'+E(f.name)+'</span><small>'+dataSize(f.size)+'</small>'+icon('x'),'file-text','','data-id="'+i+'"')).join('')
 inputMeter();icons()
}
function wireInput(){
 const box=$('.compose'),limits=InputLimits.get(state.prefs)
 draftEditor=DraftEditor.mount($('#composeEditor'),{
  text:draft,limit:limits.chars,hint:'记下收支，例如「午饭 28，地铁 4，收到工资 8000」或粘贴账单链接',
  submit:()=>preview().catch(error),attach:list=>{box.classList.remove('drop');attach(list)},
  limitReached:()=>toast('聊天框最多 '+numberLabel(limits.chars)+' 个字符，原输入已保留。'),
  onChange:stats=>{inputMeter(stats);saveSoon()},onSettled:saveSoon
 })
 chips();intakeHint()
 $('#files').onchange=e=>{attach(e.target.files);e.target.value=''}
 box.ondragover=e=>{e.preventDefault();box.classList.add('drop')}
 box.ondragleave=()=>box.classList.remove('drop')
 box.ondrop=e=>{e.preventDefault();box.classList.remove('drop');attach(e.dataTransfer.files)}
 sizeControl($('.resize'),'compose',48,270,48,true)
}
function sizeControl(el,key,low,high,def,vertical=false){
 const apply=n=>document.documentElement.style.setProperty('--'+key,n+'px')
 apply(Math.min(high,Math.max(low,+localStorage[key]||def)))
 el.onpointerdown=e=>{
  if(e.button!==0)return
  el.setPointerCapture(e.pointerId)
  const start=vertical?$('#composeEditor').offsetHeight:$('#nav').offsetWidth
  el.onpointermove=ev=>{
   const next=Math.max(low,Math.min(high,start+(vertical?ev.clientY-e.clientY:ev.clientX-e.clientX)))
   apply(next);localStorage[key]=next
  }
  el.onlostpointercapture=()=>el.onpointermove=null
 }
 el.ondblclick=()=>{apply(def);localStorage.removeItem(key)}
}
async function flush(){
 clearTimeout(timer)
 if(!state)return
 const generation=state.session.generation
 const text=draft=currentDraft()
 // Serialize writes. A pending save must finish before an undo, clear or close.
 while(saving)await saving
 if(!state||state.session.generation!==generation||state.draft===text)return
 const request=saving=send('draft',{text})
 try{
  await request
  if(state?.session.generation===generation)state.draft=text
 }finally{if(saving===request)saving=null}
}
function focusEntry(pick=false){
 if(screen!=='home'||tab!=='overview'||!validPeriod()){
  if(!validPeriod()){unit='month';at=B.stamp()}
  go('home')
 }
 if(pick)$('#files').click()
 else{draftEditor.focus();$('#composeEditor').scrollIntoView({block:'nearest'})}
}
function categoryOptions(k,selected){
 return B.groups.map(([g])=>{
  const list=B.categories.filter(c=>c.group===g&&c.kind===k)
  return list.length?'<optgroup label="'+g+'">'+options(list.map(c=>[c.label,c.label]),selected)+'</optgroup>':''
 }).join('')
}
const kindOpts=k=>options([['out','支出'],['in','收入']],k)
async function preview(){
 const text=currentDraft()
 if(pending||!text.trim()&&!files.length)return
 InputLimits.assertBatch(text,files,InputLimits.get(state.prefs))
 pending=true;chips()
 const attachments=files.slice(),provider=intakeService(),direction=force,generation=state.session.generation
 let result
 try{
  toast('正在本机解析…')
  result=await api.import(text,attachments,direction,provider)
  if(!state||generation!==state.session.generation||!$('#composeEditor')||dlg.open){if(result.ai?.id)api.cancelIntake(result.ai.id);return}
  $('#toast').replaceChildren()
  if(intakeService()!==provider||force!==direction||currentDraft()!==text||attachments.length!==files.length||attachments.some((f,i)=>f!==files[i]))throw Error('输入发生变化，请重新核对')
  if(!result.rows.length){
   dialog('未读到可入账记录','<div class="alert">'+E(result.issues.join('\n')||'请检查文件内容和格式')+'</div>',btn('dismiss','返回检查','','outline'));return
  }
  startReview(result)
 }catch(e){
  if(result?.ai?.id)api.cancelIntake(result.ai.id)
  throw e
 }finally{pending=false;chips()}
}
function proof(label=''){
 const guard=state.prefs.verify
 return field(guard==='password'?'验证登录密码':guard==='pin'?'独立数字码':'请再次输入'+label+'金额',`<input id="proof" type="${guard==='repeat'?'text':'password'}" autocomplete="off" placeholder="${guard==='repeat'?'金额需一致':'请输入验证凭据'}">`)
}
let entryTiming,entrySecond
function edit(id){
 const r=state.rows.find(x=>x.id===id)
 selectedId=id;entryTiming=r?.timing;entrySecond=r?.second
 const k=r?.kind||force||'out',label=r?.label||(k==='out'?'待分类':'其他收入')
 dialog(r?'编辑流水':'手动记一笔',`<div class="stack">
 <div class="two">${field('方向','<select id="editKind">'+kindOpts(k)+'</select>')}${field('金额（元）','<input id="amount" inputmode="decimal" placeholder="0.00" value="'+(r?B.decimal(r.amount):'')+'">')}</div>
 ${field('说明','<input id="note" maxlength="180" placeholder="消费项目或收入来源" value="'+E(r?.note)+'">')}
 <div class="two"><div class="field"><div class="entry-caption">时间${btn('entryTime','大致时间','','link')}</div><input aria-label="时间" id="when" type="datetime-local" value="${r?.at||B.stamp()}"><button type="button" class="when-value" id="whenDisplay" data-do="entryTime" hidden></button></div>${field('分类','<select id="label">'+categoryOptions(k,label)+'</select>')}</div>
 <p id="entryBasis" class="sub" hidden></p>
 ${check('learn','记住这个说明的分类，后续同名流水沿用',r?.learn)}
 <div id="budgetHint" class="alert" hidden></div>
 ${r?'<div class="sub">来源 · '+E(r.source)+'</div><div id="guardBox" hidden>'+proof('修改后的')+'</div>':''}</div>`,(r?btn('delete','删除','trash-2','danger'):'')+btn('dismiss','取消','','outline')+modalButton('saveEntry',r?'保存修改':'确认入账'))
 const recalc=()=>{
  let amount
  try{amount=B.cents(val('amount'))}catch{}
  if(r)$('#guardBox').hidden=r.amount===amount&&r.kind===val('editKind')
  const row={kind:val('editKind'),at:val('when'),timing:entryTiming,amount,label:val('label')}
  const alerts=amount!==undefined&&row.at?B.warnings([...state.rows.filter(x=>x.id!==id),row],state.limits,[row]):[]
  $('#budgetHint').textContent=alerts.join('\n');$('#budgetHint').hidden=!alerts.length
 }
 const update=()=>{
  const a=B.classify(val('note'),val('editKind'),state.rows)
  $('#label').innerHTML=categoryOptions(a.kind,a.label);recalc()
 }
 $('#note').oninput=()=>{if(!checked('learn'))update()}
 $('#editKind').onchange=update
 $('#label').onchange=()=>{$('#learn').checked=true;recalc()}
 $('#when').oninput=()=>{entryTiming=undefined;entrySecond=0;showEntryTime()}
 $('#amount').oninput=recalc;showEntryTime()
}
function undo(){
 if(!state.undo)return toast('暂无可撤回的操作')
 const u=state.undo
 dialog('撤回上一步','<div class="stack"><p>'+E(u.title)+(u.protected?' · 原金额 '+B.money(u.amount):'')+'</p><p class="sub">将同时还原预算占用、分类记忆和统计。已下载的报告仍保留在原处。</p>'+(u.protected?proof('原流水的'):'')+'</div>',btn('dismiss','取消','','outline')+modalButton('confirmUndo','确认撤回'))
}
async function change(action,data={},msg='已保存'){
 const result=await send(action,{...data,revision:state.revision})
 state=result.state
 if(dlg.open)dismiss()
 if(action==='add'){
  if(unit==='live')at=B.precise()
  const first=data.items[0]
  if(first&&!B.inside(first,span())){
   at=first.at
   if(B.Time.crossMonth(first)){unit='custom';from=B.Time.start(first);to=B.Time.end(first)}
   else unit='month'
  }
  if(data.batch){releaseEditor(false);files=[];draft='';force='';localOnce=false;review=null;await flush()}
 }
 render(true)
 if(result.alerts.length)dialog('已保存 · 月预算超额','<div class="alert">'+E(result.alerts.join('\n'))+'</div>',btn('undo','撤回本次','','outline')+modalButton('dismiss','知道了'))
 else toast(msg,['add','edit','remove','limits'].includes(action))
}
function pager(current,count,size,id){
 return `<div class="pager">${btn(id,'上一页','','outline','data-id="-1" '+(!current?'disabled':''))}<span class="sub">${current+1} / ${Math.max(1,Math.ceil(count/size))}</span>${btn(id,'下一页','','outline','data-id="1" '+((current+1)*size>=count?'disabled':''))}</div>`
}
function listView(){
 return `<div class="filters"><input type="search" id="query" placeholder="搜索说明、分类、金额或来源" value="${E(q)}">
 <select id="kind">${options([['','全部收支'],['out','支出'],['in','收入']],kind)}</select>
 <select id="group">${opt('','全部分类',group)}${B.groups.map(([g])=>opt(g,g,group)+B.categories.filter(x=>x.group===g).map(c=>opt(c.label,'　'+c.label,group)).join('')).join('')}</select>
 <select id="sort">${options([['new','最新在前'],['old','最早在前'],['large','金额从高到低']],sort)}</select>${check('allTime','所有时间',allTime)}</div>
 <div id="partialFilter"></div><div class="card" id="list"></div>`
}
function renderList(){
 const range=span(),rows=state.rows.filter(r=>(partialOnly?B.Time.overlap(r,range):allTime||B.inside(r,range))&&(!kind||kind===r.kind)&&(!group||group===r.label||group===B.cat(r.label).group)&&[r.note,r.label,B.cat(r.label).group,r.source,B.decimal(r.amount)].join(' ').toLowerCase().includes(q.toLowerCase().trim())).sort((a,b)=>sort==='new'?b.at.localeCompare(a.at):sort==='old'?a.at.localeCompare(b.at):b.amount-a.amount)
 $('#partialFilter').innerHTML=partialOnly?'<div class="when-notice sub">仅显示与本期重叠、时间不够精确的流水。'+btn('roughClear','返回本期','','link')+'</div>':allTime?'':partialNotice(range)
 const s=B.stats(rows)
 page=Math.max(0,Math.min(page,Math.ceil(rows.length/50)-1))
 let last=''
 const body=rows.slice(page*50,page*50+50).map(r=>{
  const day=B.Time.broad(r)?B.Time.label(B.Time.start(r),B.Time.end(r)):dateName(r.at),head=day!==last&&sort!=='large'?'<div class="grouphead">'+day+'</div>':''
  last=day;return head+line(r)
 }).join('')
 $('#list').innerHTML=`<div class="summaryline"><span>共 ${rows.length} 笔</span><span>支出<b>${B.money(s.expense)}</b></span><span>收入<b class="green">${B.money(s.income)}</b></span><span>差额<b>${B.money(s.net)}</b></span></div>`+(body||empty('没有找到符合条件的流水'))+(rows.length>50?pager(page,rows.length,50,'page'):'')
 icons()
}
function budgetAlert(){
 const over=B.budgets(state.rows,state.limits,B.stamp().slice(0,7)).filter(x=>x.used>x.limit)
 return over.length?'<section class="card">'+cardhead('本月超额',btn('budget','调整预算','','link'))+over.map(x=>'<div class="stat danger">'+x.label+'　超出 '+B.money(x.used-x.limit)+'</div>').join('')+'</section>':''
}
function budget(){
 const month=B.stamp().slice(0,7),usage=B.budgetUsage(state.rows,month)
 const groups=B.groups.slice(0,-1).map(([name,ic,color])=>({
  name,badge:tag(name,ic,color),items:B.categories.filter(c=>c.group===name)
 }))
 // All cards in a grid row share tracks. Allow more room for long currency values
 // without changing the column positions on each keystroke.
 const count=1+Math.max(...groups.map(g=>g.items.length))
 const extra=Math.max(0,B.money(Math.max(0,...usage.values())).length-10)*8
 const field=Math.max(84,18+7.5*B.decimal(Math.max(0,...Object.values(state.limits))).length)
 function limit(label,badge=''){
  const used=usage.get(label)||0,max=state.limits[label],over=max!==undefined&&used>max
  const progress=max===undefined?'':`<span class="limit-status">
    <span class="track" aria-hidden="true"><i style="width:${max?Math.min(100,used/max*100):used?100:0}%"></i></span>
    <small>${over?'已超出 '+B.money(used-max):'还可用 '+B.money(max-used)}</small></span>`
  const amount=B.money(used)
  return `<label class="limitrow${badge?' limit-main':''}${over?' over':''}">
    <span class="limit-name"${badge?' role="heading" aria-level="2"':''}>${badge}${E(label)}</span>
    <span class="limit-used" title="本月已用 ${amount}">${amount}</span>
    <input data-limit="${E(label)}" aria-label="${E(label)}月上限（元）" aria-describedby="limit-help" inputmode="decimal" value="${max===undefined?'':B.decimal(max)}" placeholder="0" title="${E(label)}月上限（元），留空不限">
    ${progress}</label>`
 }
 const save=btn('saveLimits','保存预算','check','primary')
 return heading('分类预算',btn('undo','撤回','undo-2','outline',state.undo?'':'disabled')+save)+`<p class="muted limit-help" id="limit-help">${month.slice(0,4)} 年 ${Number(month.slice(5))} 月已用金额（元）。右侧填写月上限，灰色 0 表示不限，输入 0 则每笔正支出都提醒。</p>
 <div class="limitgrid" style="--limit-rows:${count};--amount-extra:${extra}px;--limit-field:${field}px">${groups.map(({name,badge,items})=>
  `<section class="card limit-card" aria-label="${E(name)}预算">${limit(name,badge)}${items.map(c=>limit(c.label)).join('')}</section>`
 ).join('')}</div><div class="actions limit-actions"><span class="sub grow">大类和子类分别计算。跨月且无法确定月份的流水不占用单月预算。</span>${save}</div>`
}
