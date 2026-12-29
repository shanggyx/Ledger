'use strict'
function composer(){
 return `<section class="compose"><div class="chips"></div>
 <textarea id="input" rows="2" spellcheck="false" placeholder="记下收支，例如「午饭 28，地铁 4，收到工资 8000」或粘贴账单链接"></textarea>
 <input id="files" hidden type="file" multiple accept=".txt,.md,.doc,.docx,.pdf,.zip,.xlsx,.csv,.tsv,.json,.html,.htm,.log">
 <div class="flex">${btn('pick','添加附件','paperclip','attach')}<select id="force" aria-label="收支方向">${options([['','自动识别'],['out','支出'],['in','收入']],force)}</select>
 ${btn('manual','手动填写','square-pen')}<span class="grow"></span>
 ${btn('preview','','arrow-up','send','title="核对并记账 Enter" aria-label="核对并记账"')}</div>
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
  InputLimits.assertBatch(draft,next,limits)
 }catch(e){toast(e.message+'。本次选择未加入，已保留原附件。');return}
 files=next;chips()
}
function chips(){
 if(!$('#input'))return
 $('.chips').innerHTML=files.map((f,i)=>btn('detach','<span class="clip">'+E(f.name)+'</span><small>'+dataSize(f.size)+'</small>'+icon('x'),'file-text','','data-id="'+i+'"')).join('')
 inputMeter();icons()
}
function wireInput(){
 const area=$('#input'),box=$('.compose')
 area.value=draft
 chips()
 area.oninput=e=>{if(!e.isComposing)updateDraft(area)}
 area.oncompositionend=()=>updateDraft(area)
 area.onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();if(!e.repeat)preview().catch(error)}
 }
 area.onpaste=e=>validatePaste(area,e)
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
  const start=vertical?$('#input').offsetHeight:$('#nav').offsetWidth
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
 if(!state||state.draft===draft)return saving
 const text=draft,owner=state
 saving=send('draft',{text}).then(()=>{if(owner===state)state.draft=text})
 return saving
}
function focusEntry(pick=false){
 if(screen!=='home'||tab!=='overview'||!validPeriod()){
  if(!validPeriod()){unit='month';at=B.stamp()}
  go('home')
 }
 if(pick)$('#files').click()
 else{$('#input').focus();$('#input').scrollIntoView({block:'nearest'})}
}
function categoryOptions(k,selected){
 return B.groups.map(([g])=>{
  const list=B.categories.filter(c=>c.group===g&&c.kind===k)
  return list.length?'<optgroup label="'+g+'">'+options(list.map(c=>[c.label,c.label]),selected)+'</optgroup>':''
 }).join('')
}
const kindOpts=k=>options([['out','支出'],['in','收入']],k)
async function preview(){
 if(pending||!draft.trim()&&!files.length)return
 InputLimits.assertBatch(draft,files,InputLimits.get(state.prefs))
 pending=true;chips()
 const text=draft,attachments=files.slice()
 try{
  toast('正在本机解析…')
  const result=await api.import(text,attachments,force)
  $('#toast').replaceChildren()
  if(draft!==text||attachments.length!==files.length||attachments.some((f,i)=>f!==files[i]))throw Error('输入发生变化，请重新核对')
  if(!result.rows.length){
   dialog('未读到可入账记录','<div class="alert">'+E(result.issues.join('\n')||'请检查文件内容和格式')+'</div>',btn('dismiss','返回检查','','outline'));return
  }
  review={...result,page:0,revision:state.revision}
  drawReview()
 }finally{pending=false;chips()}
}
function drawReview(){
 const start=review.page*30
 const lines=review.rows.slice(start,start+30).map((r,i)=>`<div class="review ${r.selected?'':'skip'}" data-index="${start+i}">
 <div class="reviewfields"><input type="checkbox" data-key="selected" aria-label="计入" ${r.selected?'checked':''}>
 <input type="datetime-local" data-key="at" aria-label="时间" value="${E(r.at)}">
 <select data-key="kind" aria-label="收支">${kindOpts(r.kind)}</select>
 <input data-key="note" value="${E(r.note)}" maxlength="180" placeholder="说明">
 <input data-key="amount" inputmode="decimal" value="${E(r.amount)}" aria-label="金额" placeholder="金额 ≥ 0">
 <select data-key="label" aria-label="分类">${categoryOptions(r.kind,r.label)}</select></div>
 <div class="hint sub"><span class="grow" style="overflow-wrap:anywhere" title="${E(r.source)}">${E(r.source)} · ${E(r.why.join(' · '))}</span>
 <label class="check"><input type="checkbox" data-key="learn" ${r.learn?'checked':''}>记住分类</label></div></div>`).join('')
 const summary=`<div class="flex"><span id="totals" class="grow"></span>${btn('all','全选','','link')}${btn('none','全不选','','link')}</div>`
 dialog('核对流水 · '+review.rows.length+' 笔',(review.issues.length?'<div class="alert">'+E(review.issues.join('\n'))+'</div>':'')+summary+lines+(review.rows.length>30?pager(review.page,review.rows.length,30,'reviewPage'):''),'<span id="exceed" class="grow sub danger"></span>'+btn('dismiss','取消','','outline')+modalButton('accept','确认入账'),true)
 $('.inside').scrollTop=0
 $('.inside').oninput=e=>{
  const key=e.target.dataset.key
  if(!key)return
  const box=e.target.closest('.review'),r=review.rows[box.dataset.index]
  r[key]=e.target.type==='checkbox'?e.target.checked:e.target.value
  if(key==='at')r.second=0
  if(key==='label'){r.learn=true;box.querySelector('[data-key=learn]').checked=true}
  if(key==='kind'||key==='note'&&!r.learn){
   r.label=B.classify(r.note,r.kind,state.rows).label
   box.querySelector('[data-key=label]').innerHTML=categoryOptions(r.kind,r.label)
  }
  box.classList.toggle('skip',!r.selected)
  reviewTotals()
 }
 reviewTotals()
}
function reviewTotals(){
 let invalid=0
 const rows=review.rows.filter(r=>r.selected).flatMap(r=>{
  try{if(!r.note.trim()||!B.valid(r.at))throw Error()
   return [{...r,amount:B.cents(r.amount)}]
  }catch{invalid++;return []}
 })
 const s=B.stats(rows)
 $('#totals').textContent='已选 '+(rows.length+invalid)+' 笔　支出 '+B.money(s.expense)+'　收入 '+B.money(s.income)
 const warnings=B.warnings([...state.rows,...rows],state.limits,rows)
 $('#exceed').textContent=invalid?invalid+' 笔信息不完整，请检查时间、说明和非负金额':warnings.slice(0,2).join('　')
 $('[data-do=accept]').disabled=!!invalid||!rows.length
}
function proof(label=''){
 const guard=state.prefs.verify
 return field(guard==='password'?'验证登录密码':guard==='pin'?'独立数字码':'请再次输入'+label+'金额',`<input id="proof" type="${guard==='repeat'?'text':'password'}" autocomplete="off" placeholder="${guard==='repeat'?'金额需一致':'请输入验证凭据'}">`)
}
function edit(id){
 const r=state.rows.find(x=>x.id===id)
 selectedId=id
 const k=r?.kind||force||'out',label=r?.label||(k==='out'?'待分类':'其他收入')
 dialog(r?'编辑流水':'手动记一笔',`<div class="stack">
 <div class="two">${field('方向','<select id="editKind">'+kindOpts(k)+'</select>')}${field('金额（元）','<input id="amount" inputmode="decimal" placeholder="0.00" value="'+(r?B.decimal(r.amount):'')+'">')}</div>
 ${field('说明','<input id="note" maxlength="180" placeholder="消费项目或收入来源" value="'+E(r?.note)+'">')}
 <div class="two">${field('时间','<input id="when" type="datetime-local" value="'+(r?.at||B.stamp())+'">')}${field('分类','<select id="label">'+categoryOptions(k,label)+'</select>')}</div>
 ${check('learn','记住这个说明的分类，后续同名流水沿用',r?.learn)}
 <div id="budgetHint" class="alert" hidden></div>
 ${r?'<div class="sub">来源 · '+E(r.source)+'</div><div id="guardBox" hidden>'+proof('修改后的')+'</div>':''}</div>`,(r?btn('delete','删除','trash-2','danger'):'')+btn('dismiss','取消','','outline')+modalButton('saveEntry',r?'保存修改':'确认入账'))
 const recalc=()=>{
  let amount
  try{amount=B.cents(val('amount'))}catch{}
  if(r)$('#guardBox').hidden=r.amount===amount&&r.kind===val('editKind')
  const row={kind:val('editKind'),at:val('when'),amount,label:val('label')}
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
 $('#when').oninput=$('#amount').oninput=recalc;recalc()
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
  if(data.items[0]&&!B.inside(data.items[0],span())){unit='month';at=data.items[0].at}
  if(data.batch){files=[];draft='';force='';review=null;await flush()}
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
 <div class="card" id="list"></div>`
}
function renderList(){
 const range=span(),rows=state.rows.filter(r=>(allTime||B.inside(r,range))&&(!kind||kind===r.kind)&&(!group||group===r.label||group===B.cat(r.label).group)&&[r.note,r.label,B.cat(r.label).group,r.source,B.decimal(r.amount)].join(' ').toLowerCase().includes(q.toLowerCase().trim())).sort((a,b)=>sort==='new'?b.at.localeCompare(a.at):sort==='old'?a.at.localeCompare(b.at):b.amount-a.amount)
 const s=B.stats(rows)
 page=Math.max(0,Math.min(page,Math.ceil(rows.length/50)-1))
 let last=''
 const body=rows.slice(page*50,page*50+50).map(r=>{
  const day=r.at.slice(0,10),head=day!==last&&sort!=='large'?'<div class="grouphead">'+dateName(r.at)+'</div>':''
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
 const month=B.stamp().slice(0,7),rows=state.rows.filter(r=>r.kind==='out'&&r.at.startsWith(month))
 function limit(label){
  const used=B.sum(rows.filter(r=>B.cat(r.label).group===label||r.label===label)),max=state.limits[label]
  return `<label class="limitrow ${used>max?'over':''}"><span>${label}</span><span>${B.money(used)}</span><input data-limit="${label}" inputmode="decimal" value="${max===undefined?'':B.decimal(max)}" placeholder="不限">
 ${max!==undefined?`<span class="track"><i style="width:${max?Math.min(100,used/max*100):used?100:0}%"></i></span><small style="grid-column:1/-1">${used>max?'已超出 '+B.money(used-max):'还可用 '+B.money(max-used)}</small>`:''}</label>`
 }
 return heading('分类预算',btn('undo','撤回','undo-2','outline',state.undo?'':'disabled')+btn('saveLimits','保存预算','check','primary'))+`<p class="muted" style="margin-bottom:16px">${month} 已用金额及月上限（元）。留空不限，填 0 表示任何正支出都会提醒。大类与子类分别计算，每月重新统计。</p>
 <div class="limitgrid">${B.groups.slice(0,-1).map(([g,ic,color])=>'<section class="card">'+cardhead(tag(g,ic,color)+'　'+g)+'<div>'+limit(g)+B.categories.filter(c=>c.group===g).map(c=>limit(c.label)).join('')+'</div></section>').join('')}</div><div class="actions">${btn('saveLimits','保存预算','check','primary')}</div>`
}
