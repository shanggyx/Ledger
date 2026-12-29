'use strict'
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
module.exports=async ({dir,wc,win,run,state,version})=>{
 const pause=n=>new Promise(r=>setTimeout(r,n))
 const stamp=()=>performance.now()
 const sizes=[10000,35389,100000,450000],all=[]
 // Chromium's virtual input domain targets only this newly created hidden renderer.
 wc.debugger.attach('1.3')
 const cdp=(method,params)=>wc.debugger.sendCommand(method,params)
 const composition=text=>cdp('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length})
 const type=text=>cdp('Input.insertText',{text})
 try{
  await cdp('Emulation.setFocusEmulationEnabled',{enabled:true})
  for(const n of sizes){
   const base='2.17\n午餐 16.75\n公交 2\n购物 66\n文具 12.10\n'
   const seed=base.repeat(Math.ceil(n/base.length)).slice(0,n)
   await run("if(typeof draftEditor==='undefined'){$('#input').value='';$('#input').dispatchEvent(new Event('input'));$('#input').focus()}else{draftEditor.set('');draftEditor.place(0)}")
   const load=stamp()
   await type(seed)
   await run("document.querySelector('.compose').offsetHeight")
   const insertMs=stamp()-load
   await pause(140)
   let expected=seed
   const elapsed=[]
   for(const pos of [n,Math.floor(n/2)]){
    await run("if(typeof draftEditor==='undefined'){$('#input').setSelectionRange("+pos+","+pos+")}else draftEditor.place("+pos+")")
    await pause(50)
    for(let i=0;i<(n>200000?2:5);i++){
     for(const t of ['j','ji','jiz','jizha','jizhang','记账']){
      const begin=stamp()
      if(t==='记账')await type(t)
      else await composition(t)
      await run("document.querySelector('.compose').offsetHeight")
      elapsed.push(stamp()-begin)
      await pause(7)
     }
    }
    expected=expected.slice(0,pos)+'记账'.repeat(n>200000?2:5)+expected.slice(pos)
   }
   await pause(100)
   await run('flush()')
   assert.equal(win.isVisible(),false)
   const s=elapsed.slice().sort((a,b)=>a-b),pct=p=>+s[Math.ceil(s.length*p)-1].toFixed(1)
   const result={version,n,insertMs:+insertMs.toFixed(1),p50:pct(.5),p95:pct(.95),max:pct(1),saved:state.draft.length,exact:expected===state.draft}
   console.log(result)
   all.push(result)
   fs.writeFileSync(path.join(dir,'composition.json'),JSON.stringify(all,null,2))
   assert.ok(result.exact,'Composition differs from expected text')
  }
 }finally{wc.debugger.detach()}
}
