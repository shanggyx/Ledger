'use strict'
let upgradeUI,doneTimer
const downloadSize=n=>n>0?(n/1048576).toFixed(2)+' MB':'大小待核对'
function showUpdatePane(html){
 const pane=$('#updatePane')
 if(!pane)return
 pane.hidden=!html
 pane.innerHTML=html||''
 $('#updateStatus').hidden=!!html
 const trigger=$('main [data-do=check]')
 if(trigger)trigger.disabled=!!html
 if(html){main.scrollTop=0;icons()}
}
function askToUpgrade(){
 if(!state.latest)throw Error('请重新检查更新')
 const next=state.latest
 const about=next.delta?'增量安装将在本页进行，安装完成后自动重启拾账。':'需替换运行时。下载完成后拾账将暂时关闭，安装完成后自动打开。'
 const note=files.length?'<p class="alert">还有 '+files.length+' 个未入账的附件，重启后需重新选择。</p>':''
 showUpdatePane(`<div class="flex">
 <span class="badge">${icon('download')}</span>
 <div class="grow"><h3>更新至 v${E(next.version)}</h3>
 <div class="sub">GitHub Releases · ${next.delta?'增量更新':'完整安装包'} · ${downloadSize(next.bytes)}</div></div>
 ${btn('hideOffer','稍后','','outline')}${btn('installNow','更新并重启','','primary')}</div>
 <p class="upgrade-note">${about}文字草稿会在安装前保存。</p>${note}`)
}
function presentProgress(install){
 const started=Date.now()
 const initial=install?'正在保存草稿':'正在检查更新'
 const msg=install?'完成后会自动打开新版拾账。':'正在连接 GitHub Releases'
 showUpdatePane(`<div class="flex"><span class="badge">${icon(install?'download':'shield-check')}</span>
 <div class="grow"><h3 id="updatePhase" role="status">${initial}</h3><div class="sub" id="updateDetail">${msg}</div></div><b id="updatePercent">0%</b></div>
 <progress id="updateProgress" aria-labelledby="updatePhase" max="100" value="0"></progress>
 <div class="flex sub"><span class="grow">${install?'保留本机账户、账本和设置':'当前版本 v'+E(state.version)}</span><span id="elapsed">已用 0 秒</span>${btn('cancelUpdate','取消','','outline')}</div>`)
 upgradeUI={install,started,cancellable:true,cancelled:false,interval:setInterval(()=>{
  if(!upgradeUI||!$('#elapsed'))return
  $('#elapsed').textContent='已用 '+Math.floor((Date.now()-started)/1000)+' 秒'
 },300)}
}
function stopProgress(){
 clearInterval(upgradeUI?.interval);upgradeUI=null
 showUpdatePane('')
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
 if(!upgradeUI||upgradeUI.cancelled||!$('#updateProgress'))return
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
 if(install&&(pending||busyAI))throw Error('请等待账单解析或总结结束后再更新')
 const next=state?.latest?.version
 presentProgress(install)
 try{
  if(install)await flush()
  else state.checked=false
  if(upgradeUI?.cancelled){stopProgress();return toast('已取消更新')}
  if(install){
   await send('install',{version:next,confirmed:true})
   return
  }
  state=await send('check')
  stopProgress();render(true)
  toast(state.latest?'检测到可用版本 v'+state.latest.version:'已是最新版本 v'+state.version)
 }catch(e){
  const cancelled=upgradeUI?.cancelled||e.message.includes('已取消')
  stopProgress()
  if(cancelled)return toast('已取消更新')
  state.latest=null;state.checked=false
  render(true)
  showUpdatePane(`<div class="flex"><span class="badge warn">${icon('alert-circle')}</span>
   <div class="grow" role="alert"><h3>${install?'暂未安装更新':'检查更新失败'}</h3><div class="sub">${E(e.message)}</div></div>
   ${btn('hideOffer','关闭','','outline')}${btn('retryCheck','重新检查','refresh-cw','primary')}</div>`)
 }
}
