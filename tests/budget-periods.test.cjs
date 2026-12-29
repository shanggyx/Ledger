'use strict'
const {test}=require('node:test'),a=require('node:assert/strict')
const B=require('../ui/core.js'),L=require('../lib/ledger.cjs'),Batch=require('../ui/batch.js')
const units=['day','week','month','year']
const apply=(b,op,data)=>L.apply(b,op,{...data,revision:b.revision})
const save=(b,periods)=>apply(b,'limits',{periods}).next
const zero=Object.fromEntries(units.map(k=>[k,{餐饮:'0',正餐:'0'}]))
const item=(day,amount='5',end)=>({kind:'out',label:'正餐',note:'午餐',amount,...B.Time.make(day,end||day)})
const called=(b,items)=>apply(b,'add',{items})
const alertUnits=alerts=>[...new Set(alerts.map(s=>s.slice(0,3)))]
test('旧版月预算、原有撤回及新周期相互独立，多周期保存整体生效或拒绝',()=>{
 let b=L.blank()
 b.limits={餐饮:20000}
 b.history=[{title:'调整月预算',limits:{正餐:10}}]
 a.deepEqual(B.budgetLimits(b,'week'),{})
 a.deepEqual(B.budgetLimits(b,'month'),{餐饮:20000})
 const changed=save(b,{day:{餐饮:'10.50',正餐:'0'},week:{餐饮:'90'},year:{正餐:'1500'}})
 a.deepEqual(changed.limits,b.limits)
 a.deepEqual(L.expose(changed).periodLimits,{day:{餐饮:1050,正餐:0},week:{餐饮:9000},year:{正餐:150000}})
 a.throws(()=>save(changed,{month:{正餐:'9'},day:{正餐:'-1'}}),/日预算.*正餐/)
 a.throws(()=>save(changed,{hour:{餐饮:'1'}}),/周期/)
 a.throws(()=>save(changed,{week:{工资薪酬:'0'}}),/分类/)
 a.throws(()=>save(changed,{day:{},year:null}),/内容/)
 a.throws(()=>save(changed,{}),/周期/)
 const clear=save(changed,{day:{餐饮:'',正餐:'0'},month:{餐饮:''}})
 a.deepEqual(clear.limits,{})
 a.deepEqual(clear.periodLimits,{day:{正餐:0},week:{餐饮:9000},year:{正餐:150000}})
 const undo=b=>apply(b,'undo',{confirmed:true}).next
 const first=undo(clear)
 a.deepEqual(first.periodLimits,changed.periodLimits);a.deepEqual(first.limits,b.limits)
 const second=undo(first)
 a.deepEqual(second.periodLimits,{});a.deepEqual(second.limits,b.limits)
 a.deepEqual(undo(second).limits,{正餐:10})
})
test('按交易所在日、自然周、自然月、自然年重算。跨年周从周一开始到周日结束',()=>{
 const days=['2026-12-27','2026-12-28','2026-12-31','2027-01-01','2027-01-03','2027-01-04']
 const b=called(save(L.blank(),zero),days.map((d,i)=>item(d,String(i+1)))).next
 function usage(when){
  const result=B.currentOver(b,when+'T12:00').filter(x=>x.label==='正餐')
  a.deepEqual(result.map(x=>x.unit),units)
  return result.map(x=>x.used)
 }
 a.deepEqual(usage(days[0]),[100,100,600,600])
 a.deepEqual(usage(days[1]),[200,1400,600,600])
 a.deepEqual(usage(days[3]),[400,1400,1500,1500])
 a.deepEqual(usage(days.at(-1)),[600,600,1500,1500])
 const {alerts}=called(b,[item('2027-01-01','1')])
 a.equal(alerts.length,8)
 a.ok(alerts.includes('周预算 2026-12-28 至 2027-01-03 · 餐饮 超出 ¥15.00'))
 a.ok(alerts.includes('日预算 2027-01-01 · 正餐 超出 ¥5.00'))
 a.ok(alerts.includes('月预算 2027-01 · 正餐 超出 ¥16.00'))
 a.ok(alerts.includes('年预算 2027 · 正餐 超出 ¥16.00'))
 a.deepEqual(called(b,[item(days[3],'0')]).alerts,[])
 a.deepEqual(called(b,[{...item(days[3],'100'),kind:'in',label:'工资薪酬'}]).alerts,[])
})
test('只在超出时提醒，补记、编辑和撤回重新计算日期和分类，大类子类可分别移除',()=>{
 const caps=Object.fromEntries(units.map(k=>[k,{餐饮:'5',正餐:'5'}]))
 const before=save(L.blank(),caps)
 const one=called(before,[item('2024-02-29')])
 a.deepEqual(one.alerts,[])
 const two=called(one.next,[item('2024-03-01')])
 a.deepEqual(alertUnits(two.alerts),['周预算','年预算'])
 const three=called(two.next,[item('2024-03-01','0.01')])
 a.equal(three.alerts.length,8)
 const clear=save(three.next,{day:{正餐:'5'},week:{},month:{餐饮:'5'}})
 const check=called(clear,[item('2024-03-01','0.01')])
 a.deepEqual(alertUnits(check.alerts),['日预算','月预算','年预算'])
 a.equal(check.alerts.length,4)
 const edit=apply(two.next,'edit',{...item('2024-02-29','6'),id:two.next.rows[0].id,label:'外卖'})
 a.equal(edit.alerts.length,4)
 a.ok(edit.alerts.every(x=>x.includes('餐饮')))
 const undo=apply(edit.next,'undo',{confirmed:true}).next
 a.deepEqual(undo.rows,two.next.rows)
 a.deepEqual(B.currentOver(undo,'2024-03-01T00:00').map(x=>x.unit),['week','week','year','year'])
})
test('不确定日期只占用完全覆盖它的预算。核对中修改、取消和批量入账使用相同口径',()=>{
 const b=save(L.blank(),zero)
 const ranges=[
  ['2024-02-29','2024-02-29',['日预算','周预算','月预算','年预算']],
  ['2024-02-01','2024-02-29',['月预算','年预算']],
  ['2024-02-29','2024-03-01',['周预算','年预算']],
  ['2026-12-31','2027-01-02',['周预算']],
  ['2026-12-27','2027-01-03',[]],
  ['2026-11-02','2026-12-02',['年预算']]
 ]
 const row={...item('2024-02-29'),selected:true}
 const review=Batch.tally([row],[],b.limits,b.periodLimits)
 for(const [start,end,expected] of ranges){
  Object.assign(row,item(start,'7',end));review.update(row)
  const {next,alerts}=called(b,[row])
  a.deepEqual(alertUnits(alerts),expected)
  a.deepEqual(review.read().warnings,alerts.slice(0,2))
  a.equal(review.read().overCount,alerts.length)
  a.equal(B.currentOver(next,start+'T11:15').length,expected.length*2)
  row.selected=false;review.update(row);a.equal(review.read().overCount,0)
  row.selected=true
 }
})
