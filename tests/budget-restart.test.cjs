'use strict'
// Reopen one isolated, encrypted book in fresh processes. No installed
// account, clipboard, desktop or shared renderer state is used.
const {test}=require('node:test'),a=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
async function exercise(){
 const [root,phase]=process.argv.slice(1)
 const a=require('node:assert/strict'),B=require('./ui/core.js'),L=require('./lib/ledger.cjs')
 const {Accounts}=require('./lib/accounts.cjs'),{Vault}=require('./lib/vault.cjs')
 const users=new Accounts(root,{isEncryptionAvailable:()=>false})
 const auth={name:'演示预算账户',password:'Sample-Period-42!',remember:false}
 let vault
 try{
  await users.dispatch(phase==='set'?'register':'login',auth,users.generation,null,async()=>{})
  vault=new Vault(users)
  const units=Object.keys(B.budgetUnits)
  const plan=fn=>Object.fromEntries(units.map((u,n)=>[u,fn(n)]))
  const post=(b,op,data)=>L.apply(b,op,{revision:b.revision,...data})
  const purchase={kind:'out',note:'午餐',amount:'15',label:'正餐',at:'2026-12-16T12:12'}
  let book
  if(phase==='set'){
   book=L.blank()
   for(const unit of units)a.deepEqual(B.budgetLimits(book,unit),{})
   book=post(book,'add',{items:[purchase]}).next
   book=post(book,'limits',{periods:plan(i=>({餐饮:String(i+1),正餐:'0',房租:'800'}))}).next
  }else{
   book=vault.read('book')
   a.equal(book.rows.length,1);a.equal(book.rows[0].amount,1500)
   const warn=post(book,'add',{items:[purchase]}).alerts
   if(phase==='clear'||phase==='restored'){
    for(const [i,u] of units.entries())a.deepEqual(B.budgetLimits(book,u),{餐饮:(i+1)*100,正餐:0,房租:80000})
    a.equal(warn.length,8)
    if(phase==='clear')book=post(book,'limits',{periods:plan(i=>({餐饮:'',正餐:i===1?'0':'',房租:'800'}))}).next
   }else{
    for(const u of units)a.deepEqual(B.budgetLimits(book,u),u==='week'?{正餐:0,房租:80000}:{房租:80000})
    a.equal(warn.length,1);a.match(warn[0],/周预算.*正餐/)
    book=post(book,'undo',{confirmed:true}).next
   }
  }
  vault.write('book',book)
 }finally{vault?.close();users.db.close()}
}
test('四档预算在不同进程中依次设置、取消、重启、撤回，0 元子类单独保留且原有流水不变',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'period-reopen-'))
 for(const phase of ['set','clear','reopen','restored']){
  const rc=spawnSync(process.execPath,['--no-warnings','-e','('+exercise.toString()+')().catch(e=>{console.error(e);process.exitCode=1})',root,phase],
   {cwd:path.resolve(__dirname,'..'),timeout:25000,windowsHide:true,encoding:'utf8'})
  a.equal(rc.status,0,phase+' '+(rc.error||rc.stderr))
 }
})
