'use strict'
const {test}=require('node:test'),a=require('node:assert/strict')
const B=require('../ui/core.js'),L=require('../lib/ledger.cjs')
const row={note:'午饭',amount:'1234',kind:'out',label:'正餐',at:'2026-12-31T08:00',learn:true}
const apply=(b,action,p)=>L.apply(b,action,{...p,revision:b.revision}).next
test('原样保存旧账不改变同名分类记忆、预算、报告或撤回记录',()=>{
 let b=apply(L.blank(),'add',{items:[row]})
 const id=b.rows[0].id
 b=apply(b,'add',{items:[{...row,label:'外卖'}]})
 b.limits.餐饮=5000
 b.reports=[L.prepareReport(b,B.period('year',row.at),'out')]
 const updated=apply(b,'edit',{...row,amount:'1234.00',id})
 a.equal(B.classify(row.note,'out',updated.rows).label,'外卖')
 a.deepEqual(updated,b)
})
test('跨午夜实时区间区分两端的时段和日期，跨年不误报',()=>{
 const span=B.period('live','2027-01-01T00:02:00')
 const old='2026-12-31',today='2027-01-01'
 const check=(start,end,slot,clock,second)=>B.Time.overlap(B.Time.make(start,end,slot,clock,'模拟时段',second),span)
 a.equal(check(old,old,'早上'),false)
 a.equal(check(old,old,'深夜'),true)
 a.equal(check(today,today,'凌晨'),true)
 a.equal(check(today,today,'下午'),false)
 a.equal(check(old,today,'上午'),false)
 a.equal(check(old,today,'day'),true)
 a.equal(check(old,today,'exact','23:57',0),false)
 a.equal(check(old,today,'exact','23:57',1),true)
 a.equal(check(old,today,'exact','00:02',1),false)
 a.equal(check(old,today,'exact','00:02',0),true)
 const morning=L.entry({...row,...B.Time.make(old,old,'早上')})
 a.deepEqual(B.report([morning],span,'out').missing,B.report([],span,'out').missing)
})
test('搜索操作历史可粘贴带符号、货币和分隔符的金额',()=>{
 let b=apply(L.blank(),'add',{items:[row]})
 b=apply(b,'remove',{id:b.rows[0].id})
 const count=query=>L.Operations.list(b,{query,revision:b.revision}).count
 for(const q of ['−¥1,234.00','￥1，234.00','1,234.00','1234','¥1234.00','午饭'])a.equal(count(q),1,q)
 a.equal(count('+¥1,234.00'),0)
})
