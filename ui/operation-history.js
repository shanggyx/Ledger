'use strict'
const OperationsUI=(()=>{
 const labels={time:'时间',category:'收支分类',note:'说明',amount:'金额',learn:'分类记忆'}
 const states={restored:'已恢复',undone:'已撤回',missing:'已删除',same:'内容未变',superseded:'后续已改动，请先撤回较新的修改'}
 let view,editor,request=0
 const param=id=>'data-id="'+E(id)+'"'
 function reset(){request++;view=editor=null}
 function back(){
  if(!editor)return false
  dlg.className=''
  dlg.replaceChildren(...editor)
  reset()
  return true
 }
 function values(row){
  return {time:B.Time.format(row,false,true)+(row.timing?.basis?' · '+row.timing.basis:''),
   amount:B.money(row.amount),category:(row.kind==='in'?'收入':'支出')+' · '+B.cat(row.label).group+' / '+row.label,
   note:row.note,learn:row.learn?'记住':'不记住'}
 }
 function summary(row){
  const v=values(row)
  return `<div class="op-line"><b>${E(row.note)}</b><strong>${row.kind==='in'?'+':'−'}${v.amount}</strong></div>
   <div class="sub">${E(B.Time.format(row))}　${E(v.category)}　${E(row.source)}</div>`
 }
 function differences({keys,before,after}){
  if(!keys.length)return ''
  const a=values(before),b=values(after)
  return '<div class="op-diff">'+keys.map(k=>`<div><span>${labels[k]}</span><span>${E(a[k])}</span>${icon('arrow-right')}<b>${E(b[k])}</b></div>`).join('')+'</div>'
 }
 function card(item){
  const {id,action,at,before,after,status}=item,r=after||before
  const name={edit:'修改',remove:'删除',restore:'恢复',revert:'单独撤回',undo:!after?'撤回恢复':!before?'撤回删除':'撤回上一步'}[action]
  const time=at?new Date(at).toLocaleString('zh-CN',{hour12:false}):'旧版未记录操作时间'
  const actionText=status==='restore'?'恢复流水':status==='revert'?'撤回这次修改':''
  return `<article class="op-item">
   <div class="op-meta"><b>${name}</b>${E(time)}<span class="grow"></span>${states[status]||''}</div>
   ${summary(r)}${differences(item)}
   <div class="op-links">${view.id?'':btn('historyRow','这笔的历史','','link',param(r.id))}
   ${actionText?btn('historyPreview',actionText,status==='restore'?'rotate-ccw':'undo-2','outline',param(id)):''}</div>
  </article>`
 }
 async function show(options){
  const seq=++request,revision=state.revision
  const data=await send('historyList',{...options,revision})
  if(seq!==request||!state||state.revision!==revision)return
  if(options.fromEditor&&!editor)editor=Array.from(dlg.childNodes)
  view={...options,page:data.page,revision}
  const tool=view.id?(data.current?'<div class="op-current"><small>当前流水</small>'+summary(data.current)+'</div>':'<p class="sub">这笔流水目前不在账本中。</p>'):
   `<div class="op-tools">
    ${btn('historyAll','全部操作','',view.deleted?'outline':'primary')}
    ${btn('historyDeleted','已删除','',view.deleted?'primary':'outline')}
    <input id="opQuery" maxlength="180" type="search" aria-label="搜索操作历史" placeholder="搜说明、金额、日期或分类" value="${E(view.query||'')}">
    ${btn('historySearch','搜索','search','outline')}</div>`
  const list=data.items.map(card).join('')||empty(view.id?'这笔流水暂无修改记录':view.query?'没有匹配的操作':view.deleted?'暂无可恢复的流水':'暂无修改或删除记录','history')
  const footer=(view.parent?btn('historyReturn','返回列表','arrow-left','outline'):'')+
   '<span class="sub grow">共 '+data.count+' 条</span>'+(data.count>data.size?pager(data.page,data.count,data.size,'historyPage'):'')+
   btn('dismiss',editor?'返回编辑':'关闭','','outline')
  dialog(view.id?'单笔操作历史':'操作历史',tool+'<div class="op-caption">按操作时间倒序，覆盖全部账期。旧版仅显示当时保留的记录。</div>'+list,footer,true)
  dlg.classList.add('op-panel')
  if($('#opQuery'))$('#opQuery').onkeydown=e=>{
   if(e.key==='Enter'&&!e.isComposing){e.preventDefault();dlg.querySelector('[data-do=historySearch]').click()}
  }
 }
 async function preview(eventId){
  const seq=++request
  const plan=await send('historyPreview',{eventId,revision:view.revision})
  if(seq!==request||!dlg.open)return
  const restore=plan.action==='restore',title=restore?'恢复这笔流水':'撤回这次修改'
  const skipped=plan.skipped?.length?'<p class="alert">保留后来修改的'+plan.skipped.map(k=>labels[k]).join('、')+'。</p>':''
  const content=restore?summary(plan.after):summary(plan.before)+(differences(plan)||'<p class="sub">这次修改已没有数值差异，仅标记为已撤回。</p>')+skipped
  const hint=restore?'按删除前的内容恢复。':'仅还原上面列出的变动，其他流水保持原样。'
  const warn=editor?'确认后将关闭编辑并放弃尚未保存的输入。':''
  dialog(title,'<div class="stack">'+content+'<p class="sub">'+hint+'统计和预算将同步更新，受影响的旧总结需重新生成。'+warn+'</p>'+
   (plan.protected?proof('操作后这笔流水的'):'')+'</div>',btn('historyBack','返回历史','','outline')+
   btn('historyApply',restore?'确认恢复':'确认撤回','','primary',param(eventId)))
 }
 async function handle(action,id){
  if(action==='historyOpen')return show({})
  if(action==='historyEntry')return show({id:selectedId,fromEditor:true})
  if(!view||view.revision!==state.revision)throw Error('账本已更新，请重新打开操作历史')
  switch(action){
   case 'historyAll':case 'historyDeleted':case 'historySearch':
    return show({query:val('opQuery').trim(),deleted:action==='historySearch'?view.deleted:action==='historyDeleted'})
   case 'historyPage':return show({...view,page:view.page+Number(id)})
   case 'historyRow':return show({id,parent:view})
   case 'historyReturn':return show(view.parent)
   case 'historyPreview':return preview(id)
   case 'historyBack':return show(view)
   case 'historyApply':return change(action,{eventId:id,confirmed:true,proof:val('proof')},'流水已更新，统计和预算已同步')
  }
 }
 return {handle,back,reset}
})()
