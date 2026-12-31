'use strict'
const {test}=require('node:test'),a=require('node:assert/strict')
const L=require('../lib/ledger.cjs'),B=require('../ui/core.js'),H=L.Operations
const row={note:'旧午餐',amount:'13.52',kind:'out',at:'2024-02-29T12:22',label:'正餐'}
const other={...row,note:'普通流水',amount:'3',label:'房租'}
const apply=(b,op,p={})=>L.apply(b,op,{revision:b.revision,...p})
const post=(...args)=>apply(...args).next
const start=()=>post(L.blank(),'add',{items:[row,other]})
const list=(b,p={})=>H.list(b,{revision:b.revision,...p})
const move=(b,eventId)=>post(b,'historyApply',{eventId,confirmed:true})
const last=b=>b.operations.at(-1).id
const edit=(b,id,data)=>{
 const r=b.rows.find(x=>x.id===id)
 return post(b,'edit',{...r,amount:B.decimal(r.amount),...data})
}
test('跨年修改撤回，保留后来说明、其他流水、无关报告，修正所有预算',()=>{
 let b=start()
 const [first,normal]=b.rows
 b=post(b,'limits',{periods:Object.fromEntries(Object.keys(B.budgetUnits).map(k=>[k,{餐饮:'10',正餐:'0'}]))})
 const income={at:'2026-04-03T18:06',amount:'1200',kind:'in',label:'工资薪酬'}
 b=edit(b,first.id,income)
 const target=last(b)
 b=edit(b,first.id,{note:'后续说明'})
 b=edit(b,normal.id,{amount:'15'})
 const before=b.rows.slice()
 const report=(at,mode)=>L.prepareReport(b,B.period('month',at),mode)
 const keep=report(income.at,'out')
 b.reports=[report(row.at,'out'),report(income.at,'in'),report(income.at,'both'),keep]
 const {next,alerts}=apply(b,'historyApply',{eventId:target,confirmed:true})
 a.deepEqual(next.rows,[before[0],{...first,note:'后续说明'}])
 a.deepEqual(B.stats(next.rows),{expense:2852,income:0,net:-2852})
 a.equal(alerts.length,8)
 a.equal(B.currentOver(next,row.at).length,8)
 a.equal(B.currentOver(next,income.at).length,0)
 a.deepEqual(next.reports,[keep])
 a.throws(()=>move(next,target))
 const undo=post(next,'undo')
 a.deepEqual(undo.rows,b.rows)
 a.deepEqual(undo.reports,b.reports)
 a.deepEqual(move(undo,target).rows,next.rows)
 a.deepEqual(b.rows,before)
})
test('覆盖同一字段时保留最新值，逐步撤回不复活已经撤回的值',()=>{
 let b=start(),id=b.rows[0].id
 b=edit(b,id,{note:'说明修改',amount:'90'})
 const old=last(b)
 b=edit(b,id,{amount:'12'})
 const second=last(b)
 b=edit(b,id,{amount:'90'})
 const third=last(b)
 const plan=H.preview(b,{revision:b.revision,eventId:old})
 a.deepEqual(plan.skipped,['amount'])
 a.equal(plan.protected,false)
 a.throws(()=>move(b,second))
 b=move(b,old)
 a.equal(b.rows[0].note,row.note)
 a.equal(b.rows[0].amount,9000)
 b=move(b,third)
 a.equal(b.rows[0].amount,1200)
 b=move(JSON.parse(JSON.stringify(b)),second)
 a.equal(b.rows[0].amount,1352)
 a.equal(list(b,{id}).items.filter(x=>x.status==='undone').length,3)
})
test('按原 ID 恢复，校验口令、过期版本、二次确认和撤回恢复',async()=>{
 let b=start()
 b.prefs.verify='repeat'
 const [first]=b.rows
 b=post(b,'remove',{id:first.id})
 const eventId=last(b),p={eventId,revision:b.revision,amount:'0'}
 a.ok(L.guardRequired(b,'historyApply',p))
 await a.rejects(L.verify({},b,{...p,proof:'0'},'historyApply'))
 await L.verify({},b,{...p,proof:row.amount},'historyApply')
 a.throws(()=>post(b,'historyApply',p),/确认/)
 b=post(b,'add',{items:[row]})
 a.throws(()=>post(b,'historyApply',{...p,confirmed:true}),/更新/)
 a.equal(list(b,{deleted:true,query:'13.52'}).count,1)
 const restored=move(b,eventId)
 a.equal(restored.rows.length,3)
 a.deepEqual(restored.rows.find(r=>r.id===first.id),first)
 a.deepEqual(restored.rows.filter(r=>r.id!==first.id),b.rows)
 a.throws(()=>move(restored,eventId))
 a.equal(L.expose(restored).undo.amount,1352)
 await L.verify({},restored,{proof:row.amount},'undo')
 const undone=post(restored,'undo')
 a.deepEqual(undone.rows,b.rows)
 const only=list(undone,{deleted:true})
 a.equal(only.count,1)
 a.deepEqual(move(undone,only.items[0].id).rows,restored.rows)
 a.equal(list(post(undone,'undo'),{deleted:true}).count,1)
})
test('旧版仅还原尚存历史，跨越 100 次操作和加密重开后仍可检索、撤回和恢复',()=>{
 let b=start()
 const [first,second]=b.rows
 b=edit(b,first.id,{note:'后来修改'})
 b=post(b,'remove',{id:first.id})
 delete b.operations
 for(const change of b.history)delete change.eventId
 const [deleted,modified]=list(b).items
 a.equal(modified.at,null)
 a.equal(deleted.status,'restore')
 a.equal(modified.after.note,'后来修改')
 a.equal(list(post(b,'undo'),{deleted:true}).count,0)
 for(let n=0;n<110;n++)b=edit(b,second.id,{note:'保留'+n})
 a.equal(list(b).count,112)
 a.equal(list(b,{page:5}).items.length,12)
 a.equal(b.history.length,100)
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
 const {Vault,migrate,vaultPath}=require('../lib/vault.cjs')
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'operations-')),master=require('node:crypto').randomBytes(32)
 const file=vaultPath(root,migrate(root,'demo',master))
 const open=()=>new Vault({file:()=>file,master})
 let vault=open()
 vault.write('book',b);vault.close()
 a.ok(!fs.readFileSync(file).includes(Buffer.from('后来修改')))
 vault=open();b=vault.read('book');vault.close()
 a.equal(L.expose(b).operations,undefined)
 b=move(b,deleted.id)
 b=move(b,modified.id)
 a.equal(b.rows.find(r=>r.id===second.id).note,'保留109')
 a.deepEqual(b.rows.find(r=>r.id===first.id),first)
})
test('相同说明的误删恢复不覆盖后来记录的分类记忆，大致时间和零金额可恢复',async()=>{
 const rough={...row,...B.Time.make('2024-02-29','2024-03-01'),learn:true,amount:'0'}
 let b=post(L.blank(),'add',{items:[rough,other]})
 const old=b.rows[0]
 b=edit(b,old.id,{at:'2024-03-01T11:30',timing:null,second:18,label:'外卖'})
 const event=last(b)
 b=post(b,'remove',{id:old.id})
 const deletion=last(b)
 b=post(b,'add',{items:[{...row,label:'房租',learn:true}]})
 b.prefs.verify='repeat'
 await L.verify({},b,{revision:b.revision,eventId:deletion,proof:'0'},'historyApply')
 b=move(b,deletion)
 a.equal(B.classify(row.note,'out',b.rows).label,'房租')
 b=move(b,event)
 a.deepEqual(b.rows[1],old)
 a.equal(B.classify(row.note,'out',b.rows).label,'房租')
 a.equal(B.Time.crossMonth(b.rows[1]),true)
})
test('撤回单笔修改的撤回、撤回删除都会重算超额提醒，仅提示受影响支出',()=>{
 let b=start(),id=b.rows[0].id
 b=post(b,'limits',{periods:Object.fromEntries(Object.keys(B.budgetUnits).map(k=>[k,{正餐:'15',房租:'0'}]))})
 b=edit(b,id,{amount:'20'})
 const reverted=move(b,last(b))
 a.equal(reverted.rows[0].amount,1352)
 const again=apply(reverted,'undo')
 a.equal(again.next.rows[0].amount,2000)
 a.equal(again.alerts.length,4)
 a.ok(again.alerts.every(msg=>msg.includes('正餐')&&msg.includes('¥5.00')))
 const removed=post(again.next,'remove',{id})
 a.deepEqual(apply(removed,'undo').alerts,again.alerts)
 a.deepEqual(apply(again.next,'undo').alerts,[])
})
test('恢复旧版删除或相邻流水已改名的账目时保留当前分类记忆',()=>{
 for(const legacy of [true,false]){
  let b=post(L.blank(),'add',{items:[{...row,learn:true},other]})
  const [first,second]=b.rows
  b=post(b,'remove',{id:first.id})
  if(legacy){
   delete b.operations
   for(const c of b.history)delete c.eventId
   b=post(b,'add',{items:[{...row,label:'外卖',learn:true}]})
  }else b=edit(b,second.id,{note:row.note,label:'外卖',learn:true})
  const saved=b.rows
  const deletion=list(b,{deleted:true}).items[0]
  b=move(b,deletion.id)
  a.equal(B.classify(row.note,'out',b.rows).label,'外卖')
  a.equal(B.classify(row.note,'out',B.learned(b.rows)).label,'外卖')
  a.deepEqual(b.rows.find(r=>r.id===first.id),first)
  a.deepEqual(post(b,'undo').rows,saved)
 }
})
