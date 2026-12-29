'use strict'
// Ask once for a set of like transactions. The source and answers stay
// local. Returning to the editor can save answers in the encrypted progress.
const Clarify=(()=>{
 const panel=$('#clarifications'),size=5
 const titles={note:'这是什么项目？',kind:'这是收入还是支出？',amount:'每笔金额是多少？',label:'这些流水属于哪一类？'}
 let task
 function eligible(r){return Gaps.pending(r)&&(!r.blocked||r.dateOnlyError)}
 function start(){
  if(!review?.organized||task||!review.rows.some(eligible))return false
  task={owner:review,step:0,phase:0,queue:[],index:0,y:dlg.querySelector('.inside').scrollTop}
  next()
  return true
 }
 function next(){
  while(task.index>=task.queue.length){
   if(task.phase>=Gaps.order.length){close(true,true);return}
   task.queue=Gaps.groups(review.rows,Gaps.order[task.phase++])
   task.index=0
  }
  const group=task.queue[task.index++]
  task.step++
  task.group=group
  task.page=0
  task.individual=group.field==='note'&&group.rows.length>1
  task.shared=''
  task.answers=new Map()
  render()
 }
 function control(id,field,r,v,aria){
  const attrs=`id="${id}" aria-label="${aria}" data-answer="${id}"`
  if(field==='note')return `<input ${attrs} value="${E(v)}" autocomplete="off" maxlength="180" placeholder="例如 地铁">`
  if(field==='amount')return `<div class="answer-price"><input ${attrs} value="${E(v)}" autocomplete="off" inputmode="decimal" placeholder="金额或算式，如 12×2+3" aria-describedby="${id}-total"><output for="${id}" id="${id}-total" class="amount-result" hidden></output></div>`
  const opts=field==='kind'?kindOpts(v):categoryOptions(r.kind,v)
  return `<select ${attrs}><option value="" ${v?'':'selected'}>请选择${Gaps.names[field]}</option>${opts}</select>`
 }
 function render(){
  const {group:{field,rows},page,individual,answers,shared}=task,n=rows.length,first=rows[0]
  const form=individual?'逐笔填写，空着的记录先跳过。':field==='amount'&&n>1?'填写每一笔的金额，不要填合计。金额不同可切换到「逐笔填写」。':n>1?'相同答案可一起填，有例外可切换到「逐笔填写」。':'只补充缺失的信息，原有内容会保留。'
  const scope=first.note||'说明缺失'
  const title=field==='label'&&n===1?'这笔流水属于哪一类？':field==='amount'&&n===1?'这笔金额是多少？':titles[field]
  const tabs=n>1?'<div class="seg" role="group" aria-label="填写方式">'+[['shared','统一填写'],['individual','逐笔填写']].map(([k,l])=>{
   const sel=individual===(k==='individual')
   return btn('answerMode',l,'',sel?'sel':'','data-id="'+k+'" aria-pressed="'+sel+'"')
  }).join('')+'</div>':''
  const kind=first.gaps.includes('kind')?'方向待定':first.kind==='in'?'收入':'支出'
  const source=E((first.note?scope+' · ':'')+kind)
  const from=page*size,pages=Math.ceil(n/size)
  const items=rows.slice(from,from+size).map((r,i)=>{
   const idx=from+i,when=r.at?B.Time.format(r):'日期待定'
   const where=E(r.source+' · 第 '+r.originLine+' 行')
   const money=r.amount!==''?'¥'+E(r.amount):'金额待补'
   const more=E(r.snippet||r.note)
   return `<div class="answer-row"><div class="answer-origin">
     <div class="flex"><b>${E(when)}</b><span class="clip sub" title="${where}">${where}</span></div>
     <div class="answer-sample" title="${more}">${more}</div>
     ${field==='amount'&&r.formulaIssue?'<div class="sub danger">'+E(r.formulaIssue)+'</div>':''}
    </div>${individual?control('gap-'+idx,field,r,answers.get(idx)||'','第 '+(idx+1)+' 笔'+Gaps.names[field]):field==='amount'?'':'<b class="answer-money">'+money+'</b>'}</div>`
  }).join('')
  const pager=pages<=1?'':`<div class="answer-pager flex">${btn('answerPage','','chevron-left','outline','aria-label="上一页" data-id="-1" '+(page?'':'disabled'))}${page+1} / ${pages}${btn('answerPage','','chevron-right','outline','aria-label="下一页" data-id="1" '+(page+1<pages?'':'disabled'))}</div>`
  const single=individual?'':fieldLabel(field,control('gap-all',field,first,shared,Gaps.names[field]))
  panel.innerHTML=`<div class="cardhead"><h2 id="answersTitle" class="grow">${title}</h2>${btn('answerClose','','x','','aria-label="返回核对"')}</div>
   <section class="inside">
    <div class="answer-topic flex"><span>第 ${numberLabel(task.step)} 组</span><b class="grow clip" title="${source}">${source} · ${numberLabel(n)} 笔</b>${tabs}</div>
    <div class="sub" id="answerHelp">${form}</div>
    <div class="answer-examples">${items}${pager}</div>${single}
    <div class="answer-tip sub">${icon('lock-keyhole')}回答仅在本机使用，核对后再入账。</div>
   </section><div class="message" id="answerError" role="alert"></div>
   <div class="actions">${btn('answerClose','返回核对','','link')}<span class="grow"></span>${btn('answerSkip','跳过这组','','outline')}${modalButton('answerApply','填入')}</div>`
  dlg.classList.add('behind-time')
  if(!panel.open)panel.showModal()
  icons()
  if(field==='amount')panel.querySelectorAll('[data-answer]').forEach(previewAmount)
  update()
  panel.querySelector('[data-answer]')?.focus({preventScroll:true})
 }
 function fieldLabel(key,html){
  const name={kind:'收支方向',amount:'每笔金额（元）',note:'项目说明',label:'分类'}[key]
  return field(name,html)
 }
 function update(){
  const count=task.individual?task.answers.size:task.group.rows.length
  const el=panel.querySelector('[data-do=answerApply]')
  el.textContent=count?'填入 '+numberLabel(count)+' 笔':'填入'
  el.disabled=!count||!task.individual&&!task.shared.trim()
  $('#answerError').textContent=''
 }
 function input(e){
  const id=e.target.dataset.answer
  if(!id||!task)return
  if(task.group.field==='amount')previewAmount(e.target)
  const v=e.target.value
  if(id==='gap-all')task.shared=v
  else{
   const i=Number(id.slice(4))
   if(v.trim())task.answers.set(i,v)
   else task.answers.delete(i)
  }
  update()
 }
 function close(resume=false,dates=false){
  if(!task)return
  const {owner,y}=task
  task=null
  panel.close()
  panel.replaceChildren()
  dlg.classList.remove('behind-time')
  if(!resume||review!==owner)return
  Batch.mark(review.rows,state.rows)
  review.tally=Batch.tally(review.rows,state.rows,state.limits,state.periodLimits)
  drawReview()
  dlg.querySelector('.inside').scrollTop=y
  if(!dates||!askForDates())beginSuggestions()
 }
 function pendingAnswer(){
  return !!task&&(!!task.shared.trim()||task.answers.size>0)
 }
 async function action(name,id){
  if(name==='answerOpen'){
   if($('#reviewYear')&&+val('reviewYear')!==review.year)throw Error('请先应用年份或还原原值')
   return start()
  }
  if(!task||task.owner!==review)return
  try{
   if((name==='answerClose'||name==='answerSkip')&&pendingAnswer()){
    const owner=task
    if(!await askAgain('还有回答未填入','已填写的内容还没有应用到流水，离开会丢失这组回答。',name==='answerSkip'?'放弃并跳过':'放弃并返回',true,'继续填写')||task!==owner)return
   }
   if(name==='answerClose')return close(true)
   if(name==='answerSkip')return next()
   if(name==='answerPage')task.page+=Number(id)
   if(name==='answerMode'){
    const individual=id==='individual'
    if(task.individual===individual)return
    task.individual=individual
    if(individual&&!task.answers.size&&task.shared.trim()){
     task.group.rows.forEach((_,i)=>task.answers.set(i,task.shared))
    }
   }
   if(name==='answerApply'){
    const {group,answers,shared,individual}=task
    Gaps.apply(group,individual?answers:group.rows.map((_,i)=>[i,shared]),review.choices)
    return next()
   }
   render()
  }catch(e){$('#answerError').textContent=e.message}
 }
 panel.addEventListener('input',input)
 panel.addEventListener('cancel',e=>{e.preventDefault();action('answerClose')})
 return {start,close,action,eligible,pendingAnswer}
})()
