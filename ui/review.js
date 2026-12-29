'use strict'
const reviewSize=30
function intakeService(){
 return localOnce||state.prefs.needsModelSave?'local':state.prefs.provider||'local'
}
// API model ids are validated by the main process. A CLI decides its own
// model at invocation time, so only its client name is authoritative here.
function modelName({label,service,model,destination}){
 const name=label||service||'所选服务'
 const title=model&&name.endsWith(' API')?name+'（'+model+'）':name
 return destination?title+' · '+new URL(destination).host:title
}
function intakeHint(){
 const el=$('#aiHint')
 if(!el||!state)return
 const context=Organizer.context()
 if(context){
  el.innerHTML=context
  return
 }
 const service=state.providers?.find(x=>x.id===state.prefs.provider)
 if(!service){el.textContent='分类和总结都在本机完成';return}
 const name=E(modelName(service))
 if(state.prefs.needsModelSave){
  el.innerHTML='分类暂用本机规则。重新保存模型选择后可与总结共用 <strong>'+name+'</strong>。'+btn('models','模型设置','','link')
  return
 }
 if(localOnce){
  el.innerHTML='本次只在本机分类。'+btn('restoreModel','恢复 '+name,'','link')
  return
 }
 if(!service.ready){
  el.innerHTML='<strong>'+name+'</strong> 尚未配置，本次将在本机分类。'+btn('models','模型设置','','link')
  return
 }
 const cli=!service.id.endsWith('-api')
 el.innerHTML='分类时向 <strong>'+name+'</strong> 发送去重后的项目说明和收支方向。'+
  (cli?'模型由客户端选择，可能转发至云端并计费。':'可能计费。')+'原文件留在本机。'
}
function startReview(result){
 const {rows,ai}=result
 if(ai){ai.batch=0;ai.name=modelName(ai)}
 const first=rows.find(r=>r.inferredDate&&r.at)
 const year=first?Number(first.at.slice(0,4))-(first.yearOffset||0):new Date().getFullYear()
 const page=Math.max(0,Math.min(result.savedPage||0,Math.ceil(rows.length/reviewSize)-1))
 review={...result,page,revision:state.revision,year:result.savedYear||year,choices:B.learned(state.rows)}
 review.tally=Batch.tally(rows,state.rows,state.limits,state.periodLimits)
 if(ai)ai.running=!!ai.count
 drawReview()
 if(!Clarify.start()&&!askForDates())beginSuggestions()
}
function beginSuggestions(){
 if(review?.ai?.running&&!review.ai.started){
  review.ai.started=true
  runSuggestions(review)
 }
}
function stopSuggestions(item){
 const ai=item?.ai
 if(!ai?.id||ai.finished||ai.stopped)return
 ai.running=false;ai.stopped=true
 api.cancelIntake(ai.id)
}
function progressLabel(){
 const ai=review.ai
 if(!ai)return ''
 const done=numberLabel(ai.done||0),count=numberLabel(ai.count||0)
 if(ai.stopped)return '已停止 '+ai.name+' 分类 · 已处理 '+done+' / '+count+' 项，其余保留本机分类'
 if(ai.error)return (ai.done?'已有 '+done+' 项返回。':'')+ai.error
 if(!ai.count)return '已有指定分类或没有可发送的说明，无需调用模型'
 if(ai.finished)return ai.name+' 已处理 '+count+' 个不同项目 · 采用 '+numberLabel(ai.used||0)+' 笔建议'
 return ai.name+' 正在分类 · '+done+' / '+count+' 个不同项目 · 第 '+(1+ai.batch)+' / '+ai.batches+' 批'
}
function updateProgress(){
 const ai=review.ai,bar=$('#aiStatus')
 if(!bar||!ai)return
 bar.classList.toggle('warn',!!ai.error&&!ai.stopped)
 bar.querySelector('[role=status]').textContent=progressLabel()
 const progress=bar.querySelector('progress')
 progress.hidden=!ai.running
 progress.max=ai.count||1
 progress.value=ai.done||0
 bar.querySelector('[data-do=stopSuggest]').hidden=!ai.running
 bar.querySelector('[data-do=retrySuggest]').hidden=!(ai.error&&ai.id&&!ai.stopped)
}
const localReason=/^(?:未识别分类|有多个可能分类|关键词匹配|模型分类|模型未确定|使用原始分类|沿用你的修正|手动分类)/
function reviewHint(r){
 const when=r.missingDay?['待选日期',r.clock||r.slotReason].filter(Boolean).join(' · '):r.timing?.basis
 const gaps=Gaps.pending(r)?'待补'+r.gaps.map(k=>Gaps.names[k]).join('、'):''
 return [r.source,when,gaps,...r.why].filter(Boolean).join(' · ')
}
function explainLabel(r,reason){
 r.why=r.why.filter(w=>!localReason.test(w))
 r.why.push(reason)
}
async function runSuggestions(item){
 const ai=item.ai
 ai.error='';ai.running=true
 ai.batch=ai.batch||0;ai.used=ai.used||0
 updateProgress();reviewTotals()
 try{
  while(ai.running&&review===item){
   const result=await send('suggest',{id:ai.id})
   if(!ai.running||review!==item||result.id!==ai.id)return
   const visible=new Map($$('.review').map(box=>[Number(box.dataset.index),box]))
   for(const u of result.updates){
    if(u.label&&B.cat(u.label)?.kind!==u.kind)continue
    for(const i of u.indices){
     const r=item.rows[i]
     if(!r||r.edited||r.learn||r.kind!==u.kind)continue
     if(u.label){
      r.label=u.label;ai.used++
      explainLabel(r,'模型分类 · '+ai.name)
      item.tally.update(r)
     }else explainLabel(r,'模型未确定，保留本机分类')
     const box=visible.get(i)
     if(box){
      box.querySelector('[data-key=label]').value=r.label
      box.querySelector('.reason').textContent=reviewHint(r)
     }
    }
   }
   ai.batch++;ai.done=result.done;ai.finished=result.finished
   ai.running=!result.finished
   if(!ai.running&&ai.confirmingStop)finishConfirmation?.(false)
   updateProgress();reviewTotals()
  }
 }catch(e){
  if(!ai.running||review!==item)return
  ai.running=false
  if(ai.confirmingStop)finishConfirmation?.(false)
  ai.error=ai.name+' 分类中断，未返回的项目沿用本机分类。'+String(e.message||'请检查网络连接').slice(0,160)
  updateProgress();reviewTotals()
 }
}
function dateTools(){
 let missing=0,onlyDay=0,cross=0
 let inferred=0,periodCount=0,earliest='9999',latest=''
 for(const r of review.rows){
  if(r.inferredDate)inferred++
  if(r.missingDay&&!Gaps.pending(r)&&(!r.blocked||r.dateOnlyError))missing++
  if(r.at&&r.timing?.slot==='day'&&!r.blocked)onlyDay++
  if(B.Time.crossMonth(r))cross++
  if(r.period&&r.groupDate&&r.at){
   const year=r.at.slice(0,4)
   periodCount++
   if(year<earliest)earliest=year
   if(year>latest)latest=year
  }
 }
 const dates=[]
 if(inferred)dates.push(`<div class="flex">${numberLabel(inferred)} 笔日期缺年，起始年 <input id="reviewYear" type="number" min="1900" max="2199" value="${review.year}" aria-label="缺省起始年">${btn('yearApply','应用年份','','outline')}<span class="sub">跨年顺延，保留已指定的年份</span></div>`)
 if(periodCount)dates.push(`<div>${numberLabel(periodCount)} 笔沿用学期日期（${earliest}${latest===earliest?'':' – '+latest}），请核对年份。</div>`)
 if(missing)dates.unshift(`<div class="flex">${numberLabel(missing)} 笔没有确定日期，暂未计入。${btn('whenMissing','选择大致时间','calendar-clock','link')}</div>`)
 if(onlyDay)dates.push(`<div class="flex">${numberLabel(onlyDay)} 笔没写几点，可只记日期或范围。<select id="slotForAll" aria-label="批量选择时段">${options([['','补充时段…'],...B.Time.days.slice(1).map(s=>[s,s])],'')}</select>${btn('whenSlots','应用时段','','outline')}</div>`)
 if(cross)dates.push(`<div>${numberLabel(cross)} 笔跨月，计入覆盖整个范围的统计，不占用某一个月的预算。</div>`)
 return dates.length?'<div class="date-tools">'+dates.join('')+'</div>':''
}
function reviewIndices(){
 const start=review.page*reviewSize
 if(review.subset)return review.subset.slice(start,start+reviewSize)
 return Array.from({length:Math.min(reviewSize,review.rows.length-start)},(_,i)=>start+i)
}
function reviewSelect(r,key){
 const pending=r.gaps?.includes(key)
 const chosen=pending?'':r[key]
 return (pending?'<option value="" selected disabled>待选'+Gaps.names[key]+'</option>':'')+
  (key==='kind'?kindOpts(chosen):categoryOptions(r.kind,chosen))
}
function reviewLine(i){
 const r=review.rows[i]
 return `<div class="review ${r.selected?'':'skip'}" data-index="${i}">
 <div class="reviewfields"><input type="checkbox" data-key="selected" aria-label="计入" ${Gaps.pending(r)?'disabled':''} ${r.selected?'checked':''}>
 ${reviewTime(r,i)}
 <select data-key="kind" aria-label="收支" class="${r.gaps?.includes('kind')?'answer-needed':''}">${reviewSelect(r,'kind')}</select>
 <input data-key="note" value="${E(r.note)}" maxlength="180" aria-label="说明" placeholder="说明">
 <input data-key="amount" inputmode="decimal" value="${E(r.amount)}" aria-label="金额" title="支持算式，如 12×2+3" placeholder="金额或算式">
 <select data-key="label" aria-label="分类" class="${r.gaps?.includes('label')?'answer-needed':''}" ${r.gaps?.includes('kind')?'disabled':''}>${reviewSelect(r,'label')}</select></div>
 <div class="hint sub"><span class="grow reason" title="${E(r.source)}">${E(reviewHint(r))}</span>
 ${!B.Time.rough(r)&&r.at?btn('whenRow','改为大致时间','','link','data-id="'+i+'"'):''}
 <label class="check"><input type="checkbox" data-key="learn" ${r.learn?'checked':''}>记住分类</label></div></div>`
}
function drawReview(){
 const {rows,issues,ai,subset}=review
 const pages=Math.max(1,Math.ceil((subset||rows).length/reviewSize))
 review.page=Math.max(0,Math.min(pages-1,review.page))
 const status=ai?`<div class="ai-status" id="aiStatus"><span role="status" class="grow"></span><progress aria-label="模型分类进度" hidden></progress>${btn('stopSuggest','停止，保留已有结果','','link')}${btn('retrySuggest','继续重试','','link')}</div>`:''
 review.needed=review.organized?rows.reduce((n,r)=>n+Number(Clarify.eligible(r)),0):0
 const fillButton=review.organized?btn('answerOpen','补充信息','','link','title="未补全的记录不会入账。点击按组继续填写，或在下面逐笔修改"'):''
 const summary=`<div class="review-summary flex"><span id="totals" class="grow"></span>${fillButton}${btn('unchecked',subset?'返回全部':'查看未选','','link')}${btn('all',subset?'选中这些':'全选','','link')}${btn('none',subset?'取消这些':'全不选','','link')}</div>`
 const pager=pages<=1?'':`<div class="review-pages flex">${btn('reviewPage','','chevron-left','outline','aria-label="上一页" data-id="-1" '+(!review.page?'disabled':''))}<input id="reviewPage" type="number" aria-label="跳转到页" min="1" max="${pages}" value="${review.page+1}"> / ${pages} ${btn('reviewPage','','chevron-right','outline','aria-label="下一页" data-id="1" '+(review.page+1>=pages?'disabled':''))}</div>`
 const warnings=issues.length?'<div class="alert">'+E(issues.join('\n'))+'</div>':''
 const label=subset?'未选清单 · '+numberLabel(subset.length)+' 笔':'核对流水 · '+numberLabel(rows.length)+' 笔'
 dialog(label,warnings+dateTools()+'<div class="review-head">'+status+summary+'</div>'+reviewIndices().map(reviewLine).join(''),pager+'<span id="exceed" class="grow sub danger"></span>'+btn('dismiss',review.saved?'暂存并返回':'取消','','outline')+modalButton('accept','确认入账'),true)
 dlg.querySelector('.inside').oninput=editReview
 dlg.querySelector('.inside').onchange=e=>{
  if(e.target.dataset.key==='amount'){
   const row=review.rows[e.target.closest('.review').dataset.index]
   if(row.formula)e.target.value=row.amount
  }
  if(review.organized)checkAnswerDuplicates(e)
 }
 if($('#reviewPage')){
  const jump=()=>{review.page=Number.parseInt(val('reviewPage'),10)-1||0;drawReview()}
  $('#reviewPage').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();jump()}}
  $('#reviewPage').onchange=jump
 }
 updateProgress();reviewTotals()
}
function checkAnswerDuplicates(e){
 if(!['amount','kind','note','label'].includes(e.target.dataset.key))return
 Batch.mark(review.rows,state.rows)
 for(const box of $$('.review')){
  const r=review.rows[box.dataset.index]
  box.querySelector('[data-key=selected]').checked=r.selected
  box.querySelector('.reason').textContent=reviewHint(r)
  box.classList.toggle('skip',!r.selected)
 }
 review.tally=Batch.tally(review.rows,state.rows,state.limits,state.periodLimits)
 reviewTotals()
}
function editReview(e){
 const key=e.target.dataset.key
 if(!key){
  if(e.target.id==='reviewYear')reviewTotals()
  return
 }
 const box=e.target.closest('.review'),r=review.rows[box.dataset.index]
 const needed=Clarify.eligible(r)
 r[key]=e.target.type==='checkbox'?e.target.checked:e.target.value
 if(key==='amount'){
  let calc
  try{calc=AmountMath.read(r.amount)}catch{}
  if(calc)r.amount=calc.amount
  AmountMath.annotate(r,calc)
  e.target.setAttribute('aria-invalid',String(!calc))
 }
 if(key==='selected')r.touched=true
 if(key==='at'){
  Batch.setTime(r,{at:r.at,second:0,timing:undefined})
  if(!r.why.includes('手动填写日期'))r.why.unshift('手动填写日期')
 }
 if(['label','kind','note','learn'].includes(key))r.edited=true
 if(key==='label'){
  r.learn=true;box.querySelector('[data-key=learn]').checked=true
  explainLabel(r,'手动分类')
 }
 if(key==='kind'||key==='note'&&!r.learn){
  const suggestion=B.classify(r.note,r.kind,review.choices)
  r.label=suggestion.label;explainLabel(r,suggestion.why)
  box.querySelector('[data-key=label]').innerHTML=categoryOptions(r.kind,r.label)
 }
 if(r.gaps&&Object.hasOwn(Gaps.names,key)){
  Gaps.refresh(r,key,review.choices)
  review.needed+=Number(Clarify.eligible(r))-Number(needed)
  const select=box.querySelector('[data-key=selected]'),label=box.querySelector('[data-key=label]')
  select.checked=r.selected
  select.disabled=Gaps.pending(r)
  label.disabled=r.gaps.includes('kind')
  label.innerHTML=reviewSelect(r,'label')
  label.classList.toggle('answer-needed',r.gaps.includes('label'))
  box.querySelector('[data-key=kind]').classList.toggle('answer-needed',r.gaps.includes('kind'))
 }
 box.querySelector('.reason').textContent=reviewHint(r)
 box.classList.toggle('skip',!r.selected)
 review.tally.update(r);reviewTotals()
}
function reviewTotals(){
 const {invalid,selected,expense,income,warnings,overCount}=review.tally.read()
 const skipped=review.rows.length-selected
 const fill=$('[data-do=answerOpen]')
 if(fill){
  fill.hidden=!review.needed
  fill.textContent='补充信息 · '+numberLabel(review.needed)+' 笔未计入'
 }
 const yearChanged=$('#reviewYear')&&Number(val('reviewYear'))!==review.year
 $('#totals').textContent='已选 '+numberLabel(selected)+' 笔 · 未选 '+numberLabel(skipped)+' 笔　支出 '+B.money(expense)+'　收入 '+B.money(income)
 $('[data-do=unchecked]').disabled=!review.subset&&!skipped
 $('#exceed').textContent=yearChanged?'请先应用年份':invalid?invalid+' 笔信息不完整，请检查时间、说明和非负金额':warnings.map(budgetMessage).join('　')+(overCount>warnings.length?'　共 '+numberLabel(overCount)+' 项超额':'')
 const accept=$('[data-do=accept]')
 accept.disabled=!!(review.ai?.running||invalid||!selected||yearChanged)
 accept.textContent=review.ai?.running?'等待分类…':'确认入账 '+numberLabel(selected)+' 笔'
}
async function confirmStop(item,title,detail,accept){
 if(!item.ai?.running||item.ai.confirmingStop||confirmation.open)return false
 item.ai.confirmingStop=true
 try{
  const ok=await askAgain(title,detail,accept,true,'继续分类')
  return ok&&item===review&&item.ai.running
 }finally{item.ai.confirmingStop=false}
}
async function reviewAction(action,id){
 if(!review)return
 if(action==='stopSuggest'){
  const item=review
  if(!await confirmStop(item,'停止本次分类？','将保留已返回的建议，其余项目使用本机分类。已发送的请求可能计费。','停止分类'))return
  stopSuggestions(item);updateProgress();reviewTotals();return
 }
 if(action==='retrySuggest')return runSuggestions(review)
 if(action==='accept'){
  if($('[data-do=accept]').disabled)return
  if(review.revision!==state.revision)throw Error('账本已经改变，请重新核对')
  const items=[]
  for(const r of review.rows)if(r.selected){
   if(Gaps.pending(r))throw Error('请补全选中的流水，或取消勾选')
   const {at,second,timing,kind,note,amount,label,learn,source}=r
   items.push({at,second,timing,kind,note,amount,label,learn,source})
  }
  const item=review
  if(item.submitting)return
  const partial=!!item.saved&&item.rows.length!==items.length
  if(partial){
   const skipped=numberLabel(item.rows.length-items.length)
   const confirmed=await askAgain('只入账选中的 '+numberLabel(items.length)+' 笔？','还有 '+skipped+' 笔未选。入账后将清除这份整理进度，未选流水和相关修改不会保留。','仅入账已选项',true,'继续核对')
   if(!confirmed||item!==review)return
  }
  item.submitting=true
  try{
   await flush()
   if(review!==item)return
   return await change('add',{items,batch:true,organizedId:item.saved?.id,confirmedSubset:partial,keepDraft:item.keepDraft},'已入账 '+items.length+' 笔')
  }finally{item.submitting=false}
 }
 if(action!=='yearApply'&&$('#reviewYear')&&+val('reviewYear')!==review.year)throw Error('请先应用年份或还原原值')
 if(action==='reviewPage')review.page+=Number(id)
 if(action==='unchecked'){
  if(review.subset)review.subset=null
  else{
   review.subset=[]
   review.rows.forEach((r,i)=>{if(!r.selected)review.subset.push(i)})
  }
  review.page=0
 }
 if(action==='all'||action==='none'){
  const select=r=>{if(Gaps.pending(r)||review.organized&&!r.at&&action==='all')return;r.selected=action==='all';r.touched=true}
  if(review.subset)for(const i of review.subset)select(review.rows[i])
  else review.rows.forEach(select)
 }
 if(action==='yearApply'){
  const year=Number(val('reviewYear'))
  Batch.year(review.rows,year,state.rows)
  review.year=year
 }
 if(['yearApply','all','none'].includes(action))review.tally=Batch.tally(review.rows,state.rows,state.limits,state.periodLimits)
 drawReview()
}
