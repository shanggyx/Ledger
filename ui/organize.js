'use strict'
// Extraction, confirmation, delivery and review are separate. An unfinished
// task belongs to this account. The renderer never writes progress to disk.
const Organizer=(()=>{
 let active,origin
 const serviceFor=id=>state.providers?.find(p=>p.id===id)
 const titleFor=m=>m.done===m.batches?(m.count?'返回核对':'查看结果'):'继续上次整理'
 const totals=m=>m.done+' / '+m.batches+' 批，已提取 '+numberLabel(m.count||0)+' 笔'
 function context(){
  if(!active)return ''
  const {service,phase,cli}=active
  if(!service)return ''
  const name='<strong>'+E(service)+'</strong>'
  if(phase==='paused')return name+' 已暂停，继续前不会发送下一批。'
  if(phase==='error')return name+' 整理中断，等待你选择是否重试。'
  const action=phase==='running'||phase==='pausing'?'本次由 ':'确认后将由 '
  return action+name+' 整理账单文字，含日期和金额。'+(cli?'客户端可能转发至云端并计费。':'可能计费。')+'原文件留在本机。'
 }
 function banner(){
  const box=$('#savedOrganization'),m=state?.organization
  if(!box)return
  box.hidden=!m||!!active
  if(box.hidden){box.replaceChildren();return}
  const done=m.done===m.batches
  box.innerHTML=`<span class="badge">${icon(done?'list-checks':'circle-pause')}</span>
   <div class="grow"><b>${done?(m.count?'整理完成，待核对':'整理完成，未提取到流水'):'整理进度已保存'}</b><span>${totals(m)}</span>
   <div class="sub">${E(modelName(m))} · ${done?'无需再次调用模型':'从第 '+(m.done+1)+' 批继续，无需重新上传'}</div></div>
   <div class="flex">${btn('organizeDiscard','放弃进度','','link')}${btn('organizeResume',titleFor(m),done?'list-checks':'play','outline')}</div>`
  icons()
 }
 function setSaved(m){
  if(!state)return
  state.organization=m
  banner()
 }
 async function discard(){
  const saved=state.organization
  if(!saved||active||dlg.open)return
  if(!await askAgain('放弃这份整理进度？','已完成 '+totals(saved)+'。将永久删除暂存的账单文字、提取结果和已填入的修改。已入账的流水、原文件和当前草稿会保留。','确认放弃',true,'保留进度'))return
  await send('organizeDiscard',{id:saved.id,confirmed:true})
  if(state?.organization?.id===saved.id){origin=null;setSaved(null);toast('已放弃整理进度，原输入保留')}
 }
 function cancel(){
  const task=active
  active=null
  // Cancelling the in-memory preview/handle never deletes a saved batch.
  if(task?.id)api.cancelIntake(task.id)
  if(task){intakeHint();banner()}
 }
 function current(task){
  return active===task&&dlg.open&&!!$('#organizer')&&state?.session.generation===task.generation
 }
 function unchanged(t){
  const info=serviceFor(intakeService())
  return info?.id===t.provider&&info.model===t.model&&(info.destination||'')===t.destination&&info.ready&&currentDraft()===t.input&&
   force===t.originalDirection&&t.files.length===files.length&&t.files.every((f,i)=>f===files[i])
 }
 function display(title,body,actions='',back='取消'){
  dialog(title,'<div id="organizer" class="stack">'+body+'</div>',(back?btn('dismiss',back,'','outline'):'')+actions)
  intakeHint()
 }
 function completed(t,result){
  if(t.guard)finishConfirmation?.(false)
  active=null
  intakeHint();banner()
  if(!result.rows.length){
   display('没有提取到有效流水','<div class="alert">'+E(result.issues.join('\n')||'没有找到能在原文中核实的项目或金额。请检查原文或改用常规识别。')+'</div><p class="sub">未入账。可在记账框中放弃本次进度，再重新整理。</p>',btn('examples','格式示例','book-open','outline'),'返回')
   return
  }
  startReview({...result,keepDraft:t.keepDraft})
 }
 async function open(resume=false,immediate=false){
  if(pending||active||confirmation.open)return
  const saved=state.organization
  if(!resume&&saved){
   display('还有一份整理进度','<p>上次已完成 '+totals(saved)+'。请先继续，或回到记账框放弃进度后再开始新的整理。</p>',btn('organizeResume',titleFor(saved),'play','primary'),'返回')
   return
  }
  if(resume&&!saved)return
  const provider=intakeService(),info=serviceFor(provider),finished=resume&&saved.done===saved.batches
  if(!finished&&!info?.ready){
   const reason=localOnce?'本次选择了仅用本机识别。请先在记账框恢复模型。':'请先在模型服务中选好并保存已连接的客户端或 API。'
   display('AI 整理账单','<p>'+reason+'</p><p class="sub">当前文字、附件和已保存的整理进度都会保留。</p>',localOnce?'':btn('models','模型设置','sliders-horizontal','primary'))
   return
  }
  const input=currentDraft()
  if(!resume){
   if(!input.trim()&&!files.length)return toast('先输入一段账单或添加附件，再点「AI 整理」。')
   InputLimits.assertBatch(input,files,InputLimits.get(state.prefs))
  }
  const t=active={input,files:files.slice(),originalDirection:force,direction:resume?saved.force:force,provider,
   service:finished?'':modelName(info),model:info?.model,destination:info?.destination||'',cli:!provider.endsWith('-api'),
   phase:'loading',generation:state.session.generation,returning:resume,done:0,count:0}
  banner()
  display('AI 整理账单','<p role="status">'+(resume?'正在本机读取加密进度…':'正在本机提取可读文字，尚未发送给模型…')+'</p>')
  try{
   const page=resume?await send('organizeResume',{id:saved.id,intake:provider,input}):await api.import(input,t.files,t.direction,provider,true)
   if(!current(t)){if(page.id)api.cancelIntake(page.id);return}
   if(resume){
    t.keepDraft=!page.sameText||files.length>0&&(origin?.id!==saved.id||origin.files.length!==files.length||!files.every((f,i)=>f===origin.files[i]))
    if(page.finished){completed(t,page);return}
   }
   Object.assign(t,{id:page.id,batches:page.batches,done:page.done||0,count:page.count||0,phase:'preview'})
   if(immediate&&saved.provider===provider&&saved.model===t.model&&(saved.destination||'')===t.destination&&!saved.flight&&page.done===saved.done)return run()
   show(t,page)
  }catch(e){
   if(!current(t))return
   cancel()
   display(resume?'未能打开整理进度':'无法提取账单','<div class="alert">'+E(e.message)+'</div><p class="sub">未调用模型。请检查原输入和设置。</p>',btn('examples','格式示例','book-open','outline'))
  }
 }
 function show(t,page){
  const {index,batches,source,context,lines,issues}=page
  const where=t.direction==='in'?'全部计为收入':t.direction==='out'?'全部计为支出':'自动区分收入和支出'
  const preview=[...context.map(s=>'上文　'+s),...lines.map(r=>r.text)].join('\n')
  const controls=batches-t.done<=1?'':btn('organizePage','','chevron-left','outline','aria-label="上一批" data-id="-1" '+(index>t.done?'':'disabled'))+btn('organizePage','','chevron-right','outline','aria-label="下一批" data-id="1" '+(index+1<batches?'':'disabled'))
  const last=state.organization
  const rerouted=last&&(last.destination||'')!==t.destination
  const different=last&&(last.provider!==t.provider||last.model!==t.model)
  const target=t.destination||(rerouted&&!t.cli?ApiAddress.resolve(t.provider).endpoint:'')
  const notice=different?'上次使用 '+modelName(last)+'。确认后将改用 '+t.service+' 整理剩余批次。':
   rerouted?'请求地址已更改。上次使用'+(last.destination?' '+last.destination:'官方地址')+'，请确认本次的接收地址。':''
  const changed=notice?'<div class="alert">'+E(notice)+'</div>':''
  const intro=t.returning?'从第 '+(t.done+1)+' 批继续，已完成的 '+t.done+' 批不会重发。':'缺失信息会分组询问，核对后才入账。'
  const risk=last?.flight?'上次请求未确认完成，重新发送第 '+(t.done+1)+' 批可能重复计费。':''
  t.index=index
  display(t.returning?'继续上次整理':'AI 整理账单',`<p>将由 <b>${E(t.service)}</b> 提取日期、说明、金额和分类，${where}。${intro}</p>
   ${target?'<div class="sub api-target">实际请求地址　'+E(target)+'</div>':''}
   ${changed}${risk?'<div class="alert">'+risk+'</div>':''}
   <div class="sub">确认后将发送${t.returning?'剩余':'全部'} ${numberLabel(batches-t.done)} 批账单文字，含日期和金额，${t.cli?'客户端可能转发至云端并计费':'可能计费'}。已遮盖部分敏感信息，请检查预览。原文件和文件名留在本机。</div>
   ${issues.length?'<div class="alert">'+E(issues.join('\n'))+'</div>':''}
   <div class="org-toolbar flex"><b class="grow clip" title="${E(source)}">${E(source)}</b><span>${index+1} / ${batches} 批</span>${controls}</div>
   <pre class="org-preview" tabindex="0" aria-label="本批将发送的账单文字">${E(preview)}</pre>
   <div class="sub org-local">${icon('lock-keyhole')}预览文字和进度加密存入本账户，入账或放弃后清除。</div>`,
   btn('organizeRun',t.returning?'确认并继续整理':'确认发送并整理',t.returning?'play':'sparkles','primary'),t.returning?'稍后继续':'取消')
 }
 async function page(id){
  const t=active
  if(!t?.id||t.phase!=='preview')return
  const result=await send('organize',{id:t.id,preview:t.index+Number(id)})
  if(current(t)&&t.phase==='preview')show(t,result)
 }
 function progress(t){
  const paused=t.phase==='paused',pausing=t.phase==='pausing'
  const title=paused?'整理已暂停':pausing?'正在暂停':'AI 正在整理'
  const note=paused?'进度已加密保存。现在可以关闭拾账，稍后从第 '+(t.done+1)+' 批继续。':
   pausing?'正在等待本批结果。保存后自动暂停，不会发送下一批。':
   '每批完成后加密保存。暂停会等本批完成，已发出的请求可能计费。'
  const buttons=paused?btn('organizeContinue','继续整理','play','primary'):
   btn('organizePause',pausing?'暂停中…':'暂停整理','pause','primary',pausing?'disabled':'')
  display(title,`<div class="org-service">${icon(paused?'circle-pause':'sparkles')}<strong>${E(t.service)}</strong></div>
   <div id="orgStatus" role="status" aria-label="${E(t.service)}"><span class="grow"></span><b></b></div>
   <progress aria-label="整理进度"></progress><p class="sub">${note}</p>`,buttons,'稍后继续')
  status(t)
 }
 function status(t){
  const running=t.phase!=='paused'
  $('#orgStatus span').textContent=(running?'第 '+(t.done+1):'已完成 '+t.done)+' / '+t.batches+' 批，已提取 '+numberLabel(t.count)+' 笔'
  $('#orgStatus b').textContent=Math.floor(t.done/t.batches*100)+'%'
  $('#organizer progress').max=t.batches
  $('#organizer progress').value=t.done
 }
 function pause(){
  const t=active
  if(t?.phase!=='running')return
  t.phase='pausing'
  progress(t)
 }
 function resume(){
  if(active?.phase!=='paused')return
  cancel()
  return open(true,true)
 }
 function run(){
  const t=active
  if(!t?.id||!current(t)||!['preview','error'].includes(t.phase))return
  if(!unchanged(t)){dismiss();throw Error('输入或模型已变化，请重新预览')}
  t.phase='running'
  progress(t)
  // Keep a single loop. A pause request does not abort the in-flight request
  // or advance the cursor. The next iteration needs a durable reply.
  return t.running=loop(t)
 }
 async function loop(t){
  try{
   while(current(t)&&t.phase==='running'){
    status(t)
    const result=await send('organize',{id:t.id,confirmed:true,model:t.model,destination:t.destination})
    if(!current(t)||result.id!==t.id)return
    t.done=result.done;t.count=result.count
    if(result.saved){
     if(!t.returning)origin={id:result.saved.id,files:t.files}
     setSaved(result.saved)
    }
    if(result.finished){
     if(t.leaving){t.phase='paused';return}
     if(!unchanged(t)){
      cancel()
      display('请重新核对','<p>输入或模型发生变化，整理结果已保存。请从记账框打开已保存的结果。</p>')
      return
     }
     completed(t,result)
     return
    }
    if(t.phase==='pausing'){
     // Release the transient handle. Even a long pause outlives the 15-minute
     // preview lifetime. Resume reconstructs the job from the saved cursor.
     api.cancelIntake(t.id);t.id=null;t.phase='paused'
     progress(t)
     return
    }
   }
  }catch(e){
   if(!current(t))return
   if(t.guard)finishConfirmation?.(false)
   t.phase='error'
   try{
    const fresh=await send('state')
    if(current(t)&&state.session.generation===fresh.session.generation)setSaved(fresh.organization)
   }catch{}
   if(!current(t))return
   const saved=state.organization
   display('整理中断','<div class="alert">'+E(e.message)+'</div><p><b>'+E(t.service)+'</b> · 已完成 '+totals(t)+'。</p><p class="sub">'+
    (saved?'已保存的批次不会重发。':'未能保存进度，请保留原输入。')+
    '重试当前批可能计费。</p>',btn('organizeRun','重试当前批','rotate-ccw','primary'),saved?'稍后继续':'返回')
  }
 }
 async function leave(quit=false){
  if(confirmation.open||review?.submitting)return false
  const t=active,r=review
  if(t?.leaving||t?.guard)return false
  if(t&&['running','pausing'].includes(t.phase)){
   t.guard=true
   const ok=await askAgain(quit?'暂停整理并退出拾账？':'暂停并返回记账框？',
    t.service+'\n本批完成后将加密保存。下次可以接着整理，已发送的请求可能计费。',
    quit?'暂停并退出':'暂停并返回',false,t.phase==='pausing'?'留在此处':'继续整理')
   t.guard=false
   if(!ok||!current(t)||!['running','pausing','paused'].includes(t.phase))return false
   t.leaving=true
   pause()
   await t.running
   t.leaving=false
   return current(t)&&t.phase==='paused'&&!!state.organization
  }
  if(r?.saved){
   const ok=await askAgain(quit?'暂存核对结果并退出？':'暂存并返回记账框？',
    '将加密保存这 '+numberLabel(r.rows.length)+' 笔整理结果及已填入的修改。下次可直接继续核对，暂不入账。'+(Clarify.pendingAnswer()?'尚未点「填入」的回答不会保存。':''),
    quit?'暂存并退出':'暂存并返回',false,'继续核对')
   if(!ok||r!==review)return false
   r.submitting=true
   try{
    const saved=await send('organizeSave',{id:r.saved.id,rows:r.rows,page:r.page,year:r.year})
    if(r!==review)return false
    setSaved(saved)
    return true
   }finally{r.submitting=false}
  }
  if(r?.ai?.running){
   return confirmStop(r,quit?'停止分类并退出？':'停止分类并返回？','本次尚未入账的分类结果会丢失，文字草稿会保留。已发送的请求可能计费。',quit?'停止并退出':'停止并返回')
  }
  if(quit&&t&&!state.organization)return askAgain('退出拾账？','当前整理尚未保存。文字草稿会保留，附件需要重新选择。','退出拾账',true,'留在此处')
  return true
 }
 return {open,page,run,pause,resume,leave,cancel,discard,banner,context,
  reset(){origin=null},protected:()=>!!(active||review?.saved||review?.ai?.running)}
})()
