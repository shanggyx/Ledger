'use strict'
const {app,safeStorage}=require('electron')
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict')
const root='F:\\UserData\\Ledger\\QA\\Check',workspace=path.join(root,'Workspace')
const source=path.join(process.env.LOCALAPPDATA,'Programs','Ledger','resources','app')
const {Accounts}=require(path.join(source,'lib/accounts.cjs')),{Vault}=require(path.join(source,'lib/vault.cjs'))
const L=require(path.join(source,'lib/ledger.cjs')),B=require(path.join(source,'ui/core.js'))
const info=require(path.join(source,'package.json'))
app.setPath('userData',path.join(root,'Profile'))
app.setPath('sessionData',path.join(root,'Profile'))
app.setPath('temp',path.join(root,'Temp'))
app.disableHardwareAcceleration()
app.whenReady().then(async()=>{
 const a=new Accounts(workspace,safeStorage)
 const arg={name:'升级验收',password:'Test-Only-QA_42-Stay',remember:true,days:30}
 const seed=!a.configured
 if(seed&&info.version!=='0.1.0')throw Error('missing old vault')
 await a.dispatch(seed?'register':'login',arg,a.generation,null,async()=>{})
 const v=new Vault(a)
 if(seed){
  const b=L.apply(L.blank(),'add',{revision:0,items:[{note:'隔离验收午饭',label:'正餐',kind:'out',amount:'18.98',at:B.stamp(),learn:true}]}).next
  b.limits.餐饮=12345;b.prefs.time='20:13'
  v.write('book',b);v.write('draft','升级测试草稿')
 }
 const book=v.read('book')
 assert.equal(book.rows[0].amount,1898);assert.equal(book.limits.餐饮,12345)
 assert.equal(book.prefs.time,'20:13');assert.equal(v.read('draft'),'升级测试草稿')
 const result={seed,app:info.version,rows:book.rows.length,cents:book.rows[0].amount,budget:book.limits.餐饮,reminder:book.prefs.time,draftPreserved:true}
 a.saveForReopen();v.close();a.db.close()
 fs.writeFileSync(path.join(root,'preserve-'+info.version+'.json'),JSON.stringify(result))
 console.log(result)
 app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
