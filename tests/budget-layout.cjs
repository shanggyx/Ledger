'use strict'
// Run with LEDGER_SCENARIO=tests/budget-layout.cjs node tests/typing.cjs.
// Uses only a hidden window, mock IPC and an in-memory ledger.
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict')
const {setTimeout:pause}=require('node:timers/promises')
module.exports=async({dir,win,wc,run,state,version})=>{
 const {ipcMain}=require('electron')
 const root=process.env.LEDGER_UI_PATH||process.cwd()
 const B=require(path.join(root,'ui/core.js')),L=require(path.join(root,'lib/ledger.cjs'))
 const items=Object.entries({'正餐':'1136.52','外卖':'70','咖啡茶饮':'46.28','房租':'3200','水电燃气':'98.05','公共交通':'66.5','打车骑行':'18','AI 工具':'1948.36','科研 API':'189','算力与云服务':'520','服饰鞋包':'138','运动爱好':'26','医疗药品':'13'}).map(([label,amount])=>({at:B.stamp(),kind:'out',amount,label,note:label}))
 let book=L.apply(L.blank(),'add',{revision:0,items}).next
 const sample=book
 const fresh=()=>({...state,...L.expose(book),session:{...state.session,name:'演示账户'}})
 ipcMain.removeHandler('ledger')
 ipcMain.handle('ledger',async(e,action,p)=>{
  a.equal(e.sender,wc)
  if(action==='state')return {value:fresh()}
  if(action==='draft')return {value:true}
  if(['limits','undo'].includes(action)){
   const {next,alerts}=L.apply(book,action,p)
   book=next
   return {value:{state:fresh(),alerts}}
  }
  throw Error(action)
 })
 const update=()=>run("send('state').then(s=>{state=s;go('budget')})")
 const click=sel=>run('document.querySelector('+JSON.stringify(sel)+').click()')
 const wait=async cond=>{
  for(let i=0;i<160;i++){if(await run(cond))return;await pause(25)}
  throw Error(cond+' '+await run("$('#toast').innerText"))
 }
 const shot=async name=>{
  a.equal(win.isVisible(),false)
  if(process.env.LEDGER_SCALE&&process.env.LEDGER_SCALE!=='1.25')return
  await run("$('#toast').replaceChildren();main.scrollTop=0")
  let img
  for(let i=0;i<8;i++){
   await pause(225);wc.invalidate()
   try{img=await wc.capturePage(undefined,{stayHidden:true,stayAwake:true});if(i>1&&!img.isEmpty())break}catch{}
  }
  a.ok(img&&!img.isEmpty())
  fs.writeFileSync(path.join(dir,name+'.png'),img.resize({width:win.getSize()[0],quality:'best'}).toPNG())
 }
 // Measure the field edge, the currency's right edge and the vertical centre
 // across cards. Include long labels and the lowest and highest supported sums.
 function inspect(){
  const cards=$$('.limit-card'),fields=$$('[data-limit]')
  const failures=[],lines=[],widths=[],positions=new Map()
  const rect=e=>e.getBoundingClientRect()
  const check=(ok,reason)=>{if(!ok)failures.push(reason)}
  check(cards.length===B.groups.length-1,'group count')
  check(new Set(fields.map(x=>x.dataset.limit)).size===fields.length,'duplicate input')
  check(fields.length===cards.length+B.categories.filter(c=>c.kind==='out').length,'input count')
  check(main.scrollWidth<=main.clientWidth+1,'horizontal main scroll')
  for(const card of cards){
   const rows=[...card.querySelectorAll('.limitrow')],outer=rect(card)
   const title=rows[0].querySelector('.limit-name').textContent.trim()
   check(card.querySelectorAll('.limit-main').length===1&&rows[0].classList.contains('limit-main'),'header '+title)
   check(rows.filter(row=>row.querySelector('.limit-name').textContent.trim()===title).length===1,'duplicate '+title)
   check(card.scrollWidth<=card.clientWidth+1,'overflow '+title)
   const y=Math.round(outer.y)
   if(!positions.has(y))positions.set(y,[])
   const line=positions.get(y)
   let end,amountEdge
   for(const [i,row] of rows.entries()){
    const name=row.querySelector('.limit-name'),used=row.querySelector('.limit-used'),input=row.querySelector('input')
    const label=input.dataset.limit,amount=rect(used),field=rect(input),level=field.top+field.height/2
    check(name.textContent.trim()===label&&input.getAttribute('aria-label').includes(label),'label '+label)
    check(name.scrollWidth<=name.clientWidth+1&&rect(name).right<=amount.left+0.5,'name overflow '+label)
    check(amount.right+5<=field.left&&field.right<=outer.right-10,'spacing '+label)
    check(input.scrollWidth<=input.clientWidth+1,'input overflow '+label)
    check(used.scrollWidth<=used.clientWidth+1,'amount overflow '+label)
    check(Math.abs(level-amount.top-amount.height/2)<1&&Math.abs(level-rect(name).top-rect(name).height/2)<1,'centre '+label)
    if(i){
     check(Math.abs(end-field.right)<1&&Math.abs(amountEdge-amount.right)<1,'column '+label)
    }else{end=field.right;amountEdge=amount.right}
    widths.push(field.width)
    if(line[i]===undefined)line[i]=level
    check(Math.abs(line[i]-level)<1,'row '+label+' '+level+' '+line[i])
    if(input.value==='')check(input.placeholder==='不限'&&!row.querySelector('.limit-status'),'empty '+label)
    const status=row.querySelector('.limit-status')
    if(status){
     const bar=status.querySelector('.track'),text=rect(status.querySelector('small')),toggle=rect(status.querySelector('button'))
     check(text.right+12<=toggle.left&&text.width>0,'status spacing '+label)
     check(status.scrollWidth<=status.clientWidth+1&&status.querySelector('small').scrollWidth<=text.width+1,'status fit '+label)
     if(bar)check(rect(bar).bottom+6<=Math.min(text.top,toggle.top)&&Math.abs(rect(bar).width-rect(status).width)<1,'progress line '+label)
    }
   }
   lines.push({name:title,left:outer.left,top:outer.top,width:outer.width,fieldRight:outer.right-end,usedRight:outer.right-amountEdge})
  }
  check(Math.max(...widths)-Math.min(...widths)<1,'field widths')
  return {dpr:devicePixelRatio,width:innerWidth,height:innerHeight,columns:lines.filter(r=>r.top===lines[0].top).length,lines,failures}
 }
 const metrics=[]
 async function testLayout(mode,width,height,side=218){
  win.setSize(width,height)
  await run("document.documentElement.style.setProperty('--side','"+side+"px');main.scrollTop=0")
  await wait('Math.abs(innerWidth-'+width+')<=2')
  const r=await run('('+inspect.toString()+')()')
  metrics.push({mode,side,...r})
  if(width===1536&&mode!=='large'&&side===218)a.equal(r.columns,4)
  a.deepEqual(r.failures,[],mode+' '+width+'/'+side+' '+r.failures.join(', '))
 }
 await update()
 const used=label=>run("document.querySelector('[data-limit=\""+label+"\"]').closest('.limitrow').querySelector('.limit-used').textContent")
 a.equal(await used('餐饮'),'¥1,252.80')
 a.equal(await used('学习科研'),'¥2,657.36')
 a.equal(await used('人情社交'),'¥0.00')
 a.ok(await run("!pendingEdits()&&$$('[data-limit]').every(x=>x.value==='')"))
 await testLayout('empty',1536,824)
 await shot('budget')
 await click('[data-do=saveLimits]')
 await wait('state.revision===2')
 a.deepEqual(book.limits,{})
 await run("document.querySelector('[data-limit=餐饮]').value='1500';document.querySelector('[data-limit=正餐]').value='1000';document.querySelector('[data-limit=居住]').value='4500';document.querySelector('[data-limit=外卖]').value='0';document.querySelector('[data-limit=人情社交]').value='0';document.querySelector('[data-limit=算力与云服务]').value='650.40'")
 a.ok(await run('pendingEdits()'))
 await click('[data-do=saveLimits]');await wait('state.revision===3&&dlg.open')
 a.deepEqual(book.limits,{餐饮:150000,正餐:100000,外卖:0,居住:450000,算力与云服务:65040,人情社交:0})
 a.ok(await run("dlg.innerText.includes('正餐 超出 ¥136.52')&&dlg.innerText.includes('外卖 超出 ¥70.00')"))
 await click('dialog [data-do=dismiss].primary')
 a.ok(await run("!pendingEdits()&&$$('.limit-status').length===6&&$$('.limitrow.over').length===2&&document.querySelector('[data-limit=人情社交]').value==='0.00'"))
 await testLayout('mixed',1536,824)
 await shot('budget-mixed')
 for(const [width,side] of [[1322,218],[1230,185],[1150,185],[1120,193],[1100,326],[920,193],[920,326]]){
  await testLayout('mixed',width,660,side)
  if(width===920&&side===193)await shot('budget-compact')
 }
 await click('main [data-do=undo]');await wait('dlg.open');await click('[data-do=confirmUndo]');await wait('state.revision===4')
 a.deepEqual(book.limits,{})
 a.ok(await run("$$('[data-limit]').every(x=>x.value===''&&x.placeholder==='不限')&&!pendingEdits()"))
 const all=B.categories.filter(c=>c.kind==='out').flatMap(c=>[c.label,c.group])
 book={...sample,limits:Object.fromEntries(all.map(key=>[key,100000]))};await update()
 await testLayout('all',1536,824)
 await testLayout('all',920,660)
 book={...sample,rows:[...sample.rows,{...sample.rows[0],label:'家庭支持',amount:890000000000012}],limits:{人情社交:999999999999,算力与云服务:999999999999}}
 await update()
 await testLayout('large',1536,824)
 await testLayout('large',920,660,326)
 await shot('budget-large')
 // Toggle individual parent and child limits without touching the source expenses.
 book=sample;await update()
 const input=name=>'document.querySelector(\'[data-limit="'+name+'"]\')'
 const type=(name,value)=>run('(()=>{const el='+input(name)+';el.value='+JSON.stringify(value)+';el.dispatchEvent(new Event("input",{bubbles:true}))})()')
 const toggle=name=>click('.limitrow:has(input[data-limit="'+name+'"]) [data-do=unsetLimit]')
 const save=async(version,expectOver)=>{
  await click('main [data-do=saveLimits]')
  await wait('state.revision==='+version+'&&dlg.open==='+expectOver)
  if(expectOver)await click('dialog [data-do=dismiss].primary')
 }
 await type('餐饮','10');await type('正餐','0');await type('居住','9000')
 await save(2,true)
 a.ok(await run("$$('.limit-toggle').length===3&&$$('.limitrow.over').length===2&&$('.ping').innerText.includes('2')"))
 await toggle('餐饮')
 a.ok(await run("pendingEdits()&&$('.limit-main .limit-toggle').innerText==='恢复原值'&&$('.limit-main').innerText.includes('保存后不限')&&!$('.limit-main.over')"))
 await toggle('餐饮')
 a.ok(await run("!pendingEdits()&&!!$('.limit-main.over')"))
 await toggle('餐饮');await save(3,true)
 a.deepEqual(book.limits,{正餐:0,居住:900000})
 a.ok(await run("!$('.limit-main.over')&&$('.limit-main input').placeholder==='不限'&&$$('.limitrow.over').length===1&&$('.ping').innerText.includes('1')"))
 await toggle('正餐');await save(4,false)
 a.deepEqual(book.limits,{居住:900000})
 a.ok(await run("!$('.limitrow.over')&&!$('.ping')&&!pendingEdits()&&budgetAlert()===''"))
 await click('main [data-do=undo]');await wait('dlg.open');await click('[data-do=confirmUndo]');await wait('state.revision===5')
 a.deepEqual(book.limits,{正餐:0,居住:900000})
 await type('正餐','');await save(6,false)
 a.deepEqual(book.limits,{居住:900000})
 a.deepEqual(book.rows,sample.rows)
 a.ok(await run("!$('.limitrow.over')&&!$('.ping')&&!pendingEdits()"))
 console.log('PASS: explicit zero, set unlimited, undo, manual blank, pending restore and independent limits')
 const choose=unit=>click('button[data-do=budgetPeriod][data-id='+unit+']')
 const checkPeriod=async unit=>{
  const bounds=B.period(unit).map(x=>x.slice(0,10))
  const dates=await run("$('.budget-range').textContent")
  a.ok(bounds.every(d=>dates.includes(d))&&await run("$('.budget-periods .sel').dataset.id")===(unit))
  a.ok(await run("document.querySelector('.budget-toolbar').scrollWidth<=document.querySelector('.budget-toolbar').clientWidth+1"))
 }
 await checkPeriod('month')
 await choose('day');await checkPeriod('day');await type('餐饮','60');await type('正餐','0')
 await choose('week');await checkPeriod('week');await type('餐饮','1200');await type('正餐','1000')
 await choose('year');await checkPeriod('year');await type('餐饮','16000')
 await choose('day')
 a.ok(await run("pendingEdits()&&$$('.budget-periods .unsaved').length===3&&$('main [data-do=saveLimits]').innerText.includes('3 个周期')&&document.querySelector('[data-limit=正餐]').value==='0'"))
 await save(7,true)
 a.deepEqual(book.periodLimits,{day:{餐饮:6000,正餐:0},week:{餐饮:120000,正餐:100000},year:{餐饮:1600000}})
 a.deepEqual(book.limits,{居住:900000})
 a.equal(await run("$$('.limitrow.over').length"),2)
 a.ok(await run("!pendingEdits()&&!$('.budget-periods .unsaved')&&budgetAlert().includes('本周')&&budgetAlert().includes('今日')"))
 await choose('week')
 win.setSize(1536,824)
 await run("document.documentElement.style.setProperty('--side','218px')")
 await wait('Math.abs(innerWidth-1536)<=2')
 await shot('budget-week')
 await toggle('餐饮');await save(8,true)
 a.deepEqual(book.periodLimits.week,{正餐:100000})
 a.equal(book.periodLimits.day.餐饮,6000)
 await choose('day');await type('餐饮','-2');await choose('month');await type('正餐','25')
 await click('main [data-do=saveLimits]');await wait("$('#toast').textContent.includes('日预算')")
 a.ok(await run("budgetUnit==='day'&&document.querySelector('[data-limit=餐饮]').value==='-2'"))
 a.equal(book.revision,8)
 await type('餐饮','60.00');await choose('month');await type('正餐','')
 a.ok(await run('!pendingEdits()'))
 await click('main [data-do=undo]');await wait('dlg.open');await click('[data-do=confirmUndo]');await wait('state.revision===9')
 a.deepEqual(book.periodLimits.week,{餐饮:120000,正餐:100000})
 a.deepEqual(book.rows,sample.rows)
 await type('正餐','199.50')
 await run("document.activeElement?.blur();lastBudgetDay='2000-01-01';refreshBudgetDay()")
 a.ok(await run("lastBudgetDay===B.stamp().slice(0,10)&&pendingEdits()&&document.querySelector('[data-limit=正餐]').value==='199.50'"))
 console.log('PASS: four calendar periods, pending edits, multi-save, validation, ranges, independent removal and undo')
 a.equal(win.isVisible(),false)
 fs.writeFileSync(path.join(dir,'budget.json'),JSON.stringify({version,metrics},null,2))
 console.log('PASS: category and amount alignment, zero and empty limits, warnings and undo',version,metrics.length,metrics[0].dpr)
}
