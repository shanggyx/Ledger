'use strict'
const {test}=require('node:test'),a=require('node:assert/strict')
const B=require('../ui/core.js'),L=require('../lib/ledger.cjs')

test('预算卡片与预警共用月度已用金额，大类与子类分开统计，排除收入和跨月范围',()=>{
 const month='2026-02',row=(label,amount,extra={})=>({kind:'out',label,amount,at:'2026-02-05T12:00',...extra})
 const rows=[
  row('正餐',123456),row('正餐',111),row('外卖',1),row('房租',50000),
  row('正餐',4,B.Time.make('2026-02-11','2026-02-20')),
  row('正餐',998,B.Time.make('2026-02-23','2026-03-01')),
  row('正餐',500,{at:'2025-02-05T12:00'}),row('外卖',10,{at:'2026-03-01T00:00'}),
  row('工资薪酬',1250000,{kind:'in'}),row('算力与云服务',0)
 ]
 const usage=B.budgetUsage(rows,month)
 a.equal(usage.get('餐饮'),123572)
 a.equal(usage.get('正餐'),123571)
 a.equal(usage.get('外卖'),1)
 a.equal(usage.get('学习科研'),0)
 a.equal(usage.get('居住'),50000)
 a.ok(!usage.has('工资薪酬')&&!usage.has('收入'))
 const limits={餐饮:125000,正餐:123571,外卖:0,出行:0}
 a.deepEqual(B.budgets(rows,limits,month).map(r=>r.used),[123572,123571,1,0])
 a.deepEqual(B.warnings(rows,limits,[rows[2]]),['2026-02 · 外卖 超出 ¥0.01'])
 a.equal(B.budgetUsage(rows,'2026-03').get('餐饮'),10)
})

test('空白月上限与明确设置的零元上限分别保存，清除与撤回不会丢失设置',()=>{
 const configure=(book,limits)=>L.apply(book,'limits',{revision:book.revision,limits}).next
 const spend=book=>L.apply(book,'add',{revision:book.revision,items:[{kind:'out',at:'2026-02-05T17:43',note:'工作餐',amount:'1.20',label:'正餐'}]})
 const empty=configure(L.blank(),{餐饮:'',正餐:'',出行:''})
 a.deepEqual(empty.limits,{})
 a.deepEqual(spend(empty).alerts,[])
 const restricted=configure(empty,{餐饮:'0',正餐:'10.00',出行:''})
 a.deepEqual(restricted.limits,{餐饮:0,正餐:1000})
 const first=spend(restricted),second=spend(first.next)
 a.deepEqual(first.alerts,['2026-02 · 餐饮 超出 ¥1.20'])
 a.deepEqual(second.alerts,['2026-02 · 餐饮 超出 ¥2.40'])
 const clear=configure(second.next,{餐饮:'',正餐:'0'})
 a.deepEqual(clear.limits,{正餐:0})
 a.deepEqual(spend(clear).alerts,['2026-02 · 正餐 超出 ¥3.60'])
 const original=L.apply(clear,'undo',{revision:clear.revision}).next
 a.deepEqual(original.limits,restricted.limits)
 a.throws(()=>configure(original,{餐饮:'-1'}),/金额/)
 a.equal(B.budgetUsage(original.rows,'2026-02').get('餐饮'),240)
})

test('取消的预算在重新打开加密账本后仍为不限，保留流水、独立子类、零额度与撤回',async()=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
 const {Accounts}=require('../lib/accounts.cjs'),{Vault}=require('../lib/vault.cjs')
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'budget-vault-'))
 const identity={name:'本机预算验收',password:'Budget-Test-2026!',remember:false}
 async function withBook(op,fn){
  const accounts=new Accounts(root,{isEncryptionAvailable:()=>false})
  let vault
  try{
   await accounts.dispatch(op,identity,accounts.generation,null,async()=>{})
   vault=new Vault(accounts)
   return fn(vault)
  }finally{vault?.close();accounts.db.close()}
 }
 const item={kind:'out',label:'正餐',amount:'10.20',note:'午饭',at:B.stamp()}
 const save=(book,limits)=>L.apply(book,'limits',{revision:book.revision,limits})
 const add=book=>L.apply(book,'add',{revision:book.revision,items:[item]})
 const first=await withBook('register',vault=>{
  const start=add(L.blank()).next
  const limited=save(start,{餐饮:'2',正餐:'0',外卖:'99',房租:'1000'})
  a.equal(limited.alerts.length,2)
  const clear=save(limited.next,{餐饮:'',正餐:'0',外卖:'99',房租:'1000'})
  a.deepEqual(clear.alerts,['正餐 超出 ¥10.20'])
  vault.write('book',clear.next)
  return start.rows
 })
 await withBook('login',vault=>{
  let book=vault.read('book')
  a.deepEqual(book.limits,{正餐:0,外卖:9900,房租:100000})
  a.deepEqual(book.rows,first)
  const undo=L.apply(book,'undo',{revision:book.revision,confirmed:true}).next
  a.equal(undo.limits.餐饮,200)
  for(const text of ['20.40','30.60']){
   const changed=add(book)
   a.deepEqual(changed.alerts,[item.at.slice(0,7)+' · 正餐 超出 ¥'+text])
   book=changed.next
  }
  const cleared=save(book,{餐饮:'',正餐:'',外卖:'99',房租:'1000'})
  a.deepEqual(cleared.alerts,[])
  vault.write('book',cleared.next)
 })
 await withBook('login',vault=>{
  const book=vault.read('book')
  a.deepEqual(book.limits,{外卖:9900,房租:100000})
  a.deepEqual(add(book).alerts,[])
  a.equal(book.rows.length,3)
 })
})
