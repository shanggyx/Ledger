'use strict'
let budgetUnit='month'
const budgetDrafts=new Map()
const budgetPeriodLabels={day:'今日',week:'本周',month:'本月',year:'本年'}
const budgetResets={day:'每天重算',week:'每周一重算',month:'每月 1 日重算',year:'每年 1 月 1 日重算'}
function resetBudgets(){budgetUnit='month';budgetDrafts.clear()}
// Keep open ledgers correct when a calendar limit resets overnight. Do not
// recreate the editor or interrupt a user who is typing a limit.
let lastBudgetDay=B.stamp().slice(0,10)
function refreshBudgetDay(){
 if(!state||upgradeUI||dlg.open||confirmation.open||busyAI||pending)return
 const day=B.stamp().slice(0,10)
 if(lastBudgetDay===day||document.activeElement?.matches('[data-limit]'))return
 lastBudgetDay=day
 if(screen==='budget'){rememberBudget();render(true);return}
 nav()
 const box=$('#currentOver')
 if(box)box.innerHTML=budgetAlert()
 icons()
}
function budgetAlert(){
 const over=B.currentOver(state)
 if(!over.length)return ''
 return '<section class="card">'+cardhead('预算超额',btn('budget','调整预算','','link','data-id="'+over[0].unit+'"'))+
  over.map(x=>btn('budget','<span class="grow">'+budgetPeriodLabels[x.unit]+' · '+E(x.label)+'</span>超出 '+B.money(x.used-x.limit),'','stat danger','data-id="'+x.unit+'"')).join('')+'</section>'
}
function budgetMessage(text){
 return /^\d{4}-\d\d · /.test(text)?'月预算 '+text:text
}
function savedLimit(label,unit=budgetUnit){
 const value=B.budgetLimits(state,unit)[label]
 return value===undefined?'':B.decimal(value)
}
function budgetSaveText(){
 return budgetDrafts.size>1?'保存 '+budgetDrafts.size+' 个周期':'保存预算'
}
// Store just the changed fields, never a stale snapshot of the entire book.
function rememberBudget(){
 if(screen!=='budget'||!$('.limitgrid'))return
 const changes={}
 for(const input of $$('[data-limit]')){
  const name=input.dataset.limit,value=input.value.trim()
  if(value!==savedLimit(name))changes[name]=value
 }
 const dirty=!!Object.keys(changes).length
 if(dirty)budgetDrafts.set(budgetUnit,changes)
 else budgetDrafts.delete(budgetUnit)
 const tab=$('.budget-periods .sel')
 tab.classList.toggle('unsaved',dirty)
 tab.title=dirty?'有改动待保存':''
 for(const text of $$('[data-do=saveLimits] span'))text.textContent=budgetSaveText()
}
function switchBudget(id){
 if(!Object.hasOwn(B.budgetUnits,id)||id===budgetUnit)return
 rememberBudget()
 budgetUnit=id
 render()
}
function saveBudgets(){
 rememberBudget()
 const periods={}
 const units=budgetDrafts.size?[...budgetDrafts.keys()]:[budgetUnit]
 for(const unit of units){
  const values=Object.fromEntries(Object.keys(B.budgetLimits(state,unit)).map(k=>[k,savedLimit(k,unit)]))
  const changes=budgetDrafts.get(unit)||{}
  for(const [key,v] of Object.entries(changes)){
   if(v!=='')try{B.cents(v)}catch(e){
    switchBudget(unit)
    $$('[data-limit]').find(x=>x.dataset.limit===key)?.focus()
    throw Error(B.budgetUnits[unit]+'预算 · '+key+' · '+e.message)
   }
   values[key]=v
  }
  periods[unit]=values
 }
 return change('limits',{periods},units.map(u=>B.budgetUnits[u]).join('、')+'预算已保存')
}
function budgetPeriods(now,span){
 const [first,last]=span.map(t=>t.slice(0,10))
 const dates=first===last?first:first+' 至 '+last
 const buttons=Object.entries(B.budgetUnits).map(([id,label])=>{
  const draft=budgetDrafts.has(id)
  return btn('budgetPeriod',label+'预算','',(id===budgetUnit?'sel':'')+(draft?' unsaved':''),'data-id="'+id+'" aria-pressed="'+(id===budgetUnit)+'"'+(draft?' title="有改动待保存"':''))
 }).join('')
 return `<div class="budget-toolbar flex" data-day="${now.slice(0,10)}">
   <div class="seg budget-periods" role="group" aria-label="预算周期">${buttons}</div>
   <div class="budget-range">${icon('calendar-days')}<b>${budgetPeriodLabels[budgetUnit]} · ${dates}</b>
   <span class="sub">${budgetResets[budgetUnit]}</span></div>
  </div>`
}
// Only 保存预算 commits changes. Empty removes a limit, while 0 remains a real limit.
function limitStatus(label,used,value){
 const saved=B.budgetLimits(state,budgetUnit)[label],restore=!value
 if(restore&&saved===undefined)return {over:false,html:''}
 const action=restore?'恢复原值':'设为不限'
 const toggle=btn('unsetLimit',action,'','limit-toggle','aria-label="'+E(label)+'，'+action+'"')
 let detail='',over=false
 if(restore)detail='<small class="grow">保存后不限</small>'
 else if(saved===undefined||value!==B.decimal(saved)){
  const zero=/^0{1,10}(?:\.0{1,2})?$/.test(value)
  detail='<small class="grow">'+(zero?'保存后每笔正支出都提醒':'待保存')+'</small>'
 }else{
  over=used>saved
  const percent=saved?Math.min(100,used/saved*100):used?100:0
  detail=`<span class="track" aria-hidden="true"><i style="width:${percent}%"></i></span>
    <small>${over?'超出':'剩余'}<strong>${B.money(Math.abs(used-saved))}</strong></small>`
 }
 return {over,html:'<div class="limit-status">'+detail+toggle+'</div>'}
}
function limitFeedback(input){
 const row=input.closest('.limitrow')
 const {over,html}=limitStatus(input.dataset.limit,Number(row.dataset.used),input.value.trim())
 row.classList.toggle('over',over)
 row.querySelector('.limit-status')?.remove()
 if(html)row.insertAdjacentHTML('beforeend',html)
 rememberBudget()
}
function unsetLimit(button){
 const input=button.closest('.limitrow').querySelector('input')
 input.value=input.value.trim()?'':savedLimit(input.dataset.limit)
 limitFeedback(input)
 input.focus({preventScroll:true})
}
function budget(){
 const now=B.stamp(),range=B.period(budgetUnit,now),usage=B.budgetUsage(state.rows,range)
 const limits=B.budgetLimits(state,budgetUnit),name=B.budgetUnits[budgetUnit]
 const drafts=budgetDrafts.get(budgetUnit)||{}
 const partial=state.rows.filter(r=>r.kind==='out'&&B.Time.overlap(r,range)).length
 const groups=B.groups.slice(0,-1).map(([name,ic,color])=>({
  name,badge:tag(name,ic,color),items:B.categories.filter(c=>c.group===name)
 }))
 // All cards in a grid row share tracks. Allow more room for long currency values
 // without changing the column positions on each keystroke.
 const count=1+Math.max(...groups.map(g=>g.items.length))
 const extra=Math.max(0,B.money(Math.max(0,...usage.values())).length-10)*8
 const field=Math.max(84,18+7.5*B.decimal(Math.max(0,...Object.values(limits))).length)
 let index=0
 function limit(label,badge=''){
  const used=usage.get(label)||0,amount=B.money(used)
  const id='budget-limit-'+(++index),value=drafts[label]??savedLimit(label)
  const {over,html}=limitStatus(label,used,value)
  return `<div class="limitrow${badge?' limit-main':''}${over?' over':''}" data-used="${used}">
    <label class="limit-name" for="${id}"><span${badge?' role="heading" aria-level="2"':''}>${badge}${E(label)}</span></label>
    <span class="limit-used" title="${budgetPeriodLabels[budgetUnit]}已用 ${amount}">${amount}</span>
    <input id="${id}" data-limit="${E(label)}" aria-label="${E(label)}${name}上限（元）" aria-describedby="limit-help" inputmode="decimal" value="${E(value)}" placeholder="不限" title="${E(label)}${name}上限（元），留空不限">
    ${html}</div>`
 }
 const save=btn('saveLimits','<span>'+budgetSaveText()+'</span>','check','primary')
 return heading('分类预算',btn('undo','撤回','undo-2','outline',state.undo?'':'disabled')+save)+budgetPeriods(now,range)+`<p class="muted limit-help" id="limit-help">右侧填${name}上限（元）。点「设为不限」再保存可取消。填 0 则每笔正支出都提醒。各周期独立计算。</p>
 ${partial?'<div class="sub budget-partial">'+icon('calendar-range')+numberLabel(partial)+' 笔支出的大致时间跨越本期边界，未计入本期预算。</div>':''}
 <div class="limitgrid" style="--limit-rows:${count};--amount-extra:${extra}px;--limit-field:${field}px">${groups.map(({name,badge,items})=>
  `<section class="card limit-card" aria-label="${E(name)}预算">${limit(name,badge)}${items.map(c=>limit(c.label)).join('')}</section>`
 ).join('')}</div><div class="actions limit-actions"><span class="sub grow">大类和子类分别计算。大致时间完全落在当前周期内才计入。</span>${save}</div>`
}
