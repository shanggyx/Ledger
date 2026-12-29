'use strict'
let closingWindow=false
async function dismissByUser(){
 if(await Organizer.leave())dismiss()
}
async function closeWindow(){
 if(closed||closingWindow)return
 closingWindow=true
 try{
  if(!await Organizer.leave(true))return
  await flush()
  closed=true
  api.window('flushed')
 }finally{closingWindow=false}
}
async function click(action,id,button){
 if(['min','max','close'].includes(action))return api.window(action)
 // Also reject queued clicks from the page behind a modal during a render.
 if(confirmation.open)return
 if(Organizer.protected()&&dlg.open&&(!button?.closest('dialog[open]')||review?.submitting))return
 if(moving){if(action==='cancelMove'||action==='dismiss')cancelMove();return}
 if(action==='closeDone'){$('#updateDone').hidden=true;return}
 if(action==='cancelUpdate'||action==='dismiss'&&upgradeUI)return cancelUpdate()
 if(upgradeUI)return toast(upgradeUI.cancellable?'请先完成或取消更新':'安装正在进行，请稍候')
 if(action==='hideOffer')return showUpdatePane('')
 if(action==='retryCheck')return beginUpdate(false)
 if(action==='updates')$('#updateDone').hidden=true
 if(action==='dismiss')return dismissByUser()
 if(action.startsWith('answer'))return Clarify.action(action,id)
 if(action.startsWith('when'))return whenAction(action,id)
 if(action==='quick'){await send('useSaved',{name:button.dataset.name});return boot()}
 if(action==='recover'||action==='login'){authMode=action==='recover'?'resetPassword':'login';return login()}
 if(!state)return
 if(action==='collapse'){
  localStorage.fold=document.body.classList.toggle('fold')?'1':'0';return
 }
 if(action==='back'||action==='forward')return move(action)
 if(action==='nav')return go(id)
 if(action==='budgetPeriod')return switchBudget(id)
 if(action==='budget')return go('budget',id)
 if(['reports','archive','updates'].includes(action))return go(action)
 if(action==='schedule'||action==='models'||action==='security'){
  if(dlg.open)dismiss()
  return go('settings',action==='models'?'ai':action==='security'?'security':'general')
 }
 if(action==='tab'||action==='list')return go('home',id||'list')
 if(action==='roughList'){go('home','list');partialOnly=true;renderList();return}
 if(action==='roughClear'){partialOnly=false;page=0;renderList();return}
 if(action==='new')return focusEntry()
 if(action==='import')return openImport()
 if(action==='importType')return importType(id)
 if(action==='chooseFiles')return $('#importFiles').click()
 if(action==='pick')return $('#files').click()
 if(action==='detach'){files.splice(+id,1);return chips()}
 if(action==='search'||action==='filterGroup'){
  if(!validPeriod()){at=B.stamp();unit='month'}
  go('home','list')
  if(action==='search'){allTime=true;render();$('#query').focus()}
  else{group=id;render()}
  return
 }
 if(action==='unit'||action==='prev'||action==='next'||action==='today'){
  if(action==='unit'){
   if(id==='custom'&&unit!=='custom'){const [a,b]=span();from=a.slice(0,10);to=b.slice(0,10)}
   unit=id;if(unit==='live')at=B.precise()
  }else if(action==='today'){at=B.stamp();if(unit==='custom')unit='day'}
  else at=B.shift(at,unit,action==='prev'?-1:1)
  page=0;activeReport='';allTime=partialOnly=false;return render(true)
 }
 if(action==='page'){page+=Number(id);renderList();main.scrollTop=0;return}
 if(action==='preview')return preview()
 if(action==='organize')return Organizer.open()
 if(action==='organizePage')return Organizer.page(id)
 if(action==='organizeRun')return Organizer.run()
 if(action==='organizePause')return Organizer.pause()
 if(action==='organizeContinue')return Organizer.resume()
 if(action==='organizeResume')return Organizer.open(true)
 if(action==='organizeDiscard')return Organizer.discard()
 if(action==='restoreModel'){localOnce=false;intakeHint();return}
 if(['examples','exampleType','copyExample','template','useLocal'].includes(action))return exampleAction(action,id)
 if(action==='changeWorkspace')return changeWorkspace()
 if(action==='browseWorkspace')return browseWorkspace()
 if(action==='prepareWorkspace')return prepareWorkspace()
 if(action==='inputCaps')return go('settings','input')
 if(action==='saveCaps')return saveInputCaps()
 if(action==='defaultCaps'){for(const [key,v] of Object.entries(InputLimits.defaults))$('#cap-'+key).value=v;return}
 if(['all','none','reviewPage','accept','yearApply','unchecked','stopSuggest','retrySuggest'].includes(action))return reviewAction(action,id)
 if(action==='entryTime')return openEntryTime()
 if(action==='edit'||action==='manual')return edit(id)
 if(action==='saveEntry'){
  const item={id:selectedId,kind:val('editKind'),note:val('note'),amount:AmountMath.read(val('amount')).amount,at:val('when'),timing:entryTiming||null,second:entrySecond,label:val('label'),learn:checked('learn')}
  return selectedId?change('edit',{...item,proof:val('proof')},'流水已修改'):change('add',{items:[item]},'已入账')
 }
 if(action==='delete'){
  const r=state.rows.find(r=>r.id===selectedId)
  dialog('删除流水','<div class="stack"><p>'+E(r.note)+'　'+B.money(r.amount)+'</p>'+proof('待删除的')+'</div>',btn('dismiss','取消','','outline')+modalButton('confirmDelete','确认删除'));return
 }
 if(action==='confirmDelete')return change('remove',{confirmed:true,id:selectedId,proof:val('proof')},'已删除')
 if(action==='undo')return undo()
 if(action==='confirmUndo')return change('undo',{confirmed:true,proof:val('proof')},'已撤回，相关统计已更新')
 if(action==='unsetLimit')return unsetLimit(button)
 if(action==='saveLimits')return saveBudgets()
 if(action==='mode'){mode=id;activeReport='';return render(true)}
 if(action==='generate')return generate()
 if(action==='openReport')return openReport(id)
 if(action==='export'||action==='csv'){
  const rep=currentReport(),dest=await send('export',{format:action,id:rep.id,span:rep.span,mode:rep.mode})
  if(dest)toast('已保存到 '+dest)
  return
 }
 if(action==='bell')return dialog('记账提醒',`<p>${state.reminder?'今天还没有流水，记得补记。':state.prefs.remind?'已开启每日 '+state.prefs.time+' 提醒。今天暂无待处理提醒。':'每日提醒已关闭。'}</p>`,btn('schedule','提醒设置','','outline')+(state.reminder?modalButton('ack','忽略今天'):modalButton('dismiss','知道了')))
 if(action==='ack')return change('ack',{},'已忽略今日提醒')
 if(action==='account')return account()
 if(action==='logout'){
  const note='将退出「'+state.session.name+'」。账本和文字草稿会保留。'+(files.length?'未入账的附件需要重新选择。':'')+(state.session.saved?'已记住的快捷登录仍有效，可在账户设置中清除。':'')
  if(!await askAgain('确认退出登录？',note,'退出登录',false))return
  await flush();await send('logout',{confirmed:true});dismiss();resetView();return boot()
 }
 if(['addAccount','password','recovery','rememberLogin'].includes(action))return accountForm(action)
 if(action==='accountSubmit')return accountSubmit(id)
 if(action==='forget'){
  if(!await askAgain('清除快捷登录凭据？','将移除「'+state.session.name+'」在本机保存的快捷登录凭据，下次需要输入密码。账本和登录密码不会删除。','清除凭据'))return
  state.session=await send('forgetPassword',{confirmed:true});render(true);return toast('已清除快捷登录凭据')
 }
 if(action==='setting'){setting=id;return render()}
 if(action==='saveGuard'){
  const replacing=state.prefs.verify==='pin'
  if(replacing&&!await askAgain('确认更改验证方式？','已设置的独立数字码将失效，无法找回。账本和登录密码不受影响。','确认更改'))return
  return change('guard',{confirmed:replacing,proof:val('guardPassword'),verify:val('verify'),pin:val('pin')},'验证方式已更新')
 }
 if(action==='saveGeneral'){
  if(checked('autoAI')&&state.prefs.provider==='local')throw Error('请先在模型服务中选择外部模型')
  return change('prefs',{remind:checked('remind'),time:val('time'),frequency:val('frequency'),autoAI:checked('autoAI'),automatic:checked('automatic')})
 }
 if(action==='saveAI'){
  await change('model',{provider:val('provider')},'已保存，记账分类和总结将使用同一服务')
  localOnce=false;intakeHint()
  return
 }
 if(action==='client'){
  const item=state.providers.find(p=>p.id===id)
  return dialog(item.label+' 路径','<div class="stack">'+field('本机可信 CLI 文件的完整路径','<input id="clientPath" value="'+E(item.custom)+'" placeholder="留空自动检测">')+'<p class="sub">仅填写命令行程序的 EXE 文件路径，不含参数。Cursor、Gemini、Antigravity 也支持 Node.js 脚本入口。请勿填写图形客户端。</p></div>',btn('dismiss','取消','','outline')+btn('saveClient','保存路径','','primary','data-id="'+id+'"'))
 }
 if(action==='saveClient'){
  const client=state.providers.find(p=>p.id===id),location=val('clientPath').trim()
  const removing=!!client.custom&&client.custom!==location
  if(removing&&!await askAgain('更改已保存的客户端路径？',client.label+' 原有的手动路径会被移除。不会删除电脑上的程序。',location?'替换路径':'清除路径'))return
  return change('client',{id,location,confirmed:removing},'已更新客户端路径')
 }
 if(action==='apiKey')return apiKey(id)
 if(action==='saveKey'||action==='clearKey'){
  const clear=action==='clearKey',provider=state.providers.find(p=>p.id===id)
  const verb=clear?'清除':'替换'
  if(!clear&&!val('secret').trim())throw Error('请输入完整密钥')
  const sensitive=clear||provider.temporary
  if(sensitive&&!await askAgain(verb+' '+provider.label+' 密钥？','此账户保存的原密钥将无法恢复。不会撤销服务商处的密钥，也不改动系统环境变量。'+(clear?'如环境变量中仍有密钥，将继续使用该密钥。':''),verb+'密钥'))return
  return change('key',{id,key:clear?'':val('secret'),model:val('model'),clear,confirmed:!!sensitive},clear?'已清除保存的密钥':'模型配置已更新')
 }
 if(action==='check')return beginUpdate(false)
 if(action==='quickUpdate'||action==='installNow')return startUpgrade(action,id)
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('button[data-do]')
 if(!b||b.disabled||b.dataset.busy)return
 b.dataset.busy='1'
 try{await click(b.dataset.do,b.dataset.id||'',b)}
 catch(e){error(e)}
 finally{delete b.dataset.busy}
})
document.addEventListener('input',e=>{
 const id=e.target.id
 if(['username','pass'].includes(id)&&$('#strength')){
  const level=passwordStrength(val('pass'),val('username'))
  $('#strength').textContent=['至少 '+PASSWORD_MIN_LENGTH+' 位，混合三类字符，避开过多重复、账户名和常用口令','密码强度合格','密码强度良好'][level]
  $('#strength').classList.toggle('green',level>0)
 }
 if(id==='query'){q=e.target.value;page=0;renderList()}
 if(e.target.matches('input[data-limit]'))limitFeedback(e.target)
})
document.addEventListener('change',e=>{
 const v=e.target.value,id=e.target.id
 if(id==='verify')$('#pinBox').hidden=v!=='pin'
 if(id==='force')force=v
 if(id==='remember')$('#days').disabled=!e.target.checked
 if(['at','from','to','hour'].includes(id)){
  if(id==='at')at=(v||B.stamp().slice(0,10))+at.slice(10)
  if(id==='from')from=v
  if(id==='to')to=v
  if(id==='hour')at=at.slice(0,11)+v+':00'
  activeReport='';allTime=partialOnly=false;page=0;render(true)
 }
 if(['sort','kind','group','allTime'].includes(id)){
  if(id==='allTime')partialOnly=false
  sort=val('sort');kind=val('kind');group=val('group');allTime=checked('allTime');page=0;renderList()
 }
})
function requestPanelClose(){
 if(moving)cancelMove()
 else if(upgradeUI)cancelUpdate()
 else dismissByUser().catch(error)
}
// Repeated native Escape can deliver a *non-cancelable* dialog cancel event.
// The three protected dialogs opt out of native closure. Route each key to
// the topmost dialog before the browser can close the underlying task.
window.addEventListener('keydown',e=>{
 if(e.key!=='Escape'||e.isComposing)return
 const answers=$('#clarifications').open
 if(!confirmation.open&&(whenPickerPanel.open||!answers&&!dlg.open))return
 e.preventDefault()
 e.stopPropagation()
 if(e.repeat)return
 if(confirmation.open)finishConfirmation?.(false)
 else if(answers)Clarify.action('answerClose').catch(error)
 else requestPanelClose()
},true)
document.addEventListener('keydown',e=>{
 if(Organizer.protected()){
  const key=e.key.toLowerCase()
  if(key==='f5'||e.ctrlKey&&['r','w'].includes(key)||e.altKey&&['arrowleft','arrowright'].includes(key)){
   e.preventDefault()
   if(key==='w'&&!e.repeat&&!confirmation.open)api.window('close')
   return
  }
  if(e.repeat&&['escape','enter',' '].includes(key)){e.preventDefault();return}
 }
 if(confirmation.open){if(e.repeat&&e.key==='Enter')e.preventDefault();return}
 if(whenPickerPanel.open||$('#clarifications').open)return
 if(e.isComposing||e.repeat)return
 if(e.key==='Escape'&&!dlg.open&&!$('#updatePane').hidden){
  e.preventDefault();return upgradeUI?cancelUpdate():showUpdatePane('')
 }
 if(dlg.open){
  if(e.key==='Enter'&&e.target.matches('input:not([type=checkbox])')&&!dlg.classList.contains('wide')){e.preventDefault();dlg.querySelector('.actions .primary')?.click()}
  return
 }
 if(!state)return
 const k=e.key.toLowerCase()
 const action=e.ctrlKey&&!e.shiftKey?({b:'collapse',n:'new',k:'search',z:e.target.closest('input,textarea,[contenteditable]')?null:'undo'})[k]:e.altKey?({arrowleft:'back',arrowright:'forward'})[k]:null
 if(action){e.preventDefault();click(action).catch(error)}
})
for(const evt of ['dragover','drop'])document.addEventListener(evt,e=>e.preventDefault())
dlg.addEventListener('cancel',e=>{
 // The file picker's cancel event bubbles. Keep the guide open on picker cancel.
 if(e.target!==dlg)return
 e.preventDefault()
 requestPanelClose()
})
api.listen(async reason=>{
 try{
  if(reason==='flush'){await closeWindow();return}
  if(reason==='lock'){if(upgradeUI)stopProgress();finishConfirmation?.(false);dismiss();return boot()}
  if(!state||upgradeUI&&reason==='update')return
  const fresh=await send('state')
  if(!state||state.session.generation!==fresh.session.generation)return
  state=fresh;nav();icons();intakeHint();Organizer.banner()
  if(reason==='update'&&screen==='updates'&&!upgradeUI&&$('#updatePane')?.hidden)render(true)
  if(reason==='summary'){
   if(screen==='archive'&&!dlg.open)render(true)
   toast('定期总结已保存到历史')
  }
 }catch(e){error(e)}
})
function refreshLive(){
 refreshBudgetDay()
 if(upgradeUI||!state||unit!=='live'||pinned()||busyAI||dlg.open||confirmation.open||!['home','reports'].includes(screen))return
 const next=B.precise()
 if(next===at)return
 const changed=next<at||next.slice(0,16)!==at.slice(0,16)||+new Date(next)>=nextLiveChange
 at=next
 const clock=$('.live')
 if(clock)clock.textContent='最近 5 分钟 · '+clockLabel(span())
 if(!changed)return
 if(screen==='reports'){
  const picked=$('.report .picked')?.dataset.filter,y=main.scrollTop
  render(true)
  if(picked)$$('.report [data-filter]').find(el=>el.dataset.filter===picked)?.click()
  main.scrollTop=y;return
 }
 nextLiveChange=B.liveChange(state.rows,at)
 // Update totals without replacing the text field, pending composition or selection.
 if(tab==='list'){renderList();return}
 const frame=document.createElement('template')
 frame.innerHTML=home(false)
 for(const name of ['.hero','.grid','#whenPartial']){
  const next=frame.content.querySelector(name)
  if(next)main.querySelector(name)?.replaceWith(next)
 }
 icons()
}
setInterval(refreshLive,1000)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshLive()})
sizeControl($('#split'),'side',185,326,218)
boot().finally(()=>api.ready())
