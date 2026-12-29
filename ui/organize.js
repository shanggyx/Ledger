'use strict'
// File extraction and the model call are separate. Each submission needs an
// explicit confirmation after the user sees the redacted, paged bill text.
const Organizer=(()=>{
 let active
 function cancel(){
  const task=active
  active=null
  if(task?.id)api.cancelIntake(task.id)
 }
 function current(task){
  return active===task&&dlg.open&&!!$('#organizer')&&state?.session.generation===task.generation
 }
 function unchanged(task){
  return intakeService()===task.provider&&currentDraft()===task.input&&force===task.direction&&
   task.files.length===files.length&&task.files.every((f,i)=>f===files[i])
 }
 function display(title,body,actions=''){
  dialog(title,'<div id="organizer" class="stack">'+body+'</div>',btn('dismiss','取消','','outline')+actions)
 }
 async function open(){
  if(pending||active)return
  const provider=intakeService(),info=state.providers?.find(p=>p.id===provider)
  if(!info?.ready){
   const reason=localOnce?'本次选择了仅用本机识别。请先在记账框恢复模型。':'请先在模型服务中选好并保存已连接的客户端或 API。'
   display('AI 整理账单','<p>'+reason+'</p><p class="sub">当前文字和附件会保留。也可以直接按 Enter，使用常规核对。</p>',localOnce?'':btn('models','模型设置','sliders-horizontal','primary'))
   return
  }
  const input=currentDraft()
  if(!input.trim()&&!files.length)return toast('先输入一段账单或添加附件，再点「AI 整理」。')
  InputLimits.assertBatch(input,files,InputLimits.get(state.prefs))
  const task=active={input,files:files.slice(),direction:force,provider,service:info.label,generation:state.session.generation}
  display('AI 整理账单','<p role="status">正在本机提取可读文字，尚未发送给模型…</p>')
  try{
   const page=await api.import(input,task.files,task.direction,provider,true)
   if(!current(task)){api.cancelIntake(page.id);return}
   task.id=page.id;task.batches=page.batches;task.done=0
   show(task,page)
  }catch(e){
   if(!current(task))return
   cancel()
   display('无法提取账单','<div class="alert">'+E(e.message)+'</div><p class="sub">未调用模型。请检查文件内容，草稿和附件已保留。</p>',btn('examples','格式示例','book-open','outline'))
  }
 }
 function show(task,page){
  const {index,batches,source,context,lines,issues}=page
  const where=task.direction==='in'?'全部计为收入':task.direction==='out'?'全部计为支出':'自动区分收入和支出'
  const preview=[...context.map(s=>'上文　'+s),...lines.map(r=>r.text)].join('\n')
  const controls=batches<=1?'':btn('organizePage','','chevron-left','outline','aria-label="上一批" data-id="-1" '+(index?'':'disabled'))+btn('organizePage','','chevron-right','outline','aria-label="下一批" data-id="1" '+(index+1<batches?'':'disabled'))
  task.index=index
  display('AI 整理账单',`<p>将由 <b>${E(task.service)}</b> 提取日期、说明、金额和分类，${where}。缺失信息会分组询问，你可以一起补或逐笔填。核对后才入账。</p>
   <div class="sub">确认后将发送全部 ${numberLabel(batches)} 批账单文字，含日期和金额，可能计费。已遮盖部分敏感信息，请检查预览。原文件和文件名留在本机。</div>
   ${issues.length?'<div class="alert">'+E(issues.join('\n'))+'</div>':''}
   <div class="org-toolbar flex"><b class="grow clip" title="${E(source)}">${E(source)}</b><span>${index+1} / ${batches} 批</span>${controls}</div>
   <pre class="org-preview" tabindex="0" aria-label="本批将发送的账单文字">${E(preview)}</pre>`,btn('organizeRun','确认发送并整理','sparkles','primary'))
 }
 async function page(id){
  const task=active
  if(!task?.id||task.started)return
  const result=await send('organize',{id:task.id,preview:task.index+Number(id)})
  if(current(task)&&!task.started)show(task,result)
 }
 async function run(){
  const task=active
  if(!task?.id||task.busy||!current(task))return
  if(!unchanged(task)){cancel();dismiss();throw Error('输入或模型已变化，请重新预览')}
  task.busy=task.started=true
  display('AI 正在整理','<div role="status" id="orgStatus"></div><progress aria-label="整理进度"></progress><p class="sub">可随时取消。取消后保留原始输入，已发送的请求可能产生费用。</p>')
  const status=()=>{
   $('#orgStatus').textContent=task.service+' · 第 '+(task.done+1)+' / '+task.batches+' 批，已提取 '+(task.count||0)+' 笔'
   $('#organizer progress').max=task.batches
   $('#organizer progress').value=task.done
  }
  try{
   while(current(task)){
    status()
    const result=await send('organize',{id:task.id,confirmed:true})
    if(!current(task)||result.id!==task.id)return
    task.done=result.done;task.count=result.count
    if(!result.finished)continue
    active=null
    if(!unchanged(task)){
     display('请重新整理','<p>输入或模型发生变化，未提交整理结果。原始输入已保留。</p>')
     return
    }
    if(!result.rows.length){
     display('没有提取到有效流水','<div class="alert">'+E(result.issues.join('\n')||'没有找到能在原文中核实的项目或金额。请检查原文或改用常规识别。')+'</div>',btn('examples','格式示例','book-open','outline'))
     return
    }
    startReview(result)
    return
   }
  }catch(e){
   if(!current(task))return
   task.busy=false
   display('整理中断','<div class="alert">'+E(e.message)+'</div><p>已完成 '+task.done+' / '+task.batches+' 批。可重试当前批，或取消并保留原始输入。</p>',btn('organizeRun','重试当前批','rotate-ccw','primary'))
  }
 }
 return {open,page,run,cancel}
})()
