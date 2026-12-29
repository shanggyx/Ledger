'use strict'
// One in-app picker for imports, a single review row and the manual form.
// Keep the underlying form mounted so edits, focus and budget proof survive.
const whenPickerPanel=$('#whenPicker'),timeRules=B.Time
let timeTask
function reviewTime(r,index){
 if(r.at&&!timeRules.rough(r))return `<input type="datetime-local" data-key="at" aria-label="时间" value="${E(r.at)}">`
 const text=r.at?timeRules.format(r):'选日期'+(r.clock||r.slot?' · '+(r.clock||r.slot):'')
 return btn('whenRow','<span>'+E(text)+'</span>','calendar-clock','when-value'+(!r.at?' missing':''),'data-id="'+index+'" title="'+E(r.timing?.basis||'选择大致时间')+'"')
}
function showEntryTime(){
 const r={at:val('when'),timing:entryTiming}
 const approx=timeRules.rough(r)
 $('#when').hidden=approx
 $('#whenDisplay').hidden=!approx
 $('#whenDisplay').textContent=approx?timeRules.format(r):''
 $('#entryBasis').hidden=!entryTiming
 $('#entryBasis').textContent=(entryTiming?.basis||'')+(timeRules.crossMonth(r)?'。范围跨月，不占用单月预算。':'')
 $('[data-do=entryTime]').textContent=approx?'改时间':'只记得大概'
 $('#amount').oninput()
}
function openEntryTime(){
 const isNew=!selectedId&&!entryTiming
 const r={at:val('when'),timing:entryTiming,second:entrySecond,note:val('note'),amount:val('amount'),kind:val('editKind')}
 openWhen({mode:'entry',targets:[r],isNew})
}
function askForDates(){
 const sets=new Map()
 for(const r of review.rows){
  if(!r.missingDay||Gaps.pending(r)||r.blocked&&!r.dateOnlyError)continue
  const key=r.dateGroup+'|'+(r.proposal?.join()||'')
  if(!sets.has(key))sets.set(key,[])
  sets.get(key).push(r)
 }
 if(!sets.size)return false
 const groups=[...sets.values()]
 openWhen({mode:'batch',groups,targets:groups[0]})
 return true
}
function closeWhen(resume=true){
 if(!timeTask)return
 const mode=timeTask.mode
 timeTask=null;dlg.classList.remove('behind-time')
 whenPickerPanel.close()
 whenPickerPanel.replaceChildren()
 if(resume&&mode==='batch')beginSuggestions()
}
function refreshReviewTimes(){
 const y=$('#panel .inside').scrollTop
 review.tally=Batch.tally(review.rows,state.rows,state.limits,state.periodLimits)
 drawReview()
 $('#panel .inside').scrollTop=y
}
function whenSlots(){
 const slot=val('slotForAll')
 if(!slot)throw Error('请先选择时段')
 for(const r of review.rows){
  if(!r.at||r.blocked||r.timing?.slot!=='day')continue
  r.timing={...r.timing,slot,basis:r.timing.basis.split(' · 手选时段')[0]+' · 手选时段 '+slot}
  r.at=r.at.slice(0,11)+timeRules.hour(slot)
  if(r.inferredDate)r.inferredDate=r.at.slice(4)
 }
 refreshReviewTimes()
}
const whenModes=[['day','某一天'],['month','月份'],['year','年份'],['range','日期范围']]
const whenDates=[['now','刚刚'],['today','今天'],['yesterday','昨天'],['before','前天'],['week','上周'],['month','上月']]
function openWhen(task){
 timeTask=task
 const {mode,targets,groups}=task,batch=mode==='batch',r=targets[0]
 const initial=r.at||'',a=initial.slice(0,10),b=r.timing?.end||a
 const hasClock=targets.some(t=>t.clock)
 const hasSlot=targets.some(t=>t.slot)
 const current=r.timing?.slot||(r.clock||initial&&!task.isNew?'exact':r.slot||'day')
 const slots=[...(batch?[['auto',hasClock||hasSlot?'保留已有时段':'不确定几点']]:[]),...timeRules.days.filter(s=>!batch||s!=='day'||hasSlot).map(s=>[s,s==='day'?'只记日期':s]),['exact','具体时刻']]
 const selection=batch?'auto':current
 const part=a&&b!==a?['','上旬','中旬','下旬'].find(k=>timeRules.month(a.slice(0,7),k).join()===[a,b].join()):undefined
 const dates=!a||b===a?'day':part!==undefined?'month':a.endsWith('-01-01')&&b===a.slice(0,4)+'-12-31'?'year':'range'
 const clock=r.clock||(!task.isNew&&!timeRules.unknownClock(r)?initial.slice(11):'')
 const n=targets.length
 const examples=targets.slice(0,3).map(t=>`<div class="when-item"><span class="clip">${E(t.note||'未填说明')}</span>${batch&&(t.clock||t.slot)?'<small>'+E(t.clock||t.slot)+'</small>':''}<b>${t.amount!==''?(t.kind==='in'?'+':'−')+'¥'+E(t.amount):''}</b></div>`).join('')
 const proposal=r.proposal
 const hint=proposal?btn('whenHint',E(proposal[2])+'　'+E(timeRules.label(proposal[0],proposal[1]))+icon('chevron-right'),'calendar-search','when-suggest'):''
 const head=batch?[r.source,r.period,numberLabel(n)+(r.badDate?' 笔日期或时刻无效':' 笔缺少日期'),groups.length>1?'共 '+numberLabel(groups.length)+' 组待补':''].filter(Boolean).join(' · '):mode==='entry'?'手动记账':'修改这笔流水的时间'
 const input=(id,label,v)=>field(label,`<input type="date" min="1900-01-01" max="2199-12-31" id="${id}" value="${E(v)}">`)
 whenPickerPanel.innerHTML=`<div class="cardhead"><h2 id="whenTitle" class="grow">大概是什么时候？</h2>${btn('whenBack','','x','','aria-label="返回"')}</div>
 <div class="inside">
  <section class="when-context">
   <div class="sub">${E(head)}</div>${examples}${n>3?'<div class="sub">还有 '+numberLabel(n-3)+' 笔</div>':''}
   ${hint}
  </section>
  <div class="when-quick" aria-label="快捷选择">${whenDates.filter(([k])=>k!=='now'||!hasClock).map(([k,t])=>btn('whenQuick',t,'','outline','data-id="'+k+'"')).join('')}</div>
  <div class="seg when-modes" role="group" aria-label="记得的时间范围">${whenModes.map(([k,t])=>btn('whenMode',t,'','','data-id="'+k+'"')).join('')}</div>
  <div class="when-fields">
   <div data-range="day">${input('fillDay','日期',a)}</div>
   <div class="two" data-range="range">${input('timeFrom','开始日期',a)}${input('timeTo','结束日期',b)}</div>
   <div class="two" data-range="month">${field('月份','<input type="month" id="fillMonth" min="1900-01" max="2199-12" value="'+E(a.slice(0,7))+'">')}${field('月内范围','<select id="monthPart">'+options([['','整月'],['上旬','上旬 · 1 至 10 日'],['中旬','中旬 · 11 至 20 日'],['下旬','下旬 · 21 日起']],part||'')+'</select>')}</div>
   <div data-range="year">${field('年份','<input type="number" id="fillYear" min="1900" max="2199" placeholder="例如 2024" value="'+E(a.slice(0,4))+'">')}</div>
   <div class="two when-clock">${field('时段','<select id="whenSlot">'+options(slots,selection)+'</select>')}${field('时刻','<input type="time" id="whenClock" value="'+E(clock)+'">')}</div>
  </div>
  <div class="sub" id="whenHint" role="status"></div>
  </div><div id="whenError" class="message" role="alert"></div>
  <div class="actions">${batch&&n>1?check('whenFirst','只改第一笔'):''}<span class="grow"></span>${btn(batch&&review.organized&&groups.length>1?'whenSkip':'whenBack',batch?(review.organized&&groups.length>1?'跳过这组':'先跳过'):'取消','','outline')}${modalButton('whenApply','应用时间')}</div>`
 whenPickerPanel.oninput=updateWhen
 whenPickerPanel.onchange=()=>updateWhen()
 dlg.classList.add('behind-time')
 if(!whenPickerPanel.open)whenPickerPanel.showModal()
 icons()
 chooseWhenMode(dates)
}
function chooseWhenMode(mode){
 timeTask.unit=mode
 for(const e of $$('#whenPicker [data-range]'))e.hidden=e.dataset.range!==mode
 for(const e of $$('#whenPicker [data-do=whenMode]')){
  const sel=e.dataset.id===mode
  e.setAttribute('aria-pressed',String(sel));e.classList.toggle('sel',sel)
 }
 updateWhen()
}
function whenRange(){
 const unit=timeTask.unit
 if(unit==='month')return timeRules.month(val('fillMonth'),val('monthPart'))
 if(unit==='year')return [val('fillYear')+'-01-01',val('fillYear')+'-12-31']
 if(unit==='range')return [val('timeFrom'),val('timeTo')]
 return [val('fillDay'),val('fillDay')]
}
function updateWhen(){
 const {targets,mode}=timeTask,slot=val('whenSlot')
 const n=checked('whenFirst')?1:targets.length
 $('#whenClock').closest('label').hidden=slot!=='exact'
 $('#whenError').textContent=''
 const apply=$('[data-do=whenApply]')
 apply.textContent=mode==='batch'?'应用到 '+numberLabel(n)+' 笔':'确定'
 let message=''
 try{
  const [a,b]=whenRange()
  if(timeRules.day(a)&&timeRules.day(b)&&a<=b){
   if(a.slice(0,7)!==b.slice(0,7))message='范围跨月。只计入覆盖整个范围的统计，不占用单月预算。'
   else if(a!==b)message='保留日期范围，计入当月合计，不分配到某一天。'
  }
 }catch{}
 $('#whenHint').textContent=message||(mode==='batch'?'选快捷日期可直接应用。原文写明的时刻会保留，稍后还能逐笔修改。':'记不清几点可以只记日期。选快捷日期可直接应用，保存前仍能修改。')
}
function quickWhen(id){
 const now=B.precise(),today=now.slice(0,10)
 const [a,b]=id==='week'||id==='month'?B.period(id,B.shift(now,id,-1)).map(t=>t.slice(0,10)):id==='hint'?timeTask.targets[0].proposal:[]
 const date=a||B.shift(now,'day',id==='yesterday'?-1:id==='before'?-2:0).slice(0,10)
 const exact=id==='now'
 const slot=exact?(timeTask.mode==='batch'?'auto':'exact'):val('whenSlot')
 return {from:date,to:b||date,now:exact?now:undefined,clock:exact?now.slice(11,16):val('whenClock'),second:exact?+now.slice(17):0,slot,
  basis:id==='hint'?'已确认 · '+timeTask.targets[0].proposal[2]:'手选 · '+whenDates.find(([k])=>k===id)?.[1]}
}
function applyWhen(choice){
 const {targets,mode,groups}=timeTask
 const first=targets[0]
 if(mode==='batch'){
  const list=checked('whenFirst')?[first]:targets
  Batch.fill(review.rows,list,{...choice,keepClock:true},state.rows)
  refreshReviewTimes()
  // Applying one group must not overwrite the next source or semester.
  if(groups.length>1&&list===targets){
   groups.shift()
   openWhen({mode,groups,targets:groups[0]})
   return
  }
 }else{
  const {from,to,slot,clock,basis}=choice
  const secs=choice.now?choice.second:first.at===from+'T'+clock||!first.at&&first.clock===clock?first.second:0
  const value=timeRules.make(from,to,slot,clock,slot==='exact'&&from===to?'':basis,secs)
  if(mode==='entry'){
   $('#when').value=value.at;entryTiming=value.timing;entrySecond=value.second;showEntryTime()
  }else{
   Batch.setTime(first,value)
   Batch.mark(review.rows,state.rows)
   refreshReviewTimes()
  }
 }
 closeWhen()
}
function whenAction(action,id){
 if(!whenPickerPanel.open){
  if(!review)return
  if($('#reviewYear')&&+val('reviewYear')!==review.year)throw Error('请先应用年份或还原原值')
  if(action==='whenMissing')return askForDates()
  if(action==='whenRow')return openWhen({mode:'row',targets:[review.rows[+id]]})
  if(action==='whenSlots')return whenSlots()
  return
 }
 try{
  if(action==='whenBack')return closeWhen()
  if(action==='whenSkip'&&timeTask.groups?.length>1){
   const groups=timeTask.groups.slice(1)
   return openWhen({mode:'batch',groups,targets:groups[0]})
  }
  if(action==='whenMode')return chooseWhenMode(id)
  if(action==='whenQuick'||action==='whenHint')return applyWhen(quickWhen(action==='whenHint'?'hint':id))
  if(action==='whenApply'){
   const [from,to]=whenRange()
   return applyWhen({from,to,slot:val('whenSlot'),clock:val('whenClock'),basis:'手选大致时间'})
  }
 }catch(e){$('#whenError').textContent=e.message}
}
whenPickerPanel.addEventListener('cancel',e=>{e.preventDefault();closeWhen()})
