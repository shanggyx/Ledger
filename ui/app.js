'use strict'
const B=Book,$=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)],main=$('main'),dlg=$('#panel'),api=window.desktop,send=api.send,E=Report.esc
const icon=name=>name?'<'+'i data-lucide="'+name+'"></i>':''
const btn=(action,title='',image='',cls='',extra='')=>`<button type="button" class="${cls}" data-do="${action}" ${extra}>${icon(image)}${title}</button>`
const opt=(v,title,current)=>`<option value="${E(v)}" ${v===current?'selected':''}>${E(title)}</option>`
const options=(pairs,current)=>pairs.map(([v,t])=>opt(v,t,current)).join('')
const field=(label,html)=>`<label class="field">${label}${html}</label>`
const check=(id,label,checked=false)=>`<label class="check"><input id="${id}" type="checkbox" ${checked?'checked':''}>${label}</label>`
const empty=(s,ic='inbox')=>`<div class="empty">${icon(ic)}${s}</div>`
const cardhead=(s,more='')=>`<div class="cardhead"><h2 class="grow">${s}</h2>${more}</div>`
const heading=(s,more='')=>`<div class="bar"><h1 class="grow">${s}</h1>${more}</div>`
const icons=()=>{mountEyes();lucide.createIcons({attrs:{'aria-hidden':'true'}})}
const val=id=>$('#'+id)?.value||''
const checked=id=>!!$('#'+id)?.checked
const dateName=s=>s.slice(0,4)+' 年 '+Number(s.slice(5,7))+' 月 '+Number(s.slice(8,10))+' 日 · 星期'+'日一二三四五六'[new Date(s).getDay()]
const tag=(g,ic,color)=>`<span class="badge" title="${E(g)}" style="--tone:${color};--tint:${color}16">${icon(ic)}</span>`
const modalButton=(action,title)=>btn(action,title,'','primary')
let state,session,screen='home',tab='overview',unit='month',at=B.stamp(),from=at.slice(0,8)+'01',to=at.slice(0,10)
let mode='out',activeReport='',q='',kind='',group='',page=0,sort='new',allTime=false,partialOnly=false,files=[],draft='',force='',localOnce=false,timer,saving,pending=false
let past=[],future=[],setting='general',toastTimer,authMode='login',review=null,selectedId='',nextLiveChange=0,busyAI=false,closed=false
const periodNames=[['live','实时'],['hour','小时'],['day','日'],['week','周'],['month','月'],['year','年'],['custom','自定义']]
const pinned=()=>screen==='reports'&&activeReport&&state?.reports.find(r=>r.id===activeReport)
const span=()=>pinned()?.span||B.period(unit,at,from,to)
function clockLabel([a,b]){
 return a.slice(0,10)===b.slice(0,10)?a.slice(11)+' – '+b.slice(11):a.slice(5).replace('T',' ')+' – '+b.slice(5).replace('T',' ')
}
function toast(message,undo=false){
 clearTimeout(toastTimer)
 $('#toast').innerHTML=E(message)+(undo?btn('undo','撤回'): '')
 toastTimer=setTimeout(()=>$('#toast').replaceChildren(),undo?6500:4700)
}
function error(e){
 const message=e.message||String(e)
 if(whenPickerPanel.open){$('#whenError').textContent=message;return}
 if(dlg.open){$('#dialogError').textContent=message;return}
 if($('#authError')){$('#authError').textContent=message;return}
 toast(message)
}
function dialog(title,body,actions='',wide=false){
 dlg.className=wide?'wide':''
 dlg.innerHTML=cardhead(E(title),btn('dismiss','','x','','aria-label="关闭弹窗"'))+`<section class="inside">${body}</section><div class="message" id="dialogError"></div>`+(actions?`<div class="actions">${actions}</div>`:'')
 icons()
 if(!dlg.open)dlg.showModal()
 dlg.querySelector('.inside').scrollTop=0
}
function dismiss(){OperationsUI.reset();Clarify.close();Organizer.cancel();closeWhen(false);stopSuggestions(review);dlg.close();dlg.replaceChildren();review=null}
function resetView(){
 clearTimeout(timer);releaseEditor(false);resetBudgets();Organizer.reset()
 screen='home';tab='overview';unit='month';at=B.stamp();from=at.slice(0,8)+'01';to=at.slice(0,10)
 mode='out';activeReport='';past=[];future=[];files=[];draft='';force='';localOnce=false;review=null;selectedId='';setting='general';clearFilters()
}
async function boot(){
 try{
  session=await send('session')
  if(session.locked){
   stopProgress();state=null;resetView();document.body.className='locked';authMode=session.configured?'login':'register'
   $('#nav').replaceChildren();$('#notice').hidden=true;$('#account').replaceChildren();$('#upgrade').replaceChildren();$('#bell').replaceChildren();$('#toast').replaceChildren()
   login();return
  }
  state=await send('state');draft=state.draft;document.body.className=localStorage.fold==='1'?'fold':''
  render()
 }catch(e){
  document.body.className='locked'
  main.innerHTML=`<div class="card fatal"><h2>无法打开拾账</h2><p class="message">${E(e.message)}</p>${btn('close','关闭','','outline')}</div>`;icons()
 }
}
function login(){
 const create=authMode==='register',reset=authMode==='resetPassword',normal=!create&&!reset
 const title=create?'创建本机账户':reset?'重设密码':'登录拾账'
 main.innerHTML=`<div class="login-card"><div class="sunset"><img src="icon.png" alt="">拾账 <span>Ledger</span></div><div class="login-fields"><h1>${title}</h1>
 <form id="credentials">
 ${normal&&session.remembered.length?session.remembered.map(r=>btn('quick','快捷登录 · '+E(r.name),'key-round','outline','data-name="'+E(r.name)+'"')).join(''):''}
 <label>账户名<input id="username" autocomplete="username" required maxlength="24" placeholder="请输入账户名"></label>
 ${reset?'<label>一次性恢复码<input id="code" type="password" autocomplete="off" required></label>':''}
 <label>${reset?'新密码':'密码'}<input id="pass" type="password" autocomplete="${normal?'current-password':'new-password'}" required maxlength="128" placeholder="${normal?'请输入密码':'至少 '+PASSWORD_MIN_LENGTH+' 位，避开账户名和常用口令'}"></label>
 ${!normal?'<div class="sub" id="strength">建议混合大小写字母、数字和符号中的三类</div><label>确认密码<input id="confirm" type="password" required autocomplete="new-password"></label>':''}
 ${!reset?`<div class="flex">${check('remember','记住密码',true)}<input id="days" type="number" min="1" max="365" value="30" aria-label="记住天数">天 <span class="grow"></span>${normal?btn('recover','忘记密码？','','link'):''}</div>`:''}
 <div id="authError" class="message">${session.expired?'登录已过期，请重新验证。':''}</div>
 <button type="submit" class="primary">${title}</button>${reset?btn('login','返回登录','','link'):''}
 </form><div class="sub">${icon('shield-check')}本机加密存储 · 独立账户</div></div></div>`
 icons()
 $('#credentials').onsubmit=async e=>{
  e.preventDefault()
  const b=$('#credentials button[type=submit]')
  if(b.disabled)return
  b.disabled=true
  try{
   if(!normal&&val('pass')!==val('confirm'))throw Error('两次输入的密码不同')
   if(reset&&!await askAgain('确认重设密码？','原密码、已记住的登录凭据及本次恢复码将失效。账本和设置将保留。','重设密码'))return
   const forget=normal&&!checked('remember')&&session.remembered.some(x=>x.name.toLowerCase()===val('username').normalize('NFKC').trim().toLowerCase())
   if(forget&&!await askAgain('登录并清除快捷凭据？','此账户已保存快捷登录。取消记住密码后，下次需要重新输入密码。','登录并清除'))return
   await send(authMode,{confirmed:reset||forget,name:val('username'),password:val('pass'),remember:checked('remember'),days:+val('days'),code:val('code')})
   await boot()
   if(create)toast('已创建账本。建议前往设置 → 账户与验证，生成恢复码。')
   if(reset)toast('已重设，请用新密码登录')
  }catch(e){error(e)}finally{b.disabled=false}
 }
}
function nav(){
 const over=B.currentOver(state).length
 const link=(id,title,ic,extra='')=>btn('nav',title+extra,ic,screen===id?'active':'','data-id="'+id+'"')
 $('#nav').innerHTML=`<div class="brand"><img src="icon.png" alt=""><b>拾账</b><span>Ledger</span></div>
 ${btn('new','记一笔 <kbd>Ctrl + N</kbd>','plus','new')}
 ${link('home','收支记录','history')}${link('budget','分类预算','chart-pie',over?'<span class="ping">'+over+' 项超额</span>':'')}
 ${link('reports','收支报告','chart-no-axes-combined')}
 <small>管理</small>${btn('import','导入账单','folder-input')}${link('archive','总结历史','archive')}
 <div class="grow"></div>${link('settings','设置','sliders-horizontal')}${link('updates','更新日志','history','<span class="version">v'+E(state.version)+'</span>')}
 <div class="local"><span class="badge">${icon('hard-drive')}</span><div><b>本地存储</b><div class="sub">${E(state.workspace?.slice(0,1)||'F')} 盘 · 加密账本</div></div></div>`
 $('#account').innerHTML=btn('account',`<span class="avatar">${E(state.session.name[0])}</span><span class="clip">${E(state.session.name)}</span>${icon('chevron-down')}`,'','profile')
 $('#bell').innerHTML=btn('bell','','bell',state.reminder?'lit':'','title="记账提醒"')
 updateBadge()
 $('#notice').hidden=!state.reminder
 $('#notice').innerHTML=state.reminder?icon('bell')+'今天还没有流水，记得记一笔。<span class="grow"></span>'+btn('new','现在记账','','link')+btn('ack','今日忽略'):''
 $('[data-do=back]').disabled=!past.length;$('[data-do=forward]').disabled=!future.length
}
function view(){return {screen,tab,unit,at,from,to,mode,activeReport,q,kind,group,page,sort,allTime,partialOnly,setting}}
function move(dir){
 const a=dir==='back'?past:future,b=dir==='back'?future:past
 if(!a.length)return
 b.push(view());({screen,tab,unit,at,from,to,mode,activeReport,q,kind,group,page,sort,allTime,partialOnly,setting}=a.pop());render()
}
function go(id,t){
 past.push(view());past=past.slice(-40);future=[];screen=id
 if(id==='home'){tab=t||'overview';clearFilters()}
 if(id==='budget'&&Object.hasOwn(B.budgetUnits,t))budgetUnit=t
 if(id==='settings')setting=t||'general'
 if(id==='reports'){activeReport='';mode='out'}
 render()
}
function clearFilters(){q=kind=group='';sort='new';allTime=partialOnly=false;page=0}
function tabs(list,cur,action){
 return '<div class="tabs">'+list.map(([id,title])=>btn(action,title,'',cur===id?'sel':'','data-id="'+id+'"')).join('')+'</div>'
}
function periods(){
 return `<div class="period"><div class="seg units">${periodNames.map(([id,t])=>btn('unit',t,'',id===unit?'sel':'','data-id="'+id+'"')).join('')}</div>
 ${pinned()?'<span class="sub saved-time">'+span().map(t=>t.replace('T',' ')).join(' 至 ')+'</span>':unit==='custom'?`<div class="dates date-range" role="group" aria-label="自定义日期范围"><input type="date" id="from" aria-label="开始日期" value="${from}"><span>至</span><input type="date" id="to" aria-label="结束日期" value="${to}"></div>`:unit==='live'?'<span class="live sub">最近 5 分钟 · '+clockLabel(span())+'</span>':`<div class="dates">${btn('prev','','chevron-left','','title="上一时段"')}<input type="date" id="at" aria-label="查看日期" value="${at.slice(0,10)}">${unit==='hour'?'<select id="hour">'+options(Array.from({length:24},(_,i)=>[B.pad(i),i+' 时']),at.slice(11,13))+'</select>':''}${btn('next','','chevron-right','','title="下一时段"')}</div>`}
 ${btn('today','回到今天','calendar-days','link')}</div>`
}
function rangeLabel(){
 const [a,b]=span()
 if(unit==='live')return '最近 5 分钟'
 if(unit==='hour')return dateName(a)+' · '+a.slice(11,13)+' 时'
 if(unit==='day')return dateName(a)
 if(unit==='year')return a.slice(0,4)+' 年'
 if(unit==='month')return a.slice(0,4)+' 年 '+Number(a.slice(5,7))+' 月'
 return a.slice(0,10)+' 至 '+b.slice(0,10)
}
function validPeriod(){try{B.range(span());return true}catch{return false}}
function line(r){
 const c=B.cat(r.label)
 return btn('edit',tag(c.group,c.icon,c.color)+`<span class="grow"><b class="clip">${E(r.note)}</b><span class="sub clip">${c.group} · ${r.label}${r.learn?' · 已记忆':''}${B.Time.rough(r)?' <span class="when-tag" title="'+E(r.timing.basis)+'">'+(B.Time.broad(r)?'日期范围':r.timing.slot==='day'?'仅日期':'约 '+r.timing.slot)+'</span>':''}</span></span><span class="time" title="${E(r.timing?.basis)}">${E(B.Time.format(r,true,unit==='live'))}</span><b class="amount ${r.kind}">${r.kind==='in'?'+':'−'}${B.money(r.amount)}</b>${icon('chevron-right')}`,'','line','data-id="'+r.id+'"')
}
function distribution(rows){
 const expenses=rows.filter(r=>r.kind==='out'),total=B.sum(expenses)
 if(!expenses.length)return empty('本期暂无支出','chart-pie')
 const groups=B.by(expenses,r=>B.cat(r.label).group)
 const color=g=>B.groups.find(x=>x[0]===g)[2]
 return `<div class="distribution">${groups.map(([g,v])=>'<div title="'+g+' '+B.money(v)+'" style="background:'+color(g)+';width:'+(total?v/total*100:0)+'%"></div>').join('')}</div>`+groups.map(([g,v])=>btn('filterGroup',`<i class="dot" style="--tone:${color(g)}"></i><span class="grow">${g}</span><b>${B.money(v)}</b><span class="sub">${total?Math.round(v/total*100)+'%':'—'}</span>`,'','stat','data-id="'+g+'"')).join('')
}
function partialNotice(range){
 const n=state.rows.reduce((sum,r)=>sum+(B.Time.overlap(r,range)?1:0),0)
 return n?`<div class="when-notice sub">${icon('calendar-range')}${numberLabel(n)} 笔只记了大致时间，无法确定是否在本期，未计入本期合计。${btn('roughList','查看这些流水','','link')}</div>`:''
}
function home(withInput=true){
 const header=heading('收支记录',btn('historyOpen','操作历史','history','outline')+btn('undo','撤回','undo-2','outline',state.undo?'title="'+E(state.undo.title)+' Ctrl+Z"':'disabled')+btn('import','导入账单','folder-input','outline'))+tabs([['overview','整体概览'],['list','流水明细']],tab,'tab')+periods()
 if(!validPeriod())return header+empty('请检查起止时间，结束不能早于开始','calendar-x')
 if(tab==='list')return header+listView()
 const range=span(),rows=state.rows.filter(r=>B.inside(r,range)).sort((a,b)=>b.at.localeCompare(a.at)),s=B.stats(rows)
 return header+`<section class="hero"><div class="label flex">${icon('calendar-days')}${rangeLabel()} · ${rows.length} 笔</div><h2><span style="font-size:19px">支出</span> ${B.money(s.expense)}</h2><p>收入 <b>${B.money(s.income)}</b> 差额 <b>${B.money(s.net)}</b></p><div class="flex">${btn('new','记一笔','plus','primary')}${btn('reports','本期报告','chart-column','outline')}</div></section>
 <div id="whenPartial">${partialNotice(range)}</div>${withInput?composer():''}
 <div class="grid"><section class="card">${cardhead('最近流水　<span class="count">'+rows.length+' 笔</span>',btn('list','查看本期明细'+icon('chevron-right'),'','link'))}${rows.slice(0,6).map(line).join('')||empty('本期暂无流水，在上方输入第一笔吧','notebook-pen')}</section>
 <div class="stack"><section class="card">${cardhead('支出分布',btn('budget','分类预算'+icon('chevron-right'),'','link'))}${distribution(rows)}</section><div id="currentOver" style="display:contents">${budgetAlert()}</div></div></div>`
}
function render(keep=false){
 if(!state)return
 if(!upgradeUI&&!$('#updatePane').hidden)showUpdatePane('')
 releaseEditor()
 if(unit==='live'&&!pinned()&&!busyAI&&['home','reports'].includes(screen)){
  at=B.precise()
  nextLiveChange=B.liveChange(state.rows,at)
 }
 const y=main.scrollTop
 nav()
 const pages={home,budget,reports,archive,settings,updates}
 main.innerHTML='<div class="wrap">'+pages[screen]()+'</div>'
 if($('#composeEditor'))wireInput()
 if($('#list'))renderList()
 if($('.report'))Report.bind(main)
 icons()
 main.scrollTo({top:keep?y:0,behavior:'instant'})
}
