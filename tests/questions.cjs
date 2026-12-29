'use strict'
// Real renderer, parser and ledger, fake model replies and an isolated IPC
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
 const O=require(path.join(root,'lib/organize.cjs')),L=require(path.join(root,'lib/ledger.cjs'))
 const B=require(path.join(root,'ui/core.js')),{ingest}=require(path.join(root,'lib/import.cjs'))
 const set=(id,v)=>run(`(()=>{const el=$(${JSON.stringify(id)});el.value=${JSON.stringify(v)};el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))})()`)
 const press=name=>click('[data-do='+name+']')
 const when='2026-12-'
 const lines=['07|地铁|金额忘了','08|地铁|没有记录价格','09|地铁|票价不详','10|湖畔小店|付 16','11|湖畔小店|付 22','12|兼职|300','13|兼职|500','14|午餐|20']
 const draft=lines.map(s=>when+s).join('\n')+'\n公交|2'
 const fake=lines.map((s,i)=>({line:i+1,note:s.split('|')[1],amount:['','','','16','22','300','500','20'][i],
  date:when+s.slice(0,2),kind:i===5||i===6?'unknown':'out',label:''}))
 fake.push({line:9,note:'公交',amount:'2',date:'',kind:'out',label:''})
 let calls=0,added=0,job,book=L.blank()
 Object.assign(state,{revision:0,providers:[{id:'gpt-api',label:'GPT API',model:'gpt-4.1-mini',ready:true}]})
 state.prefs.provider='gpt-api'
 ipcMain.removeHandler('ledger')
 ipcMain.handle('ledger',async(e,action,p)=>{
  a.equal(e.sender,wc)
  if(action==='draft'){state.draft=p.text;return {value:true}}
  if(action==='state')return {value:state}
  if(action==='import'){
   a.equal(p.input,draft);a.equal(p.organize,true);a.equal(p.intake,'gpt-api')
   job=O.create(await ingest(p),'gpt-api')
   return {value:job.preview()}
  }
  if(action==='organize'){
   a.ok(p.confirmed&&p.id===job.id)
   return {value:await job.next(async (id,prompt)=>{
    calls++
    a.equal(id,'gpt-api');a.match(prompt,/金额忘了/)
    return {text:JSON.stringify({items:fake})}
   })}
  }
  if(action==='add'){
   added++
   a.ok(p.items.every(r=>!('snippet' in r||'gaps' in r)))
   const {next,alerts}=L.apply(book,action,p)
   book=next;Object.assign(state,{rows:next.rows,revision:book.revision})
   return {value:{alerts,state}}
  }
  throw Error(action)
 })
 await run(`Object.assign(state,${JSON.stringify(state)});state.session.name='演示账户';state.draft=${JSON.stringify(draft)};draftEditor.set(state.draft);nav();icons();intakeHint()`)
 await press('organize')
 await wait("!!$('#organizer .org-preview')")
 a.equal(calls,0)
 await shot('organize')
 await press('organizeRun')
 await wait("$('#clarifications').open")
 const question=async (field,n)=>{
  a.ok(await run("$('#clarifications').open&&!$('#whenPicker').open&&$('#answersTitle').textContent.includes("+JSON.stringify(field)+")&&$('.answer-topic').textContent.includes('"+n+" 笔')"),await run("$('#clarifications').innerText.slice(0,230)"))
  a.ok(await run("$$('#clarifications,#clarifications .inside,.answer-row').every(el=>el.scrollWidth<=el.clientWidth+1)"))
 }
 await question('收入',2)
 await set('#gap-all','in')
 await press('answerApply')
 await question('金额',3)
 a.equal(await run("review.rows.filter(r=>r.kind==='in').length"),2)
 await set('#gap-all','-2');await press('answerApply')
 a.ok(await run("$('#answerError').textContent.includes('金额')&&review.rows[0].amount===''"))
 await set('#gap-all','4')
 a.equal(win.isVisible(),false)
 wc.sendInputEvent({type:'keyDown',keyCode:'Escape'})
 wc.sendInputEvent({type:'keyUp',keyCode:'Escape'})
 await wait("confirmation.open&&$('#clarifications').open")
 a.ok(await run("confirmation.open&&document.activeElement.id==='keep'"))
 await click('#keep')
 await press('answerSkip')
 a.ok(await run("confirmation.open&&$('#clarifications').open"))
 await click('#keep')
 a.equal(await run("val('gap-all')"),'4')
 await shot('questions')
 await click('[data-do=answerMode][data-id=individual]')
 a.equal(await run("val('gap-2')"),'4')
 await set('#gap-1','0')
 await set('#gap-2','')
 await shot('per-row')
 await press('answerApply')
 await question('哪一类',2)
 await press('answerSkip')
 await wait("$('#whenPicker').open")
 a.ok(await run("timeTask.targets.length===1"))
 await set('#fillDay','2026-12-15')
 await press('whenApply')
 a.ok(await run("!$('#clarifications').open&&!$('#whenPicker').open&&review.needed===3"))
 a.deepEqual(await run("review.rows.slice(0,3).map(r=>r.amount)"),['4.00','0.00',''])
 await press('all')
 a.equal(await run("review.rows.filter(r=>r.selected).length"),6)
 a.equal(await run("$$('.review [data-key=selected]:disabled').length"),3)
 await press('answerOpen')
 await question('金额',1)
 await press('answerSkip')
 await question('哪一类',2)
 await set('#gap-all','外卖')
 await press('answerApply')
 a.equal(await run("review.needed"),1)
 await press('answerOpen')
 await question('金额',1)
 await run("$('#clarifications').dispatchEvent(new Event('cancel',{cancelable:true}))")
 a.equal(await run("$('#clarifications').open"),false)
 a.equal(await run("currentDraft()"),draft)
 a.equal(added,0)
 await set('.review[data-index="2"] [data-key=amount]','5.50')
 a.ok(await run("review.needed===0&&review.rows.every(r=>r.selected)&&!$('[data-do=accept]').disabled"))
 a.equal(calls,1)
 await press('accept')
 await wait("!dlg.open&&state.rows.length===9")
 a.equal(added,1)
 a.deepEqual([B.stats(book.rows).expense,B.stats(book.rows).income],[6950,80000])
 a.equal(L.apply(book,'undo',{revision:book.revision}).next.rows.length,0)
 a.equal(BrowserWindow.getAllWindows().length,1)
 a.equal(win.isVisible(),false)
 console.log('PASS: preview, grouped answers, per-item overrides, zero, skips, dates, manual correction, summary, add and undo',version,process.env.LEDGER_SCALE)
}
