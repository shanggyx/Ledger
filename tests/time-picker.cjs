'use strict'
// Hidden test account using the real parser, ledger and renderer modules.
// Run via LEDGER_SCENARIO=tests/time-picker.cjs node tests/typing.cjs.
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict')
const {setTimeout:pause}=require('node:timers/promises')
module.exports=async({dir,win,wc,run,state,version})=>{
 const {ipcMain}=require('electron')
 const root=process.env.LEDGER_UI_PATH||process.cwd()
 const B=require(path.join(root,'ui/core.js')),L=require(path.join(root,'lib/ledger.cjs'))
 const {ingest}=require(path.join(root,'lib/import.cjs'))
 let book=L.blank()
 state.providers=[]
 state.session.name='演示账户'
 const snapshot=()=>({...state,...L.expose(book)})
 ipcMain.removeHandler('ledger')
 ipcMain.handle('ledger',async(e,action,p)=>{
  a.equal(e.sender,wc)
  if(action==='state')return {value:snapshot()}
  if(action==='draft'){state.draft=p.text;return {value:true}}
  if(action==='import')return {value:await ingest({...p,known:book.rows,now:'2026-03-08T10:05'})}
  if(['add','edit','undo'].includes(action)){
   const {next,alerts}=L.apply(book,action,p);book=next
   return {value:{state:snapshot(),alerts}}
  }
  throw Error(action)
 })
 const click=async sel=>{
  const ok=await run(`(()=>{const el=$(${JSON.stringify(sel)});if(!el||el.disabled)return false
   el.scrollIntoView({block:'nearest'});const r=el.getBoundingClientRect()
   if(!el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)))return false
   el.click();return true})()`)
  a.ok(ok,'Not clickable '+sel)
 }
 const act=(name,id)=>click('[data-do="'+name+'"]'+(id?'[data-id="'+id+'"]':''))
 const wait=async expr=>{
  for(let i=0;i<120;i++){if(await run(expr))return;await pause(30)}
  throw Error('Timed out '+expr+' '+await run("$('#whenError')?.textContent||$('#dialogError')?.textContent||''"))
 }
 const fill=(id,value)=>run(`(()=>{const e=$('#${id}');e.value=${JSON.stringify(value)};for(const type of ['input','change'])e.dispatchEvent(new Event(type,{bubbles:true}))})()`)
 const draft=async s=>{await run(`draftEditor.set(${JSON.stringify(s)});preview()`);await wait('dlg.open')}
 const shot=async name=>{
  a.equal(win.isVisible(),false)
  if(process.env.LEDGER_SCALE&&process.env.LEDGER_SCALE!=='1.25')return
  await run("$('#toast').replaceChildren()")
  let img
  for(let i=0;i<7;i++){
   await pause(240);wc.invalidate()
   try{img=await wc.capturePage(undefined,{stayHidden:true,stayAwake:true});if(i&&!img.isEmpty())break}catch{}
  }
  a.ok(img&&!img.isEmpty())
  fs.writeFileSync(path.join(dir,name+'.png'),img.resize({width:win.getSize()[0],quality:'best'}).toPNG())
 }
 const metrics=[]
 const check=async mode=>{
  const values=await run(`(()=>{const panel=$('#whenPicker'),shell=panel.getBoundingClientRect(),body=panel.querySelector('.inside')
   const label=panel.querySelector('.when-modes button.sel')
   return {mode:label?.dataset.id,dpr:devicePixelRatio,innerWidth,innerHeight,width:shell.width,height:shell.height,
    overflow:body.scrollWidth-body.clientWidth,
    out:shell.left<0||shell.top<0||shell.bottom>innerHeight+1||shell.right>innerWidth+1,
    clipped:$$('#whenPicker button, #whenPicker input,#whenPicker select').filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+2).map(el=>el.id||el.innerText)}})()`)
  metrics.push(values)
  a.equal(values.mode,mode,JSON.stringify(values))
  a.ok(values.overflow<=1&&!values.out&&!values.clipped.length,JSON.stringify(values))
 }
 await run('send("state").then(s=>{state=s;render()})')
 await draft('早餐 12.50\n地铁 4\n收入 奖学金 300\n2024-02-18 12:14 咖啡 19')
 await check('day')
 await act('whenMode','month')
 await fill('fillMonth','2024-02');await fill('monthPart','中旬')
 await check('month');await shot('month')
 await act('whenApply')
 a.ok(await run("!whenPickerPanel.open&&review.rows.every(r=>r.selected)&&review.rows[0].timing.end==='2024-02-20'&&review.rows[3].at==='2024-02-18T12:14'"))
 await act('whenRow','1')
 await act('whenMode','range')
 await fill('timeFrom','2024-02-29');await fill('timeTo','2024-02-01')
 await act('whenApply')
 a.ok(await run("whenPickerPanel.open&&!!$('#whenError').innerText&&review.rows[1].timing.end==='2024-02-20'"))
 await fill('timeTo','2024-03-02');await check('range')
 await act('whenBack')
 await act('whenRow','1');await act('whenMode','day')
 await fill('fillDay','2024-02-19');await fill('whenSlot','exact');await fill('whenClock','18:05')
 await check('day')
 await act('whenApply')
 await shot('mixed')
 await act('accept');await wait('!dlg.open&&state.rows.length===4')
 a.equal(book.rows[1].at,'2024-02-19T18:05')
 a.equal(book.rows[0].timing.slot,'早上')
 a.deepEqual(B.stats(book.rows),{expense:3550,income:30000,net:26450})
 await act('reports');await wait("!!$('.barcol')");await shot('report')
 await click('.barcol[data-filter="out|t|?"]')
 a.ok(await run("$$('.rrow:not([hidden])').length===1&&$('.rcount').textContent.includes('12.50')"))
 await act('nav','home');await act('unit','day')
 a.ok(await run("!!$('.when-notice')"))
 await act('roughList');a.equal(await run("$$('#list .line').length"),2)
 await click('#list .line')
 a.ok(await run("$('#when').hidden&&$('#whenDisplay').textContent.includes('中旬')"))
 await act('entryTime')
 await act('whenMode','year');await fill('fillYear','2023')
 await check('year');await act('whenApply')
 a.ok(await run("$('#entryBasis').textContent.includes('跨月')"))
 await act('saveEntry');await wait("!dlg.open&&state.rows[0].timing.end==='2023-12-31'")
 await act('undo');await act('confirmUndo');await wait("!dlg.open&&state.rows[0].timing.end==='2024-02-20'")
 await act('undo');await act('confirmUndo');await wait('!dlg.open&&!state.rows.length')
 await act('new');await act('manual');await fill('note','教材');await fill('amount','50.60')
 await act('entryTime');await act('whenMode','month');await fill('fillMonth','2022-09')
 await fill('whenSlot','下午');await act('whenApply');await act('saveEntry')
 await wait("!dlg.open&&state.rows[0].timing.end==='2022-09-30'")
 a.equal(book.rows[0].amount,5060)
 a.equal(book.rows[0].timing.slot,'下午')
 await act('undo');await act('confirmUndo');await wait('!dlg.open&&!state.rows.length')
 // Exercise all picker modes at the smallest supported window size.
 win.setSize(920,660);await pause(150)
 await draft('教材 19\n早餐 8\n2024-02-28 晚饭 16\n忘了日期 公交 3\n收入 兼职 90')
 a.ok(await run('timeTask.groups.length===2'))
 for(const mode of ['day','month','year','range']){
  await act('whenMode',mode);await check(mode)
 }
 await fill('whenSlot','exact');await check('range');await shot('compact')
 await act('whenBack')
 await act('whenMissing')
 await act('whenQuick','yesterday')
 a.ok(await run('timeTask.groups.length===1&&review.rows[0].at!==""&&review.rows[3].missingDay'))
 await click('#whenFirst')
 await act('whenQuick','week')
 a.ok(await run('!whenPickerPanel.open&&review.rows[3].timing.end&&!review.rows[4].at&&!review.rows[4].selected'))
 await act('whenRow','4');await act('whenQuick','now')
 a.ok(await run("!review.rows[4].timing&&review.rows[4].at.slice(0,10)===B.stamp().slice(0,10)"))
 await act('dismiss')
 a.ok(await run("currentDraft().includes('教材 19')&&!state.rows.length"))
 await draft('日期,说明,金额\n2024-03-02,午餐,5\n,地铁,8\n2024-03-12,图书,30')
 await act('whenHint')
 a.ok(await run("review.rows[1].timing.end==='2024-03-12'&&review.rows[1].at.startsWith('2024-03-02')"))
 await fill('slotForAll','晚上');await act('whenSlots')
 a.ok(await run("review.rows[0].timing.slot==='中午'&&review.rows[1].timing.slot==='晚上'"))
 await act('dismiss')
 await draft('午餐 15')
 await run("whenPickerPanel.dispatchEvent(new Event('cancel',{cancelable:true}))")
 a.ok(await run("!whenPickerPanel.open&&dlg.open&&!review.rows[0].selected&&$('[data-do=accept]').disabled"))
 a.equal(win.isVisible(),false)
 fs.writeFileSync(path.join(dir,'time.json'),JSON.stringify({version,metrics},null,2))
 console.log('PASS: hidden time picker, date inference, manual precision and range controls, reports, corrections, cancellation and undo',metrics.length,metrics[0].dpr)
}
