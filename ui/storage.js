'use strict'
let moving=false,moveCanStop=false
function storageQuota(){
 const moves=(state.storage?.recent||[]).filter(t=>t>Date.now()-7*86400000)
 const left=Math.max(0,2-moves.length)
 return {left,description:'最近 7 天已迁移 '+moves.length+' / 2 次'+(left?'，还可更改 '+left+' 次':'。下次可更改时间 '+new Date(moves[0]+7*86400000).toLocaleString('zh-CN',{hour12:false}))}
}
function storageSettings(){
 const quota=storageQuota()
 return `<section class="card storage-card"><h2>本机存储</h2>
 ${row('加密账本与草稿','<span class="store-path" id="storedAt">'+E(state.workspace)+'</span><br><span id="quotaHint">'+E(quota.description)+'</span>',btn('changeWorkspace','更改位置','folder-input','outline',quota.left?'':'disabled'))}
 ${state.storage?.notice?'<div class="alert">'+E(state.storage.notice)+'</div>':''}
 ${row('备份建议','完全退出后备份上面显示的整个文件夹，包括账户库、全部加密账本和工作区标识。原始附件仅用于解析。','')}
 ${row('已下载报告','报告包含明细，以明文保存。导出时可另选文件夹。迁移不会移动已下载的报告。',btn('reports','生成报告','','outline'))}
 ${row('支持导入','PDF 文字层、DOC、DOCX、ZIP、TXT、MD、CSV、TSV、XLSX、JSON、HTML、日志和公开 HTTPS 链接。每批最多 '+numberLabel(InputLimits.rows)+' 条候选流水。单文件上限 '+InputLimits.get(state.prefs).single+' MB。',btn('inputCaps','输入限制','sliders-horizontal','outline'))}
 ${row('本地记账格式与示例','查看聊天框、Word 和表格的写法。示例使用虚构数据，可直接复制或下载。',btn('examples','查看示例','book-open','outline'))}
 </section>`
}
function refreshQuota(){
 if(!state||!$('#quotaHint'))return
 const quota=storageQuota()
 $('#quotaHint').textContent=quota.description
 $('[data-do=changeWorkspace]').disabled=!quota.left
}
setInterval(refreshQuota,15000)
async function changeWorkspace(){
 await flush()
 state.storage=await send('workspaceStatus')
 refreshQuota()
 const q=storageQuota()
 if(!q.left)throw Error(q.description)
 dialog('更改存档位置',`<div class="stack">
  <div><h3>当前位置</h3><p class="store-path sub">${E(state.workspace)}</p></div>
  <div><h3>新位置</h3><div class="flex choose-dir"><input id="newWorkspace" class="grow" autocomplete="off" aria-label="新存档文件夹" placeholder="选择空文件夹，或填入新文件夹的完整路径">${btn('browseWorkspace','浏览','folder-open','outline')}</div>
  <p class="sub">请选择本地数据盘上的独立目录。不会覆盖已有文件，C 盘保留给安装和更新。</p></div>
  <div class="storage-tip"><b>所有本机账户一起迁移</b><p>包含账本、草稿、分类、预算、模型配置和总结历史。原始附件、已下载报告和程序文件保留原位。</p></div>
  <p class="sub">${E(q.description)}。只有成功迁移才计次。</p></div>`,
  btn('dismiss','取消','','outline')+modalButton('prepareWorkspace','检查新位置'))
 $('#newWorkspace').focus()
}
async function browseWorkspace(){
 const input=$('#newWorkspace')
 const picked=await send('workspaceChoose')
 if(picked&&input?.isConnected){input.value=picked;$('#dialogError').textContent=''}
}
function cancelMove(){
 if(!moving||!moveCanStop)return
 moveCanStop=false
 api.cancelMove()
 const button=$('[data-do=cancelMove]')
 if(button){button.disabled=true;button.textContent='正在取消…'}
}
function moveStatus({percent,phase,detail,cancellable}){
 if(!moving||!$('#moveProgress'))return
 if(!cancellable)moveCanStop=false
 $('#moveProgress').value=percent;$('#movePercent').textContent=percent+'%'
 $('#moveTitle').textContent=phase;$('#moveDetail').textContent=detail
 $('[data-do=cancelMove]').disabled=!moveCanStop
}
api.workspaceProgress(moveStatus)
async function prepareWorkspace(){
 const field=$('#newWorkspace'),target=field.value.trim()
 if(!target)throw Error('请选择新存档的位置')
 $('#dialogError').textContent=''
 await flush()
 const plan=await send('workspacePlan',{target})
 if(!field.isConnected||field.value.trim()!==target)return
 const prompt='原位置　'+plan.from+'\n新位置　'+plan.to+'\n\n共 '+plan.count+' 个文件，'+dataSize(plan.bytes)+'。逐个校验并重新打开成功后，立即使用新位置，清理旧位置的原件。迁移后最近 7 天内还可更改 '+(plan.remaining-1)+' 次。'
 if(!await askAgain('确认迁移所有账户并清理原件？',prompt,'确认迁移'))return
 if(!field.isConnected)return
 moving=true;moveCanStop=true
 dialog('正在迁移存档',`<div class="stack"><div class="flex"><b id="moveTitle" class="grow">准备迁移</b><b id="movePercent">0%</b></div><progress id="moveProgress" value="0" max="100"></progress><p class="sub" role="status" id="moveDetail">正在保存账本，请保持磁盘连接。</p><p class="store-path sub">${E(plan.to)}</p></div>`,btn('cancelMove','取消迁移','','outline'))
 $('#panel .cardhead [data-do=dismiss]').hidden=true
 try{
  const result=await send('workspaceMove',{id:plan.id,confirmed:true})
  state=result
  dismiss();render(true)
  toast('迁移成功，已在新位置保存 · '+plan.count+' 个文件')
 }catch(e){
  try{state.storage=await send('workspaceStatus')}catch{}
  dismiss();render(true)
  dialog('迁移未完成','<div class="alert">'+E(e.message)+'</div>',btn('dismiss','知道了','','outline'))
 }finally{moving=false;moveCanStop=false}
}
