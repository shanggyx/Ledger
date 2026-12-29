'use strict'
// Only change the input's type. Never copy its value into the DOM or a tooltip.
function mountEyes(){
 for(const input of $$('input[type=password]:not([data-visibility])')){
  input.dataset.visibility='hidden'
  input.spellcheck=false;input.autocapitalize='off'
  const wrap=document.createElement('span')
  wrap.className='secret-wrap'
  input.before(wrap);wrap.append(input)
  const label=({secret:'API 密钥',pin:'独立数字码',code:'恢复码',confirm:'确认密码',confirmPass:'确认密码',guardPassword:'登录密码',oldPass:'当前登录密码',newPass:'新密码'})[input.id]||'密码'
  const toggle=document.createElement('button')
  toggle.type='button';toggle.className='eye';toggle.setAttribute('aria-controls',input.id)
  const set=visible=>{
   const title=(visible?'隐藏':'显示')+label
   input.type=visible?'text':'password'
   input.dataset.visibility=visible?'visible':'hidden'
   toggle.setAttribute('aria-pressed',String(visible))
   toggle.title=title;toggle.setAttribute('aria-label',title)
   toggle.innerHTML=icon(visible?'eye-off':'eye')
  }
  toggle.addEventListener('mousedown',e=>e.preventDefault())
  toggle.addEventListener('click',e=>{
   e.preventDefault()
   const show=input.type==='password',start=input.selectionStart,end=input.selectionEnd
   set(show)
   if(e.detail!==0){input.focus({preventScroll:true});input.setSelectionRange(start,end)}
   lucide.createIcons({attrs:{'aria-hidden':'true'}})
  })
  wrap.append(toggle);set(false)
  input.mask=()=>set(false)
 }
}
function maskSecrets(){
 const shown=$$('input[data-visibility=visible]')
 for(const field of shown)field.mask()
 if(shown.length)icons()
}
window.addEventListener('blur',maskSecrets)
document.addEventListener('visibilitychange',()=>{if(document.hidden)maskSecrets()})
// A separate modal preserves a partially completed form when the user cancels.
const confirmation=document.querySelector('#sensitive')
let finishConfirmation
function askAgain(title,message,accept,destructive=true,keep='取消',symbol=''){
 if(confirmation.open)return Promise.resolve(false)
 maskSecrets()
 const keepPrimary=!destructive&&keep!=='取消'
 confirmation.innerHTML=`<div class="confirm-content"><span class="badge">${icon(symbol||(destructive?'shield-alert':keep==='取消'?'log-out':'circle-pause'))}</span><div><h2 id="sensitiveTitle">${E(title)}</h2><p id="sensitiveBody">${E(message)}</p></div></div>
 <div class="actions"><button type="button" id="keep" autofocus class="${keepPrimary?'primary':'outline'}">${E(keep)}</button><button type="button" id="proceed" class="${keepPrimary?'outline':'primary'} ${destructive?'danger-confirm':''}">${E(accept)}</button></div>`
 icons()
 return new Promise(resolve=>{
  finishConfirmation=answer=>{
   if(!finishConfirmation)return
   finishConfirmation=null;confirmation.close();confirmation.replaceChildren();resolve(answer)
  }
  $('#keep').onclick=()=>finishConfirmation(false)
  $('#proceed').onclick=()=>finishConfirmation(true)
  confirmation.showModal()
  $('#keep').focus({preventScroll:true})
 })
}
confirmation.addEventListener('cancel',e=>{e.preventDefault();finishConfirmation?.(false)})
