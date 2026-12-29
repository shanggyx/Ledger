'use strict'
function currentReport(){
 const base=B.report(state.rows,span(),mode)
 const saved=state.reports.find(r=>r.id===activeReport&&r.span.join()===span().join()&&r.mode===mode)
 return saved?{...base,...saved}:base
}
function reports(){
 const header=heading('收支报告',btn('archive','总结历史','archive','outline')+btn('csv','导出 CSV','file-spreadsheet','outline')+btn('export','下载报告','download','primary'))+tabs(Object.entries(Report.name),mode,'mode')+periods()
 if(!validPeriod())return header+empty('请检查起止时间','calendar-x')
 const rep=currentReport(),provider=state.providers.find(p=>p.id===state.prefs.provider)
 return header+`<section class="card engine"><div class="flex"><span class="badge">${icon('sparkles')}</span>
 <div class="grow"><h3>${rep.id?(rep.auto?'定期':'手动')+'总结 · '+rep.at.replace('T',' '):'实时统计 · '+rangeLabel()}</h3>
 <div class="sub">${provider?E(provider.label)+' · 仅发送分类与时间汇总，不包含逐笔说明或原始附件':'离线统计 · 可在模型设置启用 AI 解读'}</div></div>
 ${btn('models','模型设置','sliders-horizontal','outline')}${btn('generate',busyAI?'正在生成…':provider?'生成 AI 总结':'生成总结','sparkles','primary',busyAI?'disabled':'')}</div></section>`+Report.markup(rep)
}
function archive(){
 return heading('总结历史',btn('schedule','定期总结','clock','outline')+btn('reports','新建总结','plus','primary'))+`<section class="card">${cardhead('已保存总结　<span class="count">'+state.reports.length+' 份</span>')}<p class="sub">保留最近 80 份。区间内的流水变更后，对应总结自动失效，避免展示过期金额。</p>${state.reports.map(r=>btn('openReport',tag('报告',r.auto?'calendar-clock':'chart-column','#db682f')+`<div class="grow"><b>${Report.name[r.mode]} · ${r.span[0].replace('T',' ')} 至 ${r.span[1].replace('T',' ')}</b><span class="sub clip">${r.auto?'自动':'手动'} · ${E(r.provider||'本机统计')} · ${E(r.summary.split('\n')[0])}</span></div><span class="time">${r.at.slice(0,10)}</span>${icon('chevron-right')}`,'','line','data-id="'+r.id+'"')).join('')||empty('暂无已保存的总结','archive')}</section>`
}
function openReport(id){
 const r=state.reports.find(x=>x.id===id)
 if(!r)throw Error('这份报告已失效，请重新生成')
 past.push(view());future=[];screen='reports';activeReport=id;mode=r.mode
 const [a,b]=r.span
 at=a;from=a.slice(0,10);to=b.slice(0,10);unit='custom'
 if(a.slice(11)!=='00:00'||b.slice(11)!=='23:59'){
  if(B.period('live',b)[0]===a){unit='live';at=b}
  else if(B.period('hour',a).join()===r.span.join())unit='hour'
 }
 render()
}
async function generate(){
 if(busyAI)return
 const selected=state.prefs.provider
 if(selected!=='local'&&!state.providers.find(x=>x.id===selected)?.ready)throw Error('请先在模型设置里配置客户端或 API 密钥')
 busyAI=true;const selectedMode=mode,requested=span()
 render(true)
 try{
  const result=await send('report',{span:requested,mode:selectedMode,ai:selected!=='local'})
  state=result.state
  if(screen==='reports'&&mode===selectedMode&&span().join()===requested.join())activeReport=result.report.id
  toast('总结已保存到历史')
 }finally{busyAI=false;if(screen==='reports')render(true)}
}
const row=(title,note,content)=>`<div class="setting"><div class="grow"><h3>${title}</h3><p class="sub">${note}</p></div>${content}</div>`
const settingTabs=[['general','常规'],['security','账户与验证'],['input','输入限制'],['ai','模型服务'],['storage','本机存储']]
function settings(){
 const p=state.prefs,s=state.session
 let content=''
 if(setting==='general')content=`<section class="card"><h2>记账提醒</h2>
 ${row('每日提醒','到点还没有流水时，在应用内提醒。错过后当天登录可补看。',check('remind','开启',p.remind)+'<input type="time" id="time" value="'+p.time+'">')}
 ${row('定期总结','登录后按上一个完整周期生成支出报告。错过时补最近一期，周一为每周起点。','<select id="frequency">'+options([['off','关闭'],['day','每天'],['week','每周'],['month','每月']],p.frequency)+'</select>')}
 ${row('自动调用 AI','仅在选好外部模型并勾选后发送统计，可能消耗额度。失败时仍生成本机报告。',check('autoAI','允许发送汇总',p.autoAI))}
 ${row('自动检查更新','登录后每 6 小时连接 GitHub Releases。只检查版本，下载和安装前由你确认。',check('automatic','开启',p.automatic))}
 <div class="actions">${btn('saveGeneral','保存设置','check','primary')}</div></section>
 <section class="card"><h2>快捷键</h2>${[['记一笔','Ctrl + N'],['搜索全部流水','Ctrl + K'],['展开或折叠侧栏','Ctrl + B'],['撤回账本操作（输入框外）','Ctrl + Z'],['返回 / 前进','Alt + ← / →'],['核对 / 换行','Enter / Shift + Enter']].map(([title,key])=>row(title,'','<kbd>'+key+'</kbd>')).join('')}</section>`
 if(setting==='security')content=`<section class="card"><h2>本机账户</h2>
 ${row(E(s.name),'每个账户独立存储。退出后可以登录其他账户。',btn('addAccount','新建账户','user-plus','outline')+btn('logout','退出登录','log-out','outline'))}
 ${row('登录密码','修改后原快捷登录失效。',btn('password','修改密码','','outline'))}
 ${row('记住密码',s.saved?'已启用，正常关闭后自动登录。有效至 '+new Date(s.expires).toLocaleString():'未启用快捷登录。',btn(s.saved?'forget':'rememberLogin',s.saved?'清除凭据':'设置有效期','','outline'))}
 ${row('恢复码',s.recovery?'已生成。重新生成将使旧码失效。':'尚未生成。忘记密码时需要此码，请另行保存。',btn('recovery','生成恢复码','key-round','outline'))}</section>
 <section class="card"><h2>流水修改验证</h2>
 ${row('修改金额、改变收支方向或删除时验证','撤回以上操作也需要验证。重复输入仅用于防止误操作。','<select id="verify">'+options([['password','登录密码'],['pin','独立数字码'],['repeat','重复输入金额']],p.verify)+'</select>')}
 <div class="stack" style="margin-top:14px"><div id="pinBox" ${p.verify!=='pin'?'hidden':''}>${field('设置独立数字码（6 至 12 位）','<input type="password" maxlength="12" inputmode="numeric" id="pin">')}</div>
 ${field('验证当前登录密码','<input id="guardPassword" type="password" autocomplete="off">')}</div><div class="actions">${btn('saveGuard','保存验证方式','shield-check','primary')}</div></section>`
 if(setting==='ai')content=`<section class="card"><h2>总结服务</h2>
 <p class="sub">默认本机统计。外部模型仅收到所选时段、分类、笔数和金额汇总。客户端需事先登录，API 密钥加密保存在此账户。模型名可按实际权限修改。</p>
 ${row('选择模型','本地 CLI 也可能由客户端转发至云端。','<select id="provider">'+options([['local','本机统计'],...state.providers.map(x=>[x.id,x.label])],p.provider)+'</select>'+btn('saveAI','使用此服务','','primary'))}
 ${state.providers.map(x=>row(E(x.label),E(x.location||x.model)+' · '+E(x.env),'<span class="'+(x.ready?'green':'muted')+'">'+(x.ready?'已配置':'未检测到')+'</span>'+(x.id.endsWith('-api')?btn('apiKey','配置','','outline','data-id="'+x.id+'"'):btn('client','路径','','outline','data-id="'+x.id+'"')))).join('')}
 </section>`
 if(setting==='input')content=intakeSettings()
 if(setting==='storage')content=`<section class="card"><h2>本机存储</h2>
 ${row('加密账本与草稿',E(state.workspace),icon('hard-drive'))}
 ${row('备份建议','完全退出后备份整个 Workspace 文件夹。恢复时同时还原账户库和对应的 book 文件。原始附件只用于解析，不复制进账本。','')}
 ${row('已下载报告','报告包含明细，以明文保存。导出时可另选文件夹。',btn('reports','生成报告','','outline'))}
 ${row('支持导入','PDF 文字层、DOC、DOCX、ZIP、XLSX、CSV、TSV、TXT、MD、HTML、JSON、日志和公开 HTTPS 链接。每批最多 2,000 笔。单文件上限 '+InputLimits.get(p).single+' MB。',btn('inputCaps','输入限制','sliders-horizontal','outline'))}
 ${row('表格列名','推荐使用「日期、收支、说明、金额、分类」。金额单位为人民币元，负号不会被自动去除。','')}
 </section>`
 return heading('设置')+tabs(settingTabs,setting,'setting')+'<div class="settings">'+content+'</div>'
}
function account(){
 dialog('本机账户',`<div class="user-card"><div class="avatar">${E(state.session.name[0])}</div><div><b>${E(state.session.name)}</b><div class="sub">本机加密账本</div></div></div>`+btn('security','账户与验证','shield-check','account-row')+btn('addAccount','新建账户','user-plus','account-row')+btn('logout','退出登录','log-out','account-row'))
}
function accountForm(action){
 const add=action==='addAccount',recovery=action==='recovery',remember=action==='rememberLogin'
 dialog(add?'新建独立账户':recovery?'生成一次性恢复码':remember?'设置有效期':'修改登录密码',
 '<div class="stack">'+(add?field('账户名','<input id="newName" maxlength="24">'):field('当前登录密码','<input id="oldPass" type="password">'))+
 (recovery?'<p class="sub">生成后请离线保存，旧恢复码将失效。</p>':remember?field('正常关闭后自动登录（天）','<input id="days" type="number" min="1" max="365" value="30">'):field('新密码，至少 '+PASSWORD_MIN_LENGTH+' 位','<input type="password" id="newPass">')+field('确认密码','<input type="password" id="confirmPass">'))+'</div>',btn('dismiss','取消','','outline')+btn('accountSubmit','确认','','primary','data-id="'+action+'"'))
}
async function accountSubmit(action){
 if(val('newPass')!==val('confirmPass'))throw Error('两次密码不同')
 if(action==='recovery'){
  if(state.session.recovery&&!await askAgain('替换现有恢复码？','原恢复码会立即失效，无法撤回。请及时保存新恢复码。','替换恢复码'))return
  const data=await send('recoveryCode',{confirmed:!!state.session.recovery,password:val('oldPass')})
  state.session=data;const code=data.code;delete data.code
  dialog('请立即单独保存恢复码','<pre>'+E(code)+'</pre><div class="alert">此码只显示一次，可重设密码，请妥善保管。</div>',modalButton('dismiss','我已保存'));render(true);return
 }
 await flush()
 if(action==='addAccount'){
  if(!await askAgain('新建账户并切换？','创建后将退出「'+state.session.name+'」。原账本和文字草稿会保留。'+(files.length?'未入账的附件需重新选择。':''),'创建并切换',false))return
  await send('register',{confirmed:true,name:val('newName'),password:val('newPass'),remember:false})
  resetView()
 }else if(action==='rememberLogin')await send('setRemember',{password:val('oldPass'),days:+val('days'),automatic:true})
 else{
  if(!val('newPass'))throw Error('请输入新密码')
  if(!await askAgain('确认修改登录密码？','更改后请使用新密码登录，原快捷登录凭据将失效。','修改密码'))return
  await send('updateProfile',{confirmed:true,name:state.session.name,password:val('oldPass'),newPassword:val('newPass')})
 }
 dismiss();await boot();toast('账户设置已保存')
}
function apiKey(id){
 const p=state.providers.find(x=>x.id===id)
 dialog(p.label,'<div class="stack">'+field('模型名称','<input id="model" value="'+E(p.model)+'">')+field('API 密钥','<input id="secret" autocomplete="off" type="password" placeholder="请输入完整密钥">')+'<p class="sub">保存在本账户加密账本。清除后如存在系统环境变量，将使用该环境变量。</p></div>',(p.temporary?btn('clearKey','清除密钥','','danger','data-id="'+id+'"'):'')+btn('saveKey','保存密钥','','primary','data-id="'+id+'"'))
}
