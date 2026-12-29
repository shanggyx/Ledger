'use strict'
const {test}=require('node:test'),a=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {zipSync}=require('fflate')
const B=require('../ui/core.js'),T=B.Time,P=require('../lib/parse.cjs'),Batch=require('../ui/batch.js')
const Reader=require('../lib/import.cjs'),L=require('../lib/ledger.cjs'),Report=require('../ui/report.js')
const now='2026-03-08T16:40'
const parse=(s,source='手动输入')=>P.parse(s,source,now)
const one=s=>{
 const rows=parse(s)
 a.equal(rows.length,1,s)
 return rows[0]
}
const save=rows=>L.apply(L.blank(),'add',{revision:0,items:rows}).next
test('无日期不套用今天，未选择的行无法通过主进程校验',async()=>{
 const sources=[['地铁 4','手动输入'],['地铁 4','a.docx'],['15:30 地铁 4','a.pdf'],['金额,说明\n4,地铁','a.csv'],['[{"note":"地铁","amount":4}]','a.json']]
 for(const [text,source] of sources){
  const [row]=parse(text,source)
  a.equal(row.note,'地铁');a.equal(row.at,'')
  a.equal(row.missingDay,true);a.ok(!row.blocked&&!row.selected)
  a.throws(()=>L.entry(row),/日期/)
  a.ok(!row.why.join('').includes('暂用今天'))
 }
 const [meal]=parse('午饭 12.50')
 a.equal(meal.slot,'中午');a.equal(meal.amount,'12.50')
 a.ok(!meal.selected)
})
test('相对日期按本机日历换算，显式时间和秒数优先',()=>{
 for(const [text,expected] of [
  ['2024 年 2 月 29 日 晚上十点 地铁 12','2024-02-29 22:00'],['上午十点 今天 咖啡 12','2026-03-08 10:00'],
  ['昨天午餐 12','2026-03-07 中午'],['前天早餐 12','2026-03-06 早上'],
  ['三天前 晚饭 12','2026-03-05 晚上'],['上周三 书 12','2026-02-25'],
  ['上个星期天 下午茶 12','2026-03-01 下午'],['周五 早饭 12','2026-03-06 早上'],
  ['今早 地铁 12','2026-03-08 早上'],['昨晚八点半打车 12','2026-03-07 20:30'],
  ['昨天 20:18:12 早餐 12','2026-03-07 20:18'],['昨晚8:30买书 12','2026-03-07 20:30'],
  ['上个月15号 咖啡 12','2026-02-15'],['去年12月12日 电影 12','2025-12-12'],
  ['去年十二月三日 电影 12','2025-12-03'],['2024年2月29日 下午3点15分 地铁 12','2024-02-29 15:15'],
  ['刚刚 地铁 12','2026-03-08 16:40'],['2026-02-10 00:00 买书 12','2026-02-10 00:00']
 ]){
  const row=one(text)
  a.ok(row.selected,text);a.equal(row.amount,'12',text)
  a.equal(T.format(row),expected,text)
 }
 a.equal(one('昨天 20:18:12 早餐 12').second,12)
 a.equal(P.parse('上周五 打车 30','手动输入','2026-01-01T00:15')[0].at.slice(0,10),'2025-12-26')
 a.equal(P.parse('昨天午餐 2','手动输入','2024-03-01T00:01')[0].at.slice(0,10),'2024-02-29')
})
test('前后同日才自动补日期，其他情况仅提示范围，跨行不借用旧日期',()=>{
 const txt='上周一\n午饭 12\n2024-05-05 交通 10\n17:23 书店 8\n2024-05-05 晚餐 21'
 const r=parse(txt)
 a.equal(r[2].at,'2024-05-05T17:23');a.match(r[2].timing.basis,/前后两笔同日/)
 a.deepEqual(parse('2024-02-28 早餐 15\n出租车 32\n2024-03-02 午饭 11')[1].proposal.slice(0,2),['2024-02-28','2024-03-02'])
 const sheet=parse('日期,说明,金额\n2024-08-03,书,8\n,午餐,15\n2024-08-03,地铁,2\n,住宿,18\n2024-07-31,早餐,4','a.csv')
 a.equal(T.format(sheet[1]),'2024-08-03 中午')
 a.deepEqual(sheet[3].proposal.slice(0,2),['2024-07-31','2024-08-03'])
 a.equal(sheet[3].selected,false)
 const explicit=parse('2026-03-01\n午餐 12\n忘了日期 打车 23\n2026-03-01 晚餐 18')
 a.ok(!explicit[1].at&&explicit[1].missingDay)
 const multi=parse('昨天午饭 10，地铁 2，前天打车 20，汽车票 60')
 a.deepEqual(multi.map(r=>r.at.slice(0,10)),['2026-03-07','2026-03-07','2026-03-06','2026-03-06'])
})
test('表格拆分日期时刻、ISO 时区、无效日期纠正与同学期建议',()=>{
 const csv=parse('时间,日期,说明,金额\n16:12:33,2025-12-02,咖啡,18','账单.csv')
 a.equal(T.format(csv[0],false,true),'2025-12-02 16:12:33')
 const stamp='2024-05-09T18:17:36.000Z'
 const [json]=parse(JSON.stringify([{at:stamp,note:'公交',amount:5}]),'bill.json')
 a.equal(B.moment(json),B.precise(new Date(stamp)))
 const bad=parse('2026-02-30 车费 3\n2026-02-30 交通 -9')
 a.ok(bad[0].dateOnlyError&&!bad[1].dateOnlyError)
 Batch.fill(bad,bad,{from:'2026-02-28'})
 a.ok(bad[0].selected&&!bad[1].selected)
 const school=parse('大一上（2020.9-2021.1）\n10.1\n午餐 2\n大一下\n大二上\n教材 20')
 a.deepEqual(school[1].proposal.slice(0,2),['2021-09-01','2022-01-31'])
 a.ok(!school[1].at&&!school[1].selected)
})
test('连续月份标题保留年份，识别月内日期和表格说明中的时间，不把线路号当作日期',()=>{
 const rows=parse('2023年10月份\n地铁 4\n10.1\n图书 29\n2023年12月\n3号 早饭 7\n4日 买书 13\n1.5\n公交 2')
 a.deepEqual(rows.map(r=>T.format(r)),['2023-10','2023-10-01','2023-12-03 早上','2023-12-04','2024-01-05'])
 const sheet=parse('说明,金额\n昨晚打车,13.2\n今天早饭,8\n地铁,4','file.csv')
 a.equal(T.format(sheet[0]),'2026-03-07 晚上')
 a.equal(sheet[1].note,'早饭')
 a.equal(sheet[2].selected,false);a.equal(sheet[2].proposal[2],'上一笔的日期')
 const [rail]=parse('2022年8月\n3号线 5元')
 a.equal(rail.note,'3号线');a.equal(T.format(rail),'2022-08')
})
test('同账户习惯只建议时段，混合记录、旧版中午占位和其他方向不污染推断',async()=>{
 const known=[1,2,3,4,5].map((d,i)=>({at:'2026-02-0'+d+'T'+(i?'07:40':'19:20'),kind:'out',note:'校车',amount:200}))
 const read=async history=>(await Reader.ingest({now,input:'校车 2\n昨天 校车 2\n昨天 18:45 校车 2\n昨天 晚上 校车 2\n昨天 收入 校车 2',known:history})).rows
 const rs=await read(known)
 a.ok(!rs[0].at&&rs[0].missingDay&&rs[0].slot==='早上')
 a.equal(T.format(rs[1]),'2026-03-07 早上')
 a.match(rs[1].timing.basis,/4\/5 天在早上/)
 a.ok(!T.overlap(rs[1],B.period('hour','2026-03-07T21:00')))
 a.ok(T.overlap(rs[1],B.period('hour','2026-03-07T07:00')))
 a.equal(T.format(rs[2]),'2026-03-07 18:45')
 a.equal(T.format(rs[3]),'2026-03-07 晚上')
 a.equal(T.format(rs[4]),'2026-03-07')
 for(const history of [known.slice(1,4),known.map(r=>({...r,at:r.at.slice(0,11)+'12:00'})),
  known.map(r=>({...r,timing:{slot:'早上'}})),Array(40).fill(known[2]),[...known,{...known[2],at:'2026-02-03T20:42'}]]){
  a.equal((await read(history))[1].timing.slot,'day')
 }
 Batch.fill(rs,[rs[0]],{from:'2025-12-20',slot:'深夜'})
 a.equal(T.format(rs[0]),'2025-12-20 深夜')
})
test('旧窗口无法保存时间精度时提示重开，新版后台解析器保留范围',async()=>{
 const {Worker}=require('node:worker_threads'),{once}=require('node:events')
 const read=async timeRanges=>{
  const worker=new Worker(require.resolve('../lib/import.cjs'),{workerData:{job:'import',timeRanges,input:'上个月 买书 30',now}})
  try{return (await once(worker,'message'))[0]}finally{await worker.terminate()}
 }
 a.match((await read()).error,/重开拾账/)
 const next=await read(true)
 a.equal(next.data.rows[0].timing.end,'2026-02-28')
})
test('月和旬、年份、周区间按日历保存，不用本月替代历史月份',()=>{
 for(const [s,a1,b] of [
  ['去年12月下旬 房租 800','2025-12-21','2025-12-31'],['2024年2月 房租 800','2024-02-01','2024-02-29'],
  ['上个月中旬 房租 800','2026-02-11','2026-02-20'],['本月初 房租 800','2026-03-01','2026-03-10'],
  ['上周 房租 800','2026-02-23','2026-03-01'],['上周末 房租 800','2026-02-28','2026-03-01'],
  ['去年 房租 800','2025-01-01','2025-12-31'],['2024-12 房租 800','2024-12-01','2024-12-31']
 ]){
  const row=one(s)
  a.equal(row.note,'房租',s)
  a.equal(row.amount,'800',s);a.ok(row.selected)
  a.deepEqual([T.start(row),T.end(row)],[a1,b],s)
 }
 const headed=parse('去年2月\n学费 18\n买书 12')
 a.ok(headed.every(r=>T.format(r)==='2025-02'))
 a.deepEqual(one('前几天买书 12').proposal.slice(0,2),['2026-03-01','2026-03-07'])
})
test('孤立、超限、无效、负数和日期歧义不会在补时间时意外入账',()=>{
 for(const s of ['2026-02-29 车费 3','昨天25:00 车费 3','昨天15:70 买书 3','2023-04-31 车费 3','去年13月 车费 3','2026-12-31 11:11:78 车费 3','负数 -12','地铁 3 书 42']){
  const r=one(s)
  a.ok(r.blocked&&!r.selected,s)
 }
 const rows=parse('早餐 12\n地铁 -5\n收入 工资 500\n12:56:38 晚餐 99')
 const choice={from:'2024-02-29',slot:'下午',keepClock:true}
 Batch.fill(rows,rows,choice)
 a.equal(rows[3].at,'2024-02-29T12:56');a.equal(rows[3].second,38)
 a.deepEqual(rows.map(r=>r.selected),[true,false,true,true])
 a.deepEqual(rows.map(r=>r.amount),['12','-5','500','99'])
 a.equal(T.format(rows[2]),'2024-02-29 下午')
 a.equal(rows[2].kind,'in')
 a.throws(()=>Batch.fill(rows,rows,{from:'2026-02-29'}))
 a.throws(()=>Batch.fill(rows,rows,{from:'2024-02-05',to:'2024-02-01'}))
 a.equal(T.format(rows[0]),'2024-02-29 下午')
})
test('隔离多个同名来源和学期，提供文档日期建议，保留用户已改时间',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'times-'))
 const file=path.join(root,'data.zip')
 const body='<w:document>'+['大一上（2023.9-2024.1）','教材 5','晚上火锅 80','9.15','公交 2','大一下','食堂 20'].map(s=>'<w:p><w:r><w:t>'+s+'</w:t></w:r></w:p>').join('')+'</w:document>'
 const word=zipSync({'word/document.xml':Buffer.from(body)})
 fs.writeFileSync(file,zipSync({'a/book.docx':word,'b/book.docx':word,'账单-2020-09.txt':Buffer.from('外卖 30')}))
 const {rows,issues}=await Reader.ingest({files:[file],input:'午餐 10',now})
 a.deepEqual(issues,[]);a.equal(rows.length,10)
 a.deepEqual(rows[1].proposal.slice(0,2),['2023-09-01','2024-01-31'])
 a.equal(rows[1].dateGroup,rows[2].dateGroup)
 a.notEqual(rows[1].dateGroup,rows[4].dateGroup)
 a.notEqual(rows[1].dateGroup,rows[5].dateGroup)
 a.deepEqual(rows.at(-1).proposal.slice(0,2),['2020-09-01','2020-09-30'])
 Batch.fill(rows,[rows[1],rows[2]],{from:'2023-09-01',to:'2023-09-30'})
 a.equal(T.format(rows[2]),'2023-09 晚上')
 a.equal(rows[3].at.slice(0,10),'2023-09-15');a.ok(!rows[5].at)
 Batch.setTime(rows[2],T.make('2024-01-01','2024-01-01','exact','18:04',''))
 Batch.year(rows,2019)
 a.equal(rows[2].at,'2024-01-01T18:04')
})
test('大致时间进入完全覆盖的统计，部分重叠提示原因，不污染小时、实时与精确覆盖天数',()=>{
 const b=save(parse('上月中旬 午餐 12\n2026-02-12 打车 25\n2026-02-12 12:00:05 咖啡 18\n2026-02-12 收入 工资 8000'))
 const dt='2026-02-12T12:00'
 const month=B.report(b.rows,B.period('month',dt),'both',now)
 a.deepEqual(B.stats(month.list),{expense:5500,income:800000,net:794500})
 a.equal(month.covered,1);a.match(month.missing.join(''),/时间未定/)
 a.deepEqual(month.sections[0].trend,[['2026-02-12',4300],['?',1200]])
 const day=B.report(b.rows,B.period('day',dt),'out',now)
 a.equal(day.sections[0].total,4300);a.match(day.missing.join(''),/另有 1 笔/)
 a.deepEqual(day.sections[0].trend,[['2026-02-12T12',1800],['?',2500]])
 a.equal(B.report(b.rows,B.period('hour',dt),'both',now).list.length,1)
 a.equal(B.report(b.rows,B.period('live',dt+':06'),'out',now).list.length,1)
 a.equal(B.liveChange([b.rows[0],b.rows[1]],dt+':06'),Infinity)
 a.equal(B.report(b.rows,B.period('custom',now,'2026-02-11','2026-02-20'),'out',now).sections[0].total,5500)
 a.equal(B.report(b.rows,B.period('custom',now,'2026-02-11','2026-02-19'),'out',now).sections[0].total,4300)
 const html=Report.download(month,'')
 a.match(html,/时间未定/);a.match(html,/2026-02 中旬 中午/);a.ok(!html.includes('2026-02-11 12:00'))
})
test('范围跨月时不误占预算，精准补回后正确计入，修改和撤回同步失效或还原报告',()=>{
 const b=L.blank()
 b.limits={正餐:1000}
 const rows=parse('上周 午饭 50\n上个月 早餐 8')
 const report=L.prepareReport(b,B.period('day','2026-02-27T12:00'),'out')
 b.reports=[report]
 const {next,alerts}=L.apply(b,'add',{revision:0,items:rows})
 a.deepEqual(alerts,[]);a.deepEqual(next.reports,[])
 a.equal(B.budgets(next.rows,b.limits,'2026-02')[0].used,800)
 a.equal(B.budgets(next.rows,b.limits,'2026-03')[0].used,0)
 a.equal(B.report(next.rows,B.period('week','2026-02-25T00:00'),'out').sections[0].total,5000)
 a.deepEqual(Batch.tally(rows,[],b.limits).read().warnings,[])
 const r=next.rows[0]
 const edit=L.apply(next,'edit',{...r,amount:'50',revision:1,at:'2026-02-27T13:37',timing:null})
 a.equal(edit.alerts.length,1);a.equal(edit.next.rows[0].timing,undefined)
 const undo=L.apply(edit.next,'undo',{revision:2}).next
 a.deepEqual(undo.rows,next.rows)
 const empty=L.apply(undo,'undo',{revision:3}).next
 a.deepEqual(empty.rows,[]);a.deepEqual(empty.reports,[report])
})
test('大致时间与精确时刻导出 CSV 后再次读取，不改变金额、时段、范围与秒数',()=>{
 const rows=save(parse('去年12月下旬 房租 800\n2025-12-16 18:33:01 地铁 2\n2025-12-07 午餐 35')).rows
 const csv=Report.csv(B.report(rows,B.period('month','2025-12-05T12:00'),'out'))
 a.match(csv,/2025-12-21 ~ 2025-12-31/);a.match(csv,/18:33:01/)
 const round=save(parse(csv,'账单.csv')).rows
 const fields=r=>[r.at,r.second,r.timing?.slot,r.timing?.end,r.note,r.amount,r.kind]
 a.deepEqual(round.map(fields),rows.map(fields))
})
test('批量补填后重新查重、标记，金额验证不受推断时间影响',()=>{
 const rows=parse('早餐 10\n早餐 10\n公交 2')
 Batch.fill(rows,rows,{from:'2026-02-01',to:'2026-02-28'})
 a.ok(rows[0].selected&&!rows[1].selected&&rows[1].duplicate)
 a.match(rows[1].why[0],/同一范围/)
 Batch.fill(rows,[rows[1]],{from:'2026-02-03'})
 a.ok(rows[1].selected&&!rows[1].duplicate)
 const b=save(rows)
 const r=b.rows[0]
 a.ok(L.guardRequired(b,'edit',{...r,amount:'11'}))
 a.ok(!L.guardRequired(b,'edit',{...r,amount:'10'}))
 a.throws(()=>L.entry({...rows[0],timing:{slot:'exact',end:'2026-01-01',basis:'错误'}}),/大致时间/)
 a.throws(()=>L.entry({...rows[0],timing:{slot:'凌晨',basis:'不匹配'}}),/大致时间/)
 const keep={...rows[0]};delete keep.timing
 a.deepEqual(L.entry(keep,r).timing,r.timing)
})
