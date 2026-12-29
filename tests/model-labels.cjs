'use strict'
// A real, always hidden renderer with deliberately delayed responses in an isolated IPC
// session. This test cannot use a real account, API key or desktop window.
const a=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs')
const {setTimeout:pause}=require('node:timers/promises')
module.exports=async({win,wc,dir,run,state,version})=>{
 const click=sel=>run('document.querySelector('+JSON.stringify(sel)+').click()')
 const wait=async expr=>{
  for(let i=0;i<90;i++){if(await run(expr))return;await pause(35)}
  throw Error(expr+' '+await run("$('#dialogError')?.textContent||$('#toast').textContent"))
 }
 const {ipcMain,BrowserWindow}=require('electron')
 const shot=async name=>{
  if(process.env.LEDGER_SCALE!=='1.25')return
  a.equal(win.isVisible(),false)
  let img
  for(let n=0;n<6;n++){
   wc.invalidate();await pause(210)
   try{img=await wc.capturePage(undefined,{stayHidden:true,stayAwake:true});if(n>=2&&!img.isEmpty())break}catch{}
  }
  a.ok(img&&!img.isEmpty());fs.writeFileSync(path.join(dir,name+'.png'),img.resize({width:win.getSize()[0],quality:'best'}).toPNG())
 }
 const root=path.resolve(process.env.LEDGER_UI_PATH||process.cwd())
 const L=require(path.join(root,'lib/ledger.cjs'))
 const press=name=>click('[data-do='+name+']')
 const profiles=[
  ['gpt-api','GPT API','gpt-4.1-mini'],['gemini-api','Gemini API','gemini-2.5-flash'],
  ['deepseek-api','DeepSeek API','deepseek-chat'],['codex','Codex CLI'],['gemini','Gemini CLI'],
  ['cursor','Cursor CLI'],['agy','Antigravity CLI']
 ]
 const providers=profiles.map(([id,label,model])=>({id,label,model:model||'客户端设置',env:'MODEL_TEST',ready:true}))
 const draft='2026-12-02  早餐 12 元\n2026-12-03  地铁 4 元'
 Object.assign(state,{revision:0,providers,draft})
 state.session.name='演示账户'
 state.prefs=L.selectModel(state.prefs,'local')
 let sent=[],flushed=0,cancelled=0,job,finish,handle=0
 const selected=()=>providers.find(x=>x.id===state.prefs.provider)
 const view=(index=job.done)=>({...job,index,issues:[],context:[],source:'演示账单.docx',
  lines:[{text:'2026-12-02  早餐 12 元'},{text:'2026-12-03  地铁 4 元'}]})
 ipcMain.removeHandler('ledger')
 ipcMain.handle('ledger',async(e,action,p)=>{
  a.equal(e.sender,wc)
  if(action==='draft'){state.draft=p.text;return {value:true}}
  if(action==='state')return {value:state}
  if(action==='session')return {value:state.session}
  if(action==='model'){
   state.prefs=L.selectModel(state.prefs,p.provider)
   return {value:{state,alerts:[]}}
  }
  if(action==='import'){
   a.equal(p.organize,true);a.equal(p.intake,state.prefs.provider)
   job={id:'job'+(++handle),done:0,count:0,batches:202}
   return {value:view()}
  }
  if(action==='organizeResume'){
   a.equal(p.id,state.organization.id)
   job={...job,id:'job'+(++handle)}
   return {value:{...view(),saved:state.organization,sameText:p.input===draft}}
  }
  if(action==='organizeDiscard'){
   a.ok(p.confirmed);a.equal(p.id,state.organization.id)
   state.organization=null
   return {value:true}
  }
  if(action==='organize'){
   a.equal(p.id,job.id)
   if(p.preview!==undefined)return {value:view(p.preview)}
   a.ok(p.confirmed);a.equal(p.model,selected().model)
   a.ok(!finish,'overlapping requests')
   sent.push([selected().id,job.done])
   return await new Promise(resolve=>{
    finish=(error=false)=>{
     finish=null
     if(error)return resolve({error:'测试网络中断'})
     job.done++;job.count+=24
     const info=selected()
     state.organization={id:'stored',provider:info.id,label:info.label,model:info.model,done:job.done,
      count:job.count,batches:202,force:'',flight:false}
     resolve({value:{...job,finished:false,saved:state.organization}})
    }
   })
  }
  throw Error(action)
 })
 ipcMain.on('flushed',()=>{flushed++})
 ipcMain.on('cancel-intake',()=>{cancelled++})
 ipcMain.on('window',(_,msg)=>{if(msg==='close')wc.send('change','flush')})
 const choose=async id=>{
  await run(`go('settings','ai');$('#provider').value=${JSON.stringify(id)};$('#provider').dispatchEvent(new Event('change',{bubbles:true}))`)
  await press('saveAI')
  await wait('state.prefs.provider==='+JSON.stringify(id))
  await run("go('home');$('#toast').replaceChildren()")
 }
 const contains=async(sel,txt)=>a.ok(await run(`$(${JSON.stringify(sel)}).textContent.includes(${JSON.stringify(txt)})`),sel+' missing '+txt)
 const fit=async sel=>a.ok(await run(`$$(${JSON.stringify(sel)}).every(el=>el.scrollWidth<=el.clientWidth+1)`),'overflow '+sel)
 const waitCall=async n=>{
  for(let i=0;i<150;i++){
   if(finish&&sent.length===n)return
   await pause(20)
  }
  throw Error('Waiting on request '+n+' '+await run("dlg.innerText.slice(0,230)"))
 }
 // Dispatch Chromium keyboard input only to the hidden test WebContents.
 // A synthetic cancel event alone misses non-cancelable native closes.
 const escape=async()=>{
  a.equal(win.isVisible(),false)
  a.equal(win.isFocused(),false)
  a.equal(wc,win.webContents)
  await run("window.escSeen=0;window.addEventListener('keydown',e=>{if(e.key==='Escape')window.escSeen++},{capture:true,once:true})")
  wc.sendInputEvent({type:'keyDown',keyCode:'Escape'})
  wc.sendInputEvent({type:'keyUp',keyCode:'Escape'})
  await pause(65)
  a.equal(await run('window.escSeen'),1)
 }
 await run(`Object.assign(state,${JSON.stringify(state)});draftEditor.set(state.draft);nav();icons();intakeHint()`)
 await contains('#aiHint','本机完成')
 for(const [id,label,model] of profiles){
  const expected=model?label+'（'+model+'）':label
  await choose(id)
  await contains('#aiHint',expected)
  a.ok(await run("!$('#aiHint').textContent.includes('客户端设置')"))
  if(!model)await contains('#aiHint','云端')
  if(['gpt-api','codex'].includes(id))await shot(id==='codex'?'model-codex':'model-gpt')
  await press('organize')
  await wait("!!$('#organizer .org-preview')")
  await contains('#organizer b',expected)
  await contains('#aiHint',expected);await contains('#aiHint','日期和金额')
  await fit('#panel,#organizer,#aiHint')
  a.equal(sent.length,0)
  await escape()
  await wait('!dlg.open')
  await contains('#aiHint','去重')
  a.equal(await run('currentDraft()'),draft)
 }
 await choose('gpt-api')
 const update=async model=>{
  providers[0].model=model
  wc.send('change','update')
  await wait("$('#aiHint').textContent.includes("+JSON.stringify(model)+")")
 }
 await update('gpt-second-model')
 await run("localOnce=true;intakeHint()")
 await contains('#aiHint','恢复 GPT API（gpt-second-model）')
 await press('restoreModel')
 await run("state.prefs.needsModelSave=true;intakeHint()")
 await contains('#aiHint','本机规则')
 await run("state.prefs.needsModelSave=false;state.providers[0].ready=false;intakeHint()")
 await contains('#aiHint','尚未配置')
 await update('gpt-'+'m'.repeat(116))
 win.setSize(920,660)
 await press('organize');await wait("!!$('#organizer .org-preview')")
 await fit('#aiHint,#panel,#organizer,#organizer p,main')
 await escape();await wait('!dlg.open')
 win.setSize(1320,904)
 await update('gpt-4.1-mini')
 await press('organize');await wait("!!$('#organizer .org-preview')")
 await shot('model-preview')
 await press('organizeRun');await waitCall(1)
 await contains('.org-service','GPT API（gpt-4.1-mini）')
 await contains('#orgStatus','第 1 / 202 批')
 const oldCancels=cancelled
 // Simulate the native dialog cancel and all ways out without desktop input.
 await escape();await wait('confirmation.open')
 a.ok(await run("dlg.open&&document.activeElement.id==='keep'&&$('#keep').textContent==='继续整理'"))
 await shot('model-protect')
 await escape();await wait('!confirmation.open&&dlg.open')
 for(let i=0;i<3;i++){
  await escape();await wait('confirmation.open&&dlg.open')
  await escape();await wait('!confirmation.open&&dlg.open')
 }
 await run("dlg.dispatchEvent(new Event('cancel',{cancelable:true}))")
 await wait('confirmation.open&&dlg.open')
 await escape();await wait('!confirmation.open&&dlg.open')
 a.equal(sent.length,1);a.equal(cancelled,oldCancels)
 await click('#panel .cardhead [data-do=dismiss]')
 await wait('confirmation.open');await click('#keep')
 await click('#panel .actions [data-do=dismiss]')
 await wait('confirmation.open');await click('#keep')
 wc.send('change','flush');wc.send('change','flush')
 await wait('confirmation.open');await contains('#sensitiveTitle','退出')
 await click('#keep')
 a.equal(flushed,0);a.equal(cancelled,oldCancels)
 a.ok(await run("['F5','r','w'].every(key=>!document.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key,ctrlKey:key!=='F5'})))"))
 await wait('confirmation.open')
 await escape();await wait('!confirmation.open')
 await click('[data-do=nav][data-id=settings]')
 a.ok(await run("screen==='home'&&dlg.open"))
 // The original job is still advancing. Stop at the next committed page.
 for(let n=2;n<=13;n++){finish();await waitCall(n)}
 await contains('#orgStatus','第 13 / 202 批')
 await shot('model-organize')
 await press('organizePause')
 await contains('#organizer','不会发送下一批')
 a.equal(sent.length,13);a.equal(cancelled,oldCancels)
 finish()
 await wait("!!$('[data-do=organizeContinue]')")
 await pause(100)
 a.equal(sent.length,13)
 await contains('#orgStatus','已完成 13 / 202')
 await shot('model-paused')
 await press('organizeContinue');await waitCall(14)
 a.equal(sent.at(-1)[1],13)
 finish(true);await wait("dlg.innerText.includes('整理中断')")
 await contains('#organizer','GPT API（gpt-4.1-mini）')
 await press('organizeRun');await waitCall(15)
 a.equal(sent.at(-1)[1],13)
 await escape();await wait('confirmation.open')
 await click('#proceed')
 await wait("dlg.innerText.includes('正在暂停')")
 a.equal(flushed,0)
 finish()
 await wait("!dlg.open&&!$('#savedOrganization').hidden")
 await contains('#savedOrganization','14 / 202 批')
 await shot('model-return')
 // Reload with an empty renderer. Only the saved progress is available.
 const boot=new Promise(resolve=>ipcMain.once('page-ready',resolve))
 wc.reload();await boot
 await wait("!!$('#savedOrganization')&&!$('#savedOrganization').hidden")
 // Moving to a relay with the same provider and model still requires preview.
 providers[0].destination='https://relay.example/team/v1/chat/completions'
 await choose('gpt-api')
 await press('organizeResume');await wait("!!$('.org-preview')")
 await contains('#organizer','请求地址已更改')
 await contains('#organizer',providers[0].destination)
 await contains('#aiHint','relay.example')
 await shot('model-route')
 a.equal(sent.length,15)
 await escape();await wait('!dlg.open')
 await choose('codex')
 await press('organizeResume');await wait("!!$('.org-preview')")
 await contains('#organizer','上次使用 GPT API（gpt-4.1-mini）')
 await contains('#organizer','改用 Codex CLI');await contains('#organizer','从第 15 批')
 await shot('model-switch')
 a.equal(sent.length,15)
 await press('organizeRun');await waitCall(16)
 await contains('.org-service','Codex CLI')
 await contains('#aiHint','Codex CLI')
 await fit('#panel,#orgStatus,.org-service,#aiHint')
 a.deepEqual(sent.at(-1),['codex',14])
 wc.send('change','flush')
 await wait("confirmation.open")
 await click('#proceed')
 await wait("dlg.innerText.includes('正在暂停')")
 a.equal(flushed,0)
 finish()
 await wait('closed')
 await pause(100)
 a.equal(flushed,1);a.equal(sent.length,16)
 a.equal(state.organization.done,15)
 a.equal(BrowserWindow.getAllWindows().length,1)
 a.equal(win.isVisible(),false)
 console.log('PASS: native repeated Escape, 3 API models, 4 CLIs, local, unconfigured and one-off modes, 202 batches, Esc/X/back/refresh/close, pause, retry, restore and safe switch',version,process.env.LEDGER_SCALE)
}
