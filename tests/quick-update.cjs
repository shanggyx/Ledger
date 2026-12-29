'use strict'
// Isolated renderer test only. Use LEDGER_SCENARIO=tests/quick-update.cjs with tests/typing.cjs.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {setTimeout:pause}=require('node:timers/promises')
module.exports=async({win,wc,run,state,dir})=>{
 const {ipcMain,BrowserWindow}=require('electron')
 const offer={version:state.version.replace(/\d+$/,n=>String(Number(n)+1)),bytes:2097152,hash:'a'.repeat(64),delta:true,online:true}
 let finish,failDraft=false,checked=0,installs=0
 const events=[]
 const until=async condition=>{
  for(let i=0;i<100;i++){if(await run(condition))return;await pause(30)}
  throw Error('Timed out: '+condition)
 }
 const click=selector=>run('document.querySelector('+JSON.stringify(selector)+').click()')
 const publish=async()=>{
  state.latest=offer
  wc.send('change','update')
  await until("!!$('#upgrade button')")
 }
 const shot=async name=>{
  assert.equal(win.isVisible(),false)
  let image
  for(let i=0;i<7;i++){
   await pause(350)
   wc.invalidate()
   try{image=await wc.capturePage(undefined,{stayHidden:true,stayAwake:true});if(i&&!image.isEmpty())break}catch{}
  }
  assert.ok(image&&!image.isEmpty())
  fs.writeFileSync(path.join(dir,name+'.png'),image.resize({width:win.getSize()[0]}).toPNG())
 }
 ipcMain.removeHandler('ledger')
 ipcMain.handle('ledger',async(e,action,p)=>{
  assert.equal(e.sender,wc)
  if(action==='state')return {value:state}
  if(action==='check'){checked++;return {value:{...state,latest:offer,checked:true}}}
  if(action==='draft'){
   if(failDraft)return {error:'草稿写入失败'}
   await pause(70)
   state.draft=p.text;events.push(action)
   return {value:true}
  }
  if(action==='install'){
   assert.deepEqual(p,{version:offer.version,hash:offer.hash,delta:true,confirmed:true})
   installs++;events.push(action)
   return new Promise(resolve=>{
    finish=reason=>resolve({error:reason})
    wc.send('update-progress',{phase:'正在从 GitHub 下载增量包',percent:37,detail:'1.56 MB / 2.00 MB',cancellable:true})
   })
  }
  throw Error(action)
 })
 ipcMain.on('cancel-update',()=>{events.push('cancel');finish?.('已取消更新')})
 assert.ok(await run("!$('#upgrade button')"))
 await run("draftEditor.set('草稿积累');draftEditor.place(1,3);window.originalEditor=$('#input')")
 await publish()
 assert.ok(await run("window.originalEditor===$('#input')&&currentDraft()==='草稿积累'&&draftEditor.selection.from===1&&draftEditor.selection.to===3"))
 const hit="(()=>{const el=$('#upgrade button'),r=el.getBoundingClientRect(),h=$('header'),target=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return target?.closest('button')===el&&getComputedStyle(el).webkitAppRegion==='no-drag'&&h.scrollWidth<=h.clientWidth+1&&$('.win').getBoundingClientRect().right<=window.innerWidth})()"
 assert.ok(await run(hit))
 await run("draftEditor.set('账单文字 456');$('#upgrade button').click();$('#upgrade button').click()")
 await until("$('#updateProgress')?.value===37")
 assert.deepEqual(events.slice(-2),['draft','install'])
 assert.equal(installs,1);assert.equal(checked,0);assert.equal(state.draft,'账单文字 456')
 assert.ok(await run("screen==='home'&&main.inert&&!dlg.open&&!confirmation.open&&$('#upgrade button').disabled&&!$('[data-do=installNow]')"))
 await shot('one-click')
 await click('[data-do=cancelUpdate]');await until("!upgradeUI&&$('#updatePane').hidden")
 assert.ok(await run("!main.inert&&screen==='home'&&currentDraft()==='账单文字 456'&&window.originalEditor===$('#input')"))
 assert.deepEqual(events.slice(-2),['install','cancel'])
 failDraft=true
 await run("draftEditor.set('不可丢失的草稿');$('#upgrade button').click()")
 await until("$('#updatePane').innerText.includes('草稿写入失败')")
 assert.equal(installs,1)
 assert.ok(await run("currentDraft()==='不可丢失的草稿'&&!main.inert"))
 failDraft=false
 await click('[data-do=retryCheck]');await until("!!$('#upgrade button')&&!upgradeUI")
 assert.equal(checked,1)
 await click('#upgrade button');await until("$('#updateProgress')?.value===37")
 assert.equal(installs,2);assert.equal(state.draft,'不可丢失的草稿')
 finish('网络连接失败');await until("$('#updatePane').innerText.includes('网络连接失败')")
 assert.ok(await run("!$('#upgrade button')&&!main.inert&&window.originalEditor===$('#input')"))
 await click('[data-do=hideOffer]')
 await publish()
 await run("attach([new File(['abc'],'示例.txt')])")
 await click('#upgrade button')
 assert.ok(await run("!!$('[data-do=installNow]')&&files.length===1&&!upgradeUI&&!dlg.open"))
 assert.equal(installs,2)
 await run("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))")
 assert.ok(await run("$('#updatePane').hidden&&files.length===1"))
 await click('[data-do=detach]')
 await click('[data-do=nav][data-id=budget]')
 const changeLimit=amount=>run("(()=>{const f=$('[data-limit]');f.value="+JSON.stringify(amount)+";f.dispatchEvent(new Event('input',{bubbles:true}))})()")
 const guarded=async()=>{
  await click('#upgrade button')
  assert.ok(await run("$('#updatePane').innerText.includes('未保存的预算')&&!!$('[data-do=installNow]')&&!upgradeUI"))
  assert.equal(installs,2)
  await click('[data-do=hideOffer]')
 }
 // Direct input, editing another period and switching screens must all
 // block a one-click restart until the user returns and saves or reverts.
 await run("document.querySelector('[data-limit]').value='29.2'")
 await guarded()
 await changeLimit('29.2')
 await click('[data-do=budgetPeriod][data-id=week]')
 await guarded()
 await click('[data-do=nav][data-id=home]')
 await guarded()
 await click('[data-do=nav][data-id=budget]')
 await click('[data-do=budgetPeriod][data-id=month]')
 assert.equal(await run("$('[data-limit]').value"),'29.2')
 await changeLimit('')
 await click('[data-do=nav][data-id=home]')
 win.setSize(920,660)
 await run("document.documentElement.style.setProperty('--side','326px');state.session.name='测试账户名称很长也能更新';nav();icons()")
 await pause(250)
 assert.ok(await run(hit),'header overflow or not clickable')
 await shot('small-offer')
 await click('#upgrade button');await until("$('#updateProgress')?.value===37")
 wc.send('update-progress',{phase:'正在安装增量更新',percent:76,detail:'正在写入程序文件',cancellable:false})
 await until("$('#updateProgress')?.value===76")
 await run("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))")
 assert.ok(await run("main.inert&&!upgradeUI.cancelled&&!upgradeUI.cancellable&&$('[data-do=cancelUpdate]').hidden"))
 await shot('small-install')
 assert.equal(installs,3)
 assert.equal(BrowserWindow.getAllWindows().length,1)
 assert.equal(win.isVisible(),false)
 finish('结束模拟安装');await until("!upgradeUI")
 console.log('PASS: clickable background offer, one install per click, saved draft first, cancel, failed write, retry, attachments, budget, narrow window and non-cancellable phase')
}
