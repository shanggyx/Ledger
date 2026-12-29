'use strict'
// Run with LEDGER_SCENARIO=tests/import-guide.cjs node tests/typing.cjs.
// Hidden fixture. Intercept file clicks and use in-memory File objects only.
const a=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs')
const {setTimeout:pause}=require('node:timers/promises')
module.exports=async({win,wc,dir,run,version})=>{
 const click=sel=>run('document.querySelector('+JSON.stringify(sel)+').click()')
 const wait=async expr=>{
  for(let i=0;i<90;i++){if(await run(expr))return;await pause(35)}
  throw Error(expr+' '+await run("$('#dialogError')?.textContent||$('#toast').textContent"))
 }
 const metrics=[]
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
 await run(`(()=>{
  window.pickClicks=[]
  document.addEventListener('click',e=>{if(e.target.type==='file'){e.preventDefault();pickClicks.push(e.target.id)}},true)
  window.fakeDrop=(name,size=1)=>{
   const dt=new DataTransfer()
   dt.items.add(new File([new Uint8Array(size)],name,{lastModified:103}))
   const target=$('.import-sample')
   for(const type of ['dragover','drop'])target.dispatchEvent(new DragEvent(type,{dataTransfer:dt,bubbles:true,cancelable:true}))
  }
  state.prefs.inputCaps={...InputLimits.defaults,count:6,single:3,total:8}
  draftEditor.set('2026-02-18\\n午餐 25\\nhttps://example.com/a.csv')
  attach([new File(['地铁 3'],'已有账单.txt')])
  window.original=currentDraft()
 })()`)
 await click('#nav [data-do=import]')
 await wait("dlg.open&&!!$('#importFiles')")
 a.ok(await run("pickClicks.length===0&&$('.import-drop').innerText.includes('2 / 6')&&$('.import-drop').innerText.includes('3 MB')&&$('.import-drop').innerText.includes('8 MB')"))
 a.equal(await run("$('#importFiles').accept"),await run("$('#files').accept"))
 a.equal(await run("$('#importFiles').accept.split(',').length"),13)
 a.ok(await run("$$('.import-kinds button').length===5&&$$('.import-sample tbody tr').length===3"))
 await click('[data-do=chooseFiles]')
 a.deepEqual(await run('pickClicks'),['importFiles'])
 await run("$('#importFiles').dispatchEvent(new Event('cancel',{bubbles:true}))")
 a.ok(await run("dlg.open&&currentDraft()===original&&files.length===1"))
 await click('#panel [data-do=dismiss]')
 a.ok(await run("!dlg.open&&currentDraft()===original&&files.length===1"))
 await click('main [data-do=import]')
 await wait("dlg.open&&!!$('#importFiles')")
 for(const [w,h] of [[1536,824],[920,660]]){
  win.setSize(w,h)
  await wait('Math.abs(innerWidth-'+w+')<=2')
  for(const id of ['sheet','text','pdf','zip','json']){
   await click('[data-do=importType][data-id='+id+']')
   const m=await run(`(()=>{
    const dropdown=$('#importFiles'),body=$('#panel .inside'),grid=$('.import-columns'),sample=$('.import-sample')
    const controls=$$('.import-kinds button[aria-pressed=true]')
    return {id:controls[0].dataset.id,y:dlg.getBoundingClientRect().top,w:innerWidth,h:innerHeight,dpr:devicePixelRatio,active:controls.length,
     files:dropdown.accept.split(',').every(s=>$('.import-kinds').innerText.includes(s.slice(1).toUpperCase())),
     overflow:[dlg,body,grid,sample,...$$('.import-kinds button')].some(e=>e.scrollWidth>e.clientWidth+1),
     scroll:body.scrollHeight-body.clientHeight,
     visible:dlg.getBoundingClientRect().bottom<=innerHeight&&$('[data-do=chooseFiles]').getBoundingClientRect().bottom<=innerHeight,
     templates:$$('#importExample [data-do=template]').map(x=>x.dataset.id),
     icons:$$('.import-kinds svg').length}
   })()`)
   metrics.push(m)
   console.log(m.id,m.w,m.dpr,m.scroll,m.overflow)
   if(w===1536||id==='sheet')await shot('import-'+id+(w===920?'-small':''))
   a.ok(m.active===1&&m.files&&m.id===id&&m.visible&&!m.overflow&&m.icons===5,JSON.stringify(m))
   a.deepEqual(m.templates,({sheet:['xlsx','csv'],text:['txt','docx'],pdf:[],json:['json'],zip:[]})[id])
   a.ok(m.scroll<=1,'Guide has unexpected vertical overflow '+JSON.stringify(m))
   a.ok(Math.abs(metrics.find(x=>x.w===m.w).y-m.y)<2,'Guide jumped when switching types '+JSON.stringify(m))
  }
 }
 a.ok(await run("pickClicks.length===1&&currentDraft()===original&&!state.rows.length&&files.length===1"))
 await run("fakeDrop('旧表格.xls')")
 a.ok(await run("!!$('#dialogError')?.textContent.includes('XLSX')&&files.length===1"))
 await run("fakeDrop('太大.csv',3145729)")
 a.ok(await run("$('#dialogError')?.textContent.includes('3 MB')&&files.length===1"))
 await run("fakeDrop('第二笔.CSV')")
 a.ok(await run("!dlg.open&&files.length===2&&currentDraft()===original&&!state.rows.length"))
 await run("go('home','list')")
 await click('#nav [data-do=import]')
 await run("dlg.dispatchEvent(new Event('cancel',{cancelable:true}))")
 a.ok(await run("!dlg.open&&tab==='list'&&files.length===2&&currentDraft()===original"))
 await run("go('budget');document.querySelector('[data-limit=正餐]').value='55'")
 await click('#nav [data-do=import]')
 await run("fakeDrop('三月记录.pdf')")
 a.ok(await run("!dlg.open&&screen==='budget'&&pendingEdits()&&document.querySelector('[data-limit=正餐]').value==='55'&&files.length===3&&currentDraft()===original"))
 await run("document.querySelector('[data-limit=正餐]').value=''")
 await click('#nav [data-do=import]')
 await run("fakeDrop('礼物.DOCX')")
 a.ok(await run("!dlg.open&&screen==='home'&&tab==='overview'&&files.length===4&&$$('.chips button').length===4&&!state.rows.length&&currentDraft()===original"))
 await click('[data-do=pick]')
 a.deepEqual(await run('pickClicks'),['importFiles','files'])
 a.equal(win.isVisible(),false)
 fs.writeFileSync(path.join(dir,'import-guide.json'),JSON.stringify({version,metrics},null,2))
 console.log('PASS guide, cancel, original draft, validation, drag/drop, unsaved edits, shortcut and no automatic picker')
}
