'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {zipSync}=require('fflate')
const P=require('../lib/parse.cjs'),I=require('../ui/input-limits.js'),B=require('../ui/core.js')
const L=require('../lib/ledger.cjs'),Batch=require('../ui/batch.js')
const {ingest,wordText}=require('../lib/import.cjs')
const now='2026-03-08T16:00'

test('较长的聊天和 Word 都能走到最后一条，按日期行分组，按整批撤回',async()=>{
 const content=['9.1',...Array.from({length:3200},(_,i)=>'午饭 '+(i+1)),'1.2','地铁 3.20']
 const input=content.join('\n').padEnd(35389,' ')
 assert.equal(I.length(input),35389)
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bulk-'))
 const file=path.join(dir,'semester.docx')
 const doc='<w:document><w:body>'+content.map(s=>'<w:p><w:r><w:t>'+s+'</w:t></w:r></w:p>').join('')+'</w:body></w:document>'
 fs.writeFileSync(file,zipSync({'word/document.xml':Buffer.from(doc)}))
 const text=await ingest({now,input}),word=await ingest({now,files:[file]})
 for(const {rows,issues} of [text,word]){
  assert.equal(rows.length,3201);assert.deepEqual(issues,[])
  assert.equal(rows[0].at,'2026-09-01T12:00')
  assert.equal(rows.at(-1).amount,'3.20')
  Batch.year(rows,2022)
  assert.equal(rows[0].at,'2022-09-01T12:00');assert.equal(rows.at(-1).at,'2023-01-02T12:00')
  assert.ok(rows.every(r=>r.selected))
  const book=L.blank()
  book.limits={正餐:500,公共交通:100}
  book.reports=[{span:['2022-01-01T00:00','2022-12-31T23:59'],mode:'out'}]
  const {next,alerts}=L.apply(book,'add',{items:rows,revision:0})
  assert.equal(next.rows.length,3201);assert.equal(next.reports.length,0)
  assert.equal(B.stats(next.rows).expense,3200*3201*50+320)
  assert.deepEqual(Batch.tally(rows,[],book.limits).read().warnings,alerts)
  const undone=L.apply(next,'undo',{revision:1}).next
  assert.deepEqual(undone.rows,[]);assert.deepEqual(undone.reports,book.reports)
 }
})
test('Word 分散文本、软回车、表格、删除痕迹和 XML 实体',()=>{
 const body=Buffer.from('<w:document><w:body>\n<w:p><w:r><w:t>餐</w:t></w:r><w:del><w:r><w:t>删除</w:t></w:r></w:del><w:r><w:t>饮 &amp; 休闲 9</w:t><w:br w:type="textWrapping"/><w:t>书 5</w:t><w:cr/><w:t>午餐</w:t><w:tab /><w:t>20</w:t></w:r></w:p>\n</w:body></w:document>')
 assert.equal(wordText(body),'餐饮 & 休闲 9\n书 5\n午餐\t20\n')
 assert.throws(()=>wordText(Buffer.from('<w:p>')),/Word/)
 const row=t=>'<w:tr>'+t.map(s=>'<w:tc><w:p><w:r><w:t>'+s+'</w:t></w:r></w:p></w:tc>').join('')+'</w:tr>'
 const table='<w:tbl>'+row(['日期','说明','金额'])+row(['2023.9.1','午餐','5.20'])+'</w:tbl>'
 const [entry]=P.parse(wordText(Buffer.from(table)),'a.docx',now)
 assert.equal(entry.at,'2023-09-01T12:00')
 assert.equal(entry.amount,'5.20');assert.equal(entry.note,'午餐')
})
test('跨年、闰日、指定年份、学期和缺少日期的支出',()=>{
 const rows=P.parse('12.31\n茶 6\n1.1\n早饭 7\n2.29\n午餐 8\n2024.5.1\n晚饭 6','手动输入',now)
 assert.equal(B.Time.format(rows[1]),'2027-01-01 早上');assert.equal(rows[2].selected,false)
 Batch.year(rows,2023)
 assert.deepEqual(rows.map(x=>x.at.slice(0,10)),['2023-12-31','2024-01-01','2024-02-29','2024-05-01'])
 assert.ok(rows.every(r=>r.selected));assert.throws(()=>Batch.year(rows,1800))
 const terms=P.parse('大一上（2022.9-2023.1）\n教材 9\n12:50 快递 5\n地铁 -5\n9.12\n早饭 12\n1.3\n餐厅 8\n大二上\n11.20\n书店 0\n大二下\n地铁 8','term.docx',now)
 assert.ok(terms[0].missingDay&&!terms[0].at&&!terms[0].selected)
 assert.deepEqual(terms.slice(3,6).map(x=>x.at.slice(0,10)),['2022-09-12','2023-01-03','2023-11-20'])
 assert.equal(Batch.fillDay(terms,'大一上','2022-09-11'),3)
 assert.ok(terms[0].selected&&terms[1].selected&&!terms[2].selected&&!terms[6].selected)
 assert.equal(terms[1].at,'2022-09-11T12:50')
 assert.throws(()=>Batch.fillDay(terms,'大二下','2024-02-30'))
})
test('标题、小数价格与简单金额算式区分，不自动采用含糊数字',()=>{
 const rows=P.parse('3.12\n面包 5.98\n早饭 0.10 + 0.20\n早餐 4.35×2+3\n交通 3 5\n午餐 2×3.50\n合计 10+8\n9.8 文具 5.80','手动输入',now)
 assert.equal(rows.length,7)
 assert.deepEqual(rows.map(r=>r.amount),['5.98','0.30','11.70','5','7.00','18.00','5.80'])
 assert.equal(rows[0].at,'2026-03-12T12:00')
 assert.equal(rows.at(-1).at,'2026-09-08T12:00')
 assert.ok(rows[1].why.some(x=>x.includes('按算式')))
 assert.ok(!rows[3].selected&&!rows[5].selected)
 assert.ok(rows.every(x=>x.kind==='out'))
})
test('表格、单批多来源上限和十万级撤回均不依赖函数实参数量',()=>{
 const csv='日期,金额,说明\n'+'2024-03-01,1,公交\n'.repeat(2501)
 assert.equal(P.parse(csv,'stock.csv',now).length,2501)
 assert.throws(()=>P.parse(csv,'stock.csv',now,'',[],2500),/250,000/)
 assert.throws(()=>P.parse('早饭 1\n午餐 2','a.txt',now,'',[],1),/250,000/)
 assert.throws(()=>L.apply(L.blank(),'add',{items:new Array(I.rows+1),revision:0}),/250,000/)
 const items=Array(130001).fill(P.parse('今天 公交 1','手动输入',now)[0])
 const {next}=L.apply(L.blank(),'add',{items,revision:0})
 assert.equal(next.rows.length,130001)
 assert.equal(L.apply(next,'undo',{revision:1}).next.rows.length,0)
})
test('核对仅更新改动行的金额、笔数以及跨月分类预算',()=>{
 const before=[L.entry(P.parse('今天 午餐 3','手动输入',now)[0])]
 const rows=P.parse('今天\n午餐 9\n收入 工资 12\n2.2\n地铁 8','手动输入',now)
 const limits={餐饮:1000,正餐:1050,出行:700}
 const t=Batch.tally(rows,before,limits)
 assert.equal(t.read().expense,1700)
 assert.equal(t.read().income,1200)
 assert.match(t.read().warnings[0],/2026-03 · 正餐/)
 rows[0].amount='-9';t.update(rows[0])
 assert.equal(t.read().invalid,1);assert.equal(t.read().expense,800)
 assert.equal(t.read().warnings.length,1)
 rows[0].selected=false;t.update(rows[0])
 assert.equal(t.read().invalid,0);assert.equal(t.read().selected,2)
 rows[2].label='正餐';t.update(rows[2]);assert.deepEqual(t.read().warnings,[])
})
test('孤立的过长段落单独标记，不影响同批前后有效流水',async()=>{
 const {rows,issues}=await ingest({input:'今天\n早餐 3\n'+'字'.repeat(17000)+'\n午餐 9'})
 assert.deepEqual(issues,[]);assert.equal(rows.length,3)
 assert.ok(rows[0].selected&&!rows[1].selected&&rows[1].noModel&&rows[2].selected)
 assert.match(rows[1].why[0],/4,096/)
})
