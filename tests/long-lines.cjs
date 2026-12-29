'use strict'
// Run with LEDGER_SCENARIO=tests/long-lines.cjs and tests/typing.cjs.
// The renderer and its clipboard events are isolated from the system clipboard.
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {setTimeout:pause}=require('node:timers/promises')
module.exports=async({win,wc,run,dir,state,version})=>{
 a.equal(win.isVisible(),false)
 const js=JSON.stringify
 const move=async(at,to=at)=>{await run('draftEditor.place('+at+','+to+')');await pause(50)}
 const load=async(text,at=0)=>{await run('draftEditor.set('+js(text)+')');await move(at);await pause(80)}
 const exact=async(text,msg)=>{
  await pause(35)
  await run('flush()')
  a.ok(state.draft===text,msg+' (saved '+state.draft.length+', expected '+text.length+')')
  a.equal(await run('draftEditor.stats().chars'),Array.from(text).length,msg+' characters')
 }
 const copy=async(start,end)=>{
  await move(start,end)
  return run('('+function(){
   const data=new DataTransfer()
   const event=new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:data})
   document.getElementById('input').dispatchEvent(event)
   return data.getData('text/plain')
  }.toString()+')()')
 }
 const key=async(keyCode,modifiers=[])=>{
  for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode,modifiers})
  await pause(65)
 }
 const send=(cmd,p)=>wc.debugger.sendCommand(cmd,p)
 const insert=text=>send('Input.insertText',{text})
 const line='甲'.repeat(959)+'🙂'+'乙'.repeat(957)+'👩‍🔬'+'丙'.repeat(25800)
 const bill='8.5 晚餐 0.9×2+3.6+3.6+0.9×2+138'
 const base='甲乙丙丁戊己庚辛壬癸'.repeat(9980)
 wc.debugger.attach('1.3')
 try{
  await send('Emulation.setFocusEmulationEnabled',{enabled:true})
  await load(line)
  await exact(line,'emoji')
  a.ok(await run("document.querySelectorAll('#input .cm-visual-split').length>0"),'no visual split')
  a.ok(await run("[...document.querySelectorAll('#input .cm-line')].every(el=>el.textContent.isWellFormed()&&!el.textContent.startsWith('\\u200d')&&!el.textContent.endsWith('\\u200d'))"),'split inside emoji')
  a.ok(await copy(946,2033)===line.slice(946,2033),'copy across emoji')
  const source=base+'\n'+bill+'\n'+line
  await load(source)
  a.ok(await copy(0,source.length)===source,'copy whole bill')
  await exact(source,'copy unchanged')
  await move(1000,98500)
  await insert('午餐 20')
  await exact(source.slice(0,1000)+'午餐 20'+source.slice(98500),'replace across visual lines')
  await key('Z',['control'])
  await exact(source,'undo replacement')
  console.log('PASS long draft, emoji, select, copy and undo')
  await load(base,958)
  for(const pos of [959,960,961,962]){
   await key('Right')
   a.equal(await run('draftEditor.selection.head'),pos,'ArrowRight '+pos)
  }
  for(const pos of [961,960,959,958]){
   await key('Left')
   a.equal(await run('draftEditor.selection.head'),pos,'ArrowLeft '+pos)
  }
  console.log('PASS arrows')
  for(const pos of [959,960,961,1920,49920]){
   await load(base,pos)
   await key('Backspace')
   await exact(base.slice(0,pos-1)+base.slice(pos),'Backspace at '+pos)
   a.equal(await run('draftEditor.selection.head'),pos-1,'caret after Backspace')
   await load(base,pos)
   await key('Delete')
   await exact(base.slice(0,pos)+base.slice(pos+1),'Delete at '+pos)
   a.equal(await run('draftEditor.selection.head'),pos,'caret after Delete')
   await load(base,pos)
   await key('Enter',['shift'])
   await exact(base.slice(0,pos)+'\n'+base.slice(pos),'split logical line')
   await key('Backspace')
   await exact(base,'join logical line')
   await move(pos)
   for(const text of ['j','ji','jizhang']){
    await send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length})
    await pause(25)
   }
   await insert('记账')
   await exact(base.slice(0,pos)+'记账'+base.slice(pos),'composition at '+pos)
   console.log('PASS delete, join, composition',pos)
  }
  await load('午餐 28.50')
  await move(8)
  const paste='\n'+base+'\n'+bill
  await run("(()=>{const data=new DataTransfer();data.setData('text/plain',"+js(paste)+");document.getElementById('input').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}))})()")
  await exact('午餐 28.50'+paste,'paste with logical newlines')
  await key('Z',['control'])
  await exact('午餐 28.50','undo paste')
  await load('https://example.org/'+base)
  a.equal(await run('draftEditor.stats().links'),1)
  await load(bill)
  a.equal(await run("document.querySelectorAll('#input .cm-visual-split').length"),0)
  await exact(bill,'short bill')
  await load('文'.repeat(499999),499999)
  await insert('测试')
  await exact('文'.repeat(499999),'limit rejection')
  await load(('今天 22\n').repeat(10000))
  a.equal(await run("document.querySelectorAll('#input .cm-visual-split').length"),0)
  await exact(('今天 22\n').repeat(10000),'short lines')
  const preview=('中文输入 0123456789，测试日期和总价格。').repeat(4400)
  await load(preview,99800)
  await exact(preview,'visible text')
  await run("document.querySelector('#toast').replaceChildren()")
  await pause(450)
  await wc.capturePage(undefined,{stayHidden:true,stayAwake:true})
  wc.invalidate();await pause(600)
  a.equal(win.isVisible(),false)
  const img=await wc.capturePage(undefined,{stayHidden:true,stayAwake:true})
  if(img&&!img.isEmpty())fs.writeFileSync(path.join(dir,'long-lines.png'),img.resize({width:1150}).toPNG())
  console.log('PASS limits, links and unchanged logical lines',version)
 }finally{wc.debugger.detach()}
}
