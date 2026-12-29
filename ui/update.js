'use strict'
let upgradeUI,doneTimer
const downloadSize=n=>n>0?(n/1048576).toFixed(2)+' MB':'大小待核对'
function updateBadge(){
 const box=$('#upgrade'),next=state?.latest
 if(!next){box.replaceChildren();return}
 const version=E(next.version),kind=next.delta?'增量更新':'完整安装包'
 const hint='点击安装 v'+version+' 并自动重启拾账 · '+kind+' · '+downloadSize(next.bytes)
 box.innerHTML=upgradeUI?btn('quickUpdate',upgradeUI.install?'正在更新…':'正在检查…','download','','disabled'):
  btn('quickUpdate','更新至 v'+version,'arrow-up-circle','','data-id="'+version+'" title="'+hint+'" aria-label="发现新版本，'+hint+'"')
}
function showUpdatePane(html){
 const pane=$('#updatePane'),status=$('#updateStatus'),trigger=$('main [data-do=check]')
 pane.hidden=!html
 pane.innerHTML=html||''
 if(status)status.hidden=!!html
 if(trigger)trigger.disabled=!!html
 if(html)icons()
}
function pendingEdits(){
 if(screen==='budget')return budgetDrafts.size>0||$$('main [data-limit]').some(el=>el.value.trim()!==savedLimit(el.dataset.limit))
 return $$('main .settings input, main .settings select').some(el=>{
  if(el.tagName==='SELECT')return el.value!==(el.querySelector('option[selected]')||el.options[0])?.value
  if(el.type==='checkbox')return el.checked!==el.defaultChecked
  return el.value!==el.defaultValue
 })
}
function startUpgrade(action,version){
 const next=state?.latest
 if(!next||next.version!==version)throw Error('更新信息已改变，请重新检查')
 if(pending||busyAI)throw Error('请等待账单解析或总结结束后再更新')
 if(draftEditor?.composing)throw Error('请先完成当前输入再更新')
 const risks=[]
 if(files.length)risks.push('还有 '+files.length+' 个未入账的附件，重启后需要重新选择。')
 if(budgetDrafts.size||screen==='budget'&&pendingEdits())risks.push('还有未保存的预算，重启后会丢失这些改动。')
 if(screen==='settings'&&pendingEdits())risks.push('当前页有尚未保存的设置，重启后会丢失这些改动。')
 if(risks.length&&action!=='installNow'){
  showUpdatePane(`<div class="flex"><span class="badge warn">${icon('alert-circle')}</span>
   <div class="grow"><h3>更新至 v${E(version)} 前请留意</h3>
    <div class="sub">${next.delta?'增量更新':'完整安装包'} · ${downloadSize(next.bytes)} · 文字草稿将自动保存</div></div>
   ${btn('hideOffer','返回处理','','outline')}${btn('installNow','仍然更新并重启','','primary','data-id="'+E(version)+'"')}</div>
   <p class="upgrade-note">${risks.join(' ')}</p>`)
  return
 }
 return beginUpdate(true)
}
function presentProgress(install){
 clearTimeout(toastTimer);$('#toast').replaceChildren()
 const started=Date.now()
 const initial=install?'正在保存草稿':'正在检查更新'
 const next=state?.latest
 const msg=install&&next?'v'+next.version+' · '+(next.delta?'增量更新':'完整安装包')+' · '+downloadSize(next.bytes)+' · 完成后自动重启':'正在连接 GitHub Releases'
 showUpdatePane(`<div class="flex"><span class="badge">${icon(install?'download':'shield-check')}</span>
 <div class="grow"><h3 id="updatePhase" role="status">${initial}</h3><div class="sub" id="updateDetail">${E(msg)}</div></div><b id="updatePercent">0%</b></div>
 <progress id="updateProgress" aria-labelledby="updatePhase" max="100" value="0"></progress>
 <div class="flex sub"><span class="grow">${install?'更新至 v'+E(next?.version||state.version)+' · 保留本机账户、账本和设置':'当前版本 v'+E(state.version)}</span><span id="elapsed">已用 0 秒</span>${btn('cancelUpdate','取消','','outline')}</div>`)
 upgradeUI={install,started,cancellable:true,cancelled:false,interval:setInterval(()=>{
  if(!upgradeUI||!$('#elapsed'))return
  $('#elapsed').textContent='已用 '+Math.floor((Date.now()-started)/1000)+' 秒'
 },300)}
 main.inert=true
 updateBadge()
 if(state?.latest)icons()
}
function stopProgress(){
 clearInterval(upgradeUI?.interval);upgradeUI=null
 main.inert=false
 showUpdatePane('')
 updateBadge()
 if(state?.latest)icons()
}
function cancelUpdate(){
 if(!upgradeUI?.cancellable||upgradeUI.cancelled)return
 upgradeUI.cancelled=true
 $('#updatePhase').textContent='正在取消'
 $('#updateDetail').textContent='正在停止网络请求和文件读取。'
 $('[data-do=cancelUpdate]').disabled=true
 api.cancelUpdate()
}
function upgraded(version){
 if(state)state.updateStatus={version,status:'ready'}
 clearTimeout(doneTimer)
 const box=$('#updateDone')
 box.innerHTML='<span class="badge">'+icon('check')+'</span><div class="grow"><b>已更新至 v'+E(version)+'</b><div class="sub">拾账已重新打开</div></div>'+(state?btn('updates','更新日志','','link'):'')+btn('closeDone','','x','','aria-label="关闭更新提示"')
 box.hidden=false;icons()
 doneTimer=setTimeout(()=>{box.hidden=true},10000)
}
function showProgress(info){
 if(info.done){upgraded(info.version);return}
 if(!upgradeUI||!$('#updateProgress'))return
 if(upgradeUI.cancelled&&info.cancellable!==false)return
 if(info.cancellable===false)upgradeUI.cancelled=false
 const {phase,detail,percent,cancellable}=info
 const value=Math.min(100,Math.max(0,Math.floor(percent)))
 $('#updatePhase').textContent=phase
 $('#updateDetail').textContent=detail
 $('#updatePercent').textContent=value+'%'
 $('#updateProgress').value=value
 upgradeUI.cancellable=cancellable!==false
 const button=$('[data-do=cancelUpdate]')
 button.disabled=!upgradeUI.cancellable
 button.hidden=!upgradeUI.cancellable
}
api.updateProgress(showProgress)
async function beginUpdate(install){
 if(upgradeUI)return
 const next=state?.latest
 if(install&&!next)throw Error('请重新检查更新')
 presentProgress(install)
 try{
  if(install)await flush()
  else state.checked=false
  if(!upgradeUI)return
  if(upgradeUI.cancelled){stopProgress();return toast('已取消更新')}
  if(install){
   await send('install',{version:next.version,delta:next.delta,hash:next.hash,confirmed:true})
   return
  }
  const refreshed=await send('check')
  if(!upgradeUI)return
  if(!state||state.session.generation!==refreshed.session.generation)return stopProgress()
  state.latest=refreshed.latest;state.checked=true
  stopProgress()
  if(screen==='updates')render(true)
  toast(state.latest?'检测到可用版本 v'+state.latest.version:'已是最新版本 v'+state.version)
 }catch(e){
  if(!upgradeUI||!state)return
  const cancelled=upgradeUI.cancelled||e.message.includes('已取消')
  if(!cancelled||!install){state.latest=null;state.checked=false}
  stopProgress()
  if(screen==='updates')render(true)
  if(cancelled)return toast('已取消更新')
  showUpdatePane(`<div class="flex"><span class="badge warn">${icon('alert-circle')}</span>
   <div class="grow" role="alert"><h3>${install?'暂未安装更新':'检查更新失败'}</h3><div class="sub">${E(e.message)}</div></div>
   ${btn('hideOffer','关闭','','outline')}${btn('retryCheck','重新检查','refresh-cw','primary')}</div>`)
 }
}
