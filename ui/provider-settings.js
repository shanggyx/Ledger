'use strict'
// Drafts live only inside the open dialog. Closing or cancelling a native
// picker does not change a saved path, URL, lock or credential.
const ProviderSettings=(()=>{
 const find=id=>state.providers.find(p=>p.id===id)
 function note(p){
  if(!p.id.endsWith('-api'))return E(p.location||'自动检测')+' · '+E(p.env)
  const host=p.destination?new URL(p.destination).host:'官方地址'
  return E(p.model)+' · '+E(host)+(p.locked?' · 已固定':'')+(!p.destination&&!p.temporary?' · '+E(p.env):'')
 }
 function client(id){
  const p=find(id)
  const types=id==='codex'?'仅支持 .exe 文件。':'支持 .exe 文件，或通过 Node.js 运行的 .js、.mjs、.cjs 入口。'
  dialog(p.label+' 路径',`<div class="stack" id="clientEditor">
   <div class="field"><label for="clientPath">命令行程序</label>
    <div class="provider-input"><input id="clientPath" spellcheck="false" autocomplete="off" value="${E(p.custom||'')}" placeholder="留空自动检测">
    ${btn('clientChoose','浏览…','folder-open','outline','data-id="'+id+'" aria-label="浏览并选择客户端文件"')}</div>
   </div>
   <div class="provider-preview"><span>${p.custom?'当前路径':'自动检测'}</span><div>${E(p.location||'未检测到客户端')}</div></div>
   <p class="sub">可直接粘贴路径，留空并保存可恢复自动检测。${types}请选择可信的命令行程序，不要填写图形客户端或启动参数。</p>
  </div>`,btn('dismiss','取消','','outline')+btn('saveClient','保存路径','','primary','data-id="'+id+'"'))
  const input=$('#clientPath'),label=$('#clientEditor .provider-preview span'),path=$('#clientEditor .provider-preview div')
  input.oninput=()=>{
   const value=input.value.trim(),changed=value!==(p.custom||'')
   label.textContent=changed?'待保存':p.custom?'当前路径':'自动检测'
   path.textContent=changed?value||'保存后恢复自动检测':p.location||'未检测到客户端'
   $('#dialogError').textContent=''
  }
 }
 async function pick(id){
  const field=$('#clientPath')
  if(!field)return
  const value=await send('clientChoose',{id,location:field.value})
  if(!value||!field.isConnected)return
  field.value=value
  field.dispatchEvent(new Event('input',{bubbles:true}))
  field.focus()
  field.setSelectionRange(value.length,value.length)
 }
 async function saveClient(id){
  const client=find(id),location=val('clientPath').trim()
  const removing=!!client.custom&&client.custom!==location
  if(removing&&!await askAgain('更改已保存的客户端路径？',client.label+' 原有的手动路径会被移除。不会删除电脑上的程序。',location?'替换路径':'清除路径'))return
  return change('client',{id,location,confirmed:removing},'已更新客户端路径')
 }
 const resolve=id=>ApiAddress.resolve(id,val('apiUrl'),val('urlMode')==='exact')
 function preview(){
  const form=$('#apiEditor'),p=form.provider
  const output=$('#endpoint'),key=$('#secret'),hint=$('#apiKeyHelp')
  const fixed=p.locked&&val('apiUrl')===p.url&&(val('urlMode')==='exact')===p.exact
  $('#lockNote').textContent=$('#apiUrl').readOnly?(fixed?'地址已固定，仍可更新模型和密钥。':'保存后固定地址，仍可更新模型和密钥。'):
   val('urlMode')==='exact'?'使用完整请求地址，需兼容 Chat Completions。':'可填基础地址或完整的 Chat Completions 地址。'
  $('#dialogError').textContent=''
  try{
   const address=resolve(p.id),changed=address.endpoint!==ApiAddress.resolve(p.id,p.url,p.exact).endpoint
   output.textContent=address.endpoint
   output.classList.remove('invalid')
   $('#apiUrl').removeAttribute('aria-invalid')
   key.placeholder=changed&&p.temporary?'更换地址需重新输入密钥':p.temporary?'留空保留已保存的密钥':address.custom?'填写中转站的密钥':'填写密钥，或留空使用环境变量'
   hint.textContent=changed&&p.temporary?'已保存的密钥只用于原地址。请填写新地址的密钥，或先清除原密钥。':
    address.custom?'请确认你信任该中转站。此地址只使用你为它填写的密钥。':
    '密钥加密保存在当前账户。未保存密钥时使用 '+p.env+'。'
  }catch(e){
   output.textContent=e.message
   output.classList.add('invalid')
   $('#apiUrl').setAttribute('aria-invalid','true')
   hint.textContent='验证地址后再填写密钥。密钥仅保存在当前账户。'
  }
 }
 function lock(locked){
  const input=$('#apiUrl'),b=$('#toggleUrl')
  input.readOnly=locked
  $('#urlMode').disabled=locked
  $('#resetUrl').disabled=locked
  b.setAttribute('aria-pressed',String(locked))
  b.innerHTML=icon(locked?'lock-keyhole-open':'lock-keyhole')+(locked?'解锁地址':'固定地址')
  icons()
 }
 function toggle(){
  const editor=$('#apiEditor'),input=$('#apiUrl')
  if(input.readOnly){
   editor.unlocked=true
   lock(false)
   input.focus()
  }else{
   const address=resolve(editor.provider.id)
   input.value=address.url
   lock(true)
  }
  preview()
 }
 function reset(){
  if($('#apiUrl').readOnly)return
  $('#apiUrl').value=ApiAddress.defaults[$('#apiEditor').provider.id]
  $('#urlMode').value='auto'
  preview()
 }
 function apiKey(id){
  const p=find(id)
  dialog(p.label+' 配置',`<div id="apiEditor" class="stack">
   <div class="field">
    <div class="provider-heading"><label for="apiUrl">API 地址（URL）</label>
     ${btn('resetUrl','恢复默认','rotate-ccw','link','id="resetUrl"')}</div>
    <div class="provider-input">
     <input id="apiUrl" type="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://relay.example/v1" aria-describedby="endpoint lockNote" value="${E(p.url||ApiAddress.defaults[id])}">
     ${btn('toggleUrl','','','outline','id="toggleUrl" aria-controls="apiUrl urlMode"')}</div>
    <div class="provider-mode"><select id="urlMode" aria-label="请求地址处理方式">${options([['auto','自动补全'],['exact','原样使用']],p.exact?'exact':'auto')}</select>
     <span class="sub" id="lockNote"></span></div>
   </div>
   <div class="provider-preview"><span>实际请求地址</span><div id="endpoint" role="status"></div></div>
   ${field('模型名称','<input id="model" autocomplete="off" spellcheck="false" value="'+E(p.model)+'">')}
   ${field('API 密钥','<input id="secret" autocomplete="off" type="password" aria-describedby="apiKeyHelp">')}
   <p id="apiKeyHelp" class="sub"></p>
  </div>`,(p.temporary?btn('clearKey','清除密钥','','danger','data-id="'+id+'"'):'')+btn('dismiss','取消','','outline')+btn('saveKey','保存配置','check','primary','data-id="'+id+'"'))
  const form=$('#apiEditor')
  form.provider=p
  $('#apiUrl').oninput=preview
  $('#urlMode').onchange=preview
  lock(!!p.locked)
  preview()
 }
 async function saveKey(id,clear){
  const form=$('#apiEditor'),p=form.provider
  if(p.id!==id)throw Error('模型服务已变化，请重新打开配置')
  if(clear){
   if(!await askAgain('清除 '+p.label+' 密钥？','此账户保存的密钥将无法恢复。地址、固定状态和模型保持不变。'+(p.destination?'中转站不会使用系统环境变量。':'如环境变量中仍有密钥，将继续使用该密钥。'),'清除密钥'))return
   return change('key',{id,clear:true,confirmed:true},'已清除保存的密钥')
  }
  const address=resolve(id),key=val('secret').trim(),model=val('model').trim()
  if(!model)throw Error('请填写模型名称')
  if(key&&(address.endpoint.includes(key)||model.includes(key)))throw Error('请只在密钥栏填写 API 密钥')
  const original=ApiAddress.resolve(id,p.url,p.exact)
  const changed=original.endpoint!==address.endpoint,replaceKey=!!key&&!!p.temporary
  if(changed&&p.temporary&&!key){$('#secret').focus();throw Error('更换地址请重新输入对应密钥，或先清除已保存的密钥')}
  const data={id,key,model,url:address.url,exact:address.exact,locked:$('#apiUrl').readOnly,unlocked:!!form.unlocked,
   originalUrl:original.url,originalExact:original.exact,originalLocked:!!p.locked}
  if(changed||replaceKey){
   const action=changed?'更换请求地址':'替换 '+p.label+' 密钥'
   const note=changed?'记账分类、AI 整理和总结将使用以下地址，包括已启用的定期 AI 总结。请确认你信任该服务。\n'+address.endpoint:''
   const warn=replaceKey?'此账户保存的原密钥将被替换，无法恢复。':''
   if(!await askAgain(action+'？',[note,warn].filter(Boolean).join('\n'),changed?'确认更换':'替换密钥',replaceKey,'取消',changed?'globe':'shield-alert'))return
   data.confirmed=true
  }
  if(form.isConnected)return change('key',data,'已保存 '+p.label+' 配置'+(data.locked?'，地址已固定':''))
 }
 return {note,client,pick,saveClient,apiKey,toggle,reset,saveKey}
})()
