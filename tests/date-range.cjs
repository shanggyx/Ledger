'use strict'
// Run inside the hidden typing harness. Measure Chromium's actual native date fields.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {setTimeout:pause}=require('node:timers/promises')
module.exports=async({run,dir,wc,win})=>{
 const scale=await run('window.devicePixelRatio')
 if(process.env.LEDGER_SCALE)assert.ok(Math.abs(scale-Number(process.env.LEDGER_SCALE))<.01)
 const click=selector=>run('document.querySelector('+JSON.stringify(selector)+').click()')
 const setDate=(id,value)=>run(`(()=>{const el=$('#${id}');el.value='${value}';el.dispatchEvent(new Event('change',{bubbles:true}))})()`)
 const cdp=(command,parameters)=>wc.debugger.sendCommand(command,parameters)
 const parts=node=>[...(node.children||[]),...(node.shadowRoots||[])]
 const find=(node,matches)=>matches(node)?node:parts(node).map(child=>find(child,matches)).find(Boolean)
 const measure=async(id,tree)=>{
  const input=find(tree,node=>node.localName==='input'&&node.attributes.includes(id))
  assert.ok(input,'missing native input '+id)
  const rect=async pseudo=>{
   const field=find(input,n=>n.attributes?.includes('-webkit-'+pseudo))
   assert.ok(field,pseudo)
   return (await cdp('DOM.getBoxModel',{backendNodeId:field.backendNodeId})).model
  }
  const date=await rect('datetime-edit-fields-wrapper'),edit=await rect('datetime-edit')
  const icon=await rect('calendar-picker-indicator')
  const gap=icon.border[0]-date.border[2],day=await rect('datetime-edit-day-field')
  assert.ok(day.border[2]<=edit.border[2]+.05&&gap>=-.05&&gap<=8,'date width or overlap '+JSON.stringify({id,gap,date,edit}))
  assert.ok(icon.width>=21&&icon.height>=21)
  assert.ok(await run('document.elementFromPoint('+(icon.border[0]+icon.width/2)+','+(icon.border[1]+icon.height/2)+')?.id==="'+id+'"'))
  return {gap:+gap.toFixed(2),icon:icon.width,field:date.width}
 }
 await run("state.providers=[];state.prefs.provider='local';at='2026-12-29T12:00';unit='month';render()")
 wc.debugger.attach('1.3')
 try{
  await click('[data-do=unit][data-id=custom]')
  await setDate('from','2026-12-28');await setDate('to','2026-12-31')
  const results=[]
  for(const view of ['overview','list','reports']){
   if(view==='list')await click('[data-do=tab][data-id=list]')
   if(view==='reports')await click('[data-do=nav][data-id=reports]')
   assert.ok(await run("val('from')==='2026-12-28'&&val('to')==='2026-12-31'&&span()[0].startsWith('2026-12-28')&&span()[1].startsWith('2026-12-31')"))
   const {root}=await cdp('DOM.getDocument',{depth:-1,pierce:true})
   const a=await measure('from',root),b=await measure('to',root)
   const box=await run("$('.date-range').getBoundingClientRect().toJSON()")
   assert.ok(box.width<230&&box.height>=32)
   results.push({view,width:+box.width.toFixed(2),a,b})
   if(view==='overview'){
    const area={x:Math.floor(box.x)-12,y:Math.floor(box.y)-9,width:Math.ceil(box.width)+24,height:Math.ceil(box.height)+18}
    await pause(190);await wc.capturePage(area,{stayHidden:true,stayAwake:true})
    wc.invalidate();await pause(320)
    const picture=await wc.capturePage(area,{stayHidden:true,stayAwake:true})
    assert.ok(!picture.isEmpty())
    fs.writeFileSync(path.join(dir,'range.png'),picture.toPNG())
   }
  }
  await setDate('to','2026-12-24')
  assert.ok(await run("!validPeriod()&&main.textContent.includes('结束不能早于开始')"))
  await setDate('to','2026-12-31')
  await click('[data-do=unit][data-id=day]')
  const current=await cdp('DOM.getDocument',{depth:-1,pierce:true})
  await measure('at',current.root)
  assert.equal(win.isVisible(),false)
  console.log('PASS: date controls '+scale+'x '+JSON.stringify(results))
 }finally{wc.debugger.detach()}
}
