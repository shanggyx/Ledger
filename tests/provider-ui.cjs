'use strict'
// Run through tests/typing.cjs. The native file dialog is replaced before the
// first click. No API requests, system input, real secrets or visible windows.
const a=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs')
const {setTimeout:pause}=require('node:timers/promises')
module.exports=async({win,wc,dir,run,state})=>{
 const root=path.resolve(process.env.LEDGER_UI_PATH||process.cwd())
 const {ipcMain}=require('electron')
 const api=require(path.join(root,'lib/assist-api-providers.cjs'))
 const clients=require(path.join(root,'lib/assist-clients.cjs'))
 const L=require(path.join(root,'lib/ledger.cjs'))
 for(const k of ['OPENAI_API_KEY','GEMINI_API_KEY','DEEPSEEK_API_KEY','LEDGER_GPT_MODEL','LEDGER_GEMINI_MODEL','LEDGER_DEEPSEEK_MODEL'])delete process.env[k]
 const shot=async name=>{
  if(process.env.LEDGER_SCALE!=='1.25')return
  a.equal(win.isVisible(),false)
  await run("$('#toast').replaceChildren()")
  let img
  for(let i=0;i<7;i++){
   wc.invalidate();await pause(180)
   try{img=await wc.capturePage(undefined,{stayHidden:true,stayAwake:true});if(i>=2&&!img.isEmpty())break}catch{}
  }
  a.ok(img&&!img.isEmpty())
  fs.writeFileSync(path.join(dir,name+'.png'),img.resize({width:win.getSize()[0],quality:'best'}).toPNG())
 }
 const click=async sel=>{await run(`$(${JSON.stringify(sel)}).click()`);await pause(30)}
 const press=(action,id)=>click('[data-do="'+action+'"]'+(id?'[data-id="'+id+'"]':''))
 const fill=async(id,value)=>run(`(()=>{const el=$('#${id}');el.value=${JSON.stringify(value)};el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))})()`)
 const wait=async expr=>{
  for(let i=0;i<95;i++){if(await run(expr))return;await pause(30)}
  throw Error(expr+' '+await run("$('#dialogError')?.textContent||$('#toast').textContent"))
 }
 const fit=async()=>{
  a.equal(win.isVisible(),false)
  a.equal(win.isFocused(),false)
  const failures=await run(`$$('#panel,.provider-input,.provider-heading,.provider-mode,#panel .inside,#panel .actions,#sensitive[open],#sensitive[open] .confirm-content,#endpoint,.settings,.api-target').filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>[el.className,el.id,el.scrollWidth,el.clientWidth])`)
  a.deepEqual(failures,[])
 }
 const vault={store:{},read(k,f){return this.store[k]||f},write(k,v){this.store[k]=v}}
 const cmd={codex:'Codex CLI',cursor:'Cursor CLI',gemini:'Gemini CLI',agy:'Antigravity CLI'}
 const fixture=path.join(dir,'演示 程序.exe')
 fs.writeFileSync(fixture,'inert fixture')
 const profiles=()=>[...Object.entries(cmd).map(([id,label])=>({id,label,location:'G:\\工具\\'+id+'\\'+id+'.exe',custom:'',ready:true,model:'客户端设置',env:'LEDGER_'+id.toUpperCase()+'_BIN'})),...api.ids.map(id=>api.describe(id))]
 const draft='测试草稿，浏览和取消后保留 15'
 Object.assign(state,{providers:profiles(),draft,revision:0})
 state.session.name='演示账户'
 state.prefs=L.selectModel(state.prefs,'gpt-api')
 let browseCount=0,accept=false
 ipcMain.removeHandler('ledger')
 ipcMain.handle('ledger',async(e,action,p)=>{
  try{
   a.equal(e.sender,wc)
   if(action==='state')return {value:state}
   if(action==='session')return {value:state.session}
   if(action==='draft'){state.draft=p.text;return {value:true}}
   if(action==='clientChoose'){
    const value=await clients.choose(p.id,p.location,()=>process.execPath,async options=>{
     a.equal(options.properties.includes('openDirectory'),false)
     a.equal(options.filters[0].extensions.length,p.id==='codex'?1:4)
     browseCount++
     return {canceled:!accept,filePaths:accept?[fixture]:[]}
    })
    return {value}
   }
   if(action==='key'){
    api.save(vault,p)
    state.providers=profiles()
    return {value:{state,alerts:[]}}
   }
   throw Error('unexpected '+action)
  }catch(e){return {error:e.message}}
 })
 await run(`Object.assign(state,${JSON.stringify(state)});draftEditor.set(state.draft);go('settings','ai');icons()`)
 for(const id of Object.keys(cmd)){
  await press('client',id)
  if(id==='agy')await shot('cli-picker')
  await fill('clientPath','未保存的路径')
  accept=false;await press('clientChoose')
  a.equal(await run("val('clientPath')"),'未保存的路径')
  accept=true;await press('clientChoose')
  await wait("val('clientPath').endsWith('演示 程序.exe')")
  a.equal(await run("$('#clientEditor .provider-preview div').textContent"),fixture)
  await fit()
  await click('#panel .actions [data-do=dismiss]')
 }
 a.equal(browseCount,8)
 const id='gpt-api',url='https://relay.example/v1'
 await press('apiKey',id);await fit()
 a.ok(await run("$('#endpoint').textContent==='https://api.openai.com/v1/chat/completions'"))
 await fill('apiUrl',url)
 await fill('model','gpt-4.1-mini')
 await shot('api-route')
 await press('toggleUrl')
 a.ok(await run("$('#apiUrl').readOnly&&$('#urlMode').disabled&&$('#resetUrl').disabled"))
 await press('toggleUrl')
 a.ok(await run("!$('#apiUrl').readOnly"))
 await press('resetUrl')
 a.equal(await run("val('apiUrl')"),'https://api.openai.com/v1')
 await fill('apiUrl',url);await press('toggleUrl');await fill('secret','demo-only-not-a-key')
 await press('saveKey');await wait('confirmation.open')
 await fit()
 await click('#keep')
 a.equal(await run("val('secret')"),'demo-only-not-a-key')
 await press('saveKey');await click('#proceed');await wait('!dlg.open')
 await press('apiKey',id)
 a.equal(await run("val('secret')"),'')
 a.ok(await run("$('#apiUrl').readOnly&&$('#toggleUrl').textContent.includes('解锁')"))
 await shot('api-lock')
 await fit()
 await press('toggleUrl')
 await fill('apiUrl','https://relay.example/team/gateway')
 await fill('urlMode','exact')
 a.equal(await run("$('#endpoint').textContent"),'https://relay.example/team/gateway')
 await press('saveKey')
 a.ok(await run("$('#dialogError').textContent.includes('重新输入')"))
 await fill('secret','demo-replacement')
 await press('saveKey');await click('#keep')
 await click('#panel .actions [data-do=dismiss]')
 a.equal(api.describe(id).locked,true)
 await run("go('home')")
 a.ok(await run("$('#aiHint').textContent.includes('relay.example')"))
 a.equal(await run('currentDraft()'),draft)
 await run("go('reports')")
 a.ok(await run("$('.engine').textContent.includes('relay.example')"))
 await run("go('settings','ai')")
 win.setSize(920,660)
 for(const service of api.ids){
  await press('apiKey',service)
  if(service===id)await press('toggleUrl')
  await fill('apiUrl','http://relay.example');await press('toggleUrl')
  a.ok(await run("!$('#apiUrl').readOnly&&$('#endpoint').textContent.includes('HTTPS')"))
  await fill('apiUrl',url+'/'+'long'.repeat(315))
  await press('toggleUrl');await fit()
  await fill('secret','demo-replacement')
  await press('saveKey');await wait('confirmation.open')
  await fit()
  a.ok(await run("$('#sensitive .actions').getBoundingClientRect().bottom<=innerHeight"))
  await click('#keep');await click('#panel .actions [data-do=dismiss]')
 }
 console.log('PASS: file dialog accept/cancel × 4, config, reset, lock/unlock, custom address, confirmations, retained draft, size and overflow',await run('devicePixelRatio'))
}
