'use strict'
const {test}=require('node:test'),a=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {zipSync}=require('fflate')
const MathInput=require('../ui/calculation.js'),B=require('../ui/core.js')
const O=require('../lib/organize.cjs'),P=require('../lib/parse.cjs')
const G=require('../ui/gaps.js'),Batch=require('../ui/batch.js')
const {ingest}=require('../lib/import.cjs'),L=require('../lib/ledger.cjs')
const now='2026-12-30T10:30',expr='0.9×2+3.6+3.6+0.9×2+138'
const line='8.5 晚餐 '+expr
const answer=(amount='',note='晚餐',label='正餐',date='8.5')=>({line:1,amount,note,label,date,kind:'out'})
const parse=text=>P.parse(text,'样例.txt',now)
function extract(text,items){
 const task=O.create({documents:[{source:'样例.docx',text}]},'gpt-api','',[],now)
 return task.next(async()=>({text:JSON.stringify({items})}))
}
test('算式按先乘除后加减计算，支持括号、中文符号、单位和准确到分的结果',()=>{
 for(const [s,v] of [[expr,14880],['2*3.5+4',1100],['２Ｘ（３．５＋４）',1500],['0.10+0.20',30],['.6×3+5',680],['2x4.25',850],['5X2＋3',1300],['3×¥4.25+5元',1775],['(1,000.00 - 0.01) ÷ 3',33333],['1/3*3',100],['=60-8.55',5145],['2+3×4=14.00',1400],['3.45-3.45',0],['100.00',10000],['0',0],['9999999999.98+0.01',999999999999]]){
  const result=MathInput.read(s)
  a.equal(result.cents,v,s)
  a.equal(B.cents(result.amount),v,s)
 }
 a.throws(()=>B.cents('3+4'))
})
test('不执行表达式中的代码，不猜尾项或四舍五入，负数、溢出、短缺和冲突均拒绝',()=>{
 for(const s of ['','-1','-2+3','(18)','1/0','2÷(2-2)','2-3','1/3','0.001+1','1.11×0.5','1+1=3','1 3+2','1++3','3*','¥-2+3','1+1元人民币','2×(3','(3+2))','2x3g','1e2+1','1+2;3','2+alert(1)','Infinity','0.5%+3','Math.abs(1)','1+2**10','1+2.5.4','1,2+3','9999999999.99+.01','1+'.repeat(160)+'3','('.repeat(9)+'3+4'+')'.repeat(9)])a.throws(()=>MathInput.read(s),undefined,s)
})
test('括号内的负除数不改变最终的非负约束，嵌套除法与合计按准确值判断',()=>{
 for(const [formula,cents] of [['(1-2)/(1-2)',100],['5+1÷(2-3)',400],['1÷(1−2)÷(3−5)=0.50',50],['2/(1/(1-2))+3',100],['4+(6÷(1-3))×1',100],['0/(2-3)',0],['(0-3)/(0-4)',75],['1+1/(2-3)=0',0]]){
  const result=MathInput.read(formula)
  a.equal(result.cents,cents,formula)
  a.equal(B.cents(result.amount),cents)
 }
 for(const expr of ['2/(1-2)','2÷((1-2)*2)','(3-2)/(0-4)','5/(2÷(1-3))','1/(2-4)-1','1+3/(0-2)'])a.throws(()=>MathInput.read(expr),/不能为负数/,expr)
 a.throws(()=>MathInput.read('1÷(1÷(1-2)+1)'),/不能为 0/)
 a.throws(()=>MathInput.read('1/(0-3)+1'),/不足 1 分/)
 a.throws(()=>MathInput.read('5+1÷(2-3)=6'),/不一致/)
})
test('本地与 AI 整理对括号除法一致，负值需要补问，不能采用模型猜测的正数',async()=>{
 for(const [text,amount] of [['8.5 晚餐 2÷(1-2)',''],['8.5 晚餐 5+1÷(2-3)','4.00'],['8.5 晚餐 (1-2)÷(1-2)','1.00']]){
  const result=await extract(text,[answer('99')])
  for(const r of [parse(text)[0],result.rows[0]]){
   a.equal(r.amount,amount,text)
   a.equal(r.selected,!!amount,text)
   if(!amount)a.match(r.formulaIssue,/不能为负数/)
  }
 }
})
test('金额与日期、时刻、商品名称里的加号和收支符号相互独立',()=>{
 const r=parse([line,'8.6 午餐 0.1+0.2','8.7 工资 +5000','8.8 用品+打印+文具 57.4+2+1+32+10+12.5+6','2026-08-09 19:30 晚饭 (12+15)÷3','8.10 收入 工资 5000+50','8.11 折扣 =30-5','8.12 生活费 8-12','8.13 午饭 -8','8.14 总计 1+3','8.15 午饭 4×5+','8.16 晚饭 3×5=12'].join('\n'))
 a.equal(r[0].at.slice(0,10),'2026-08-05');a.equal(r[0].timing.slot,'晚上')
 a.equal(r[0].amount,'148.80');a.equal(r[0].note,'晚餐');a.ok(r[0].selected)
 a.ok(r[0].why.some(w=>w.includes(expr+' = 148.80')))
 a.deepEqual(r.slice(1,7).map(v=>v.amount),['0.30','5000','120.90','9.00','5050.00','25.00'])
 a.equal(r[2].kind,'in');a.equal(r[5].kind,'in')
 a.equal(r[3].note,'用品+打印+文具');a.equal(r[4].at,'2026-08-09T19:30')
 a.ok(r.slice(7).every(v=>!v.selected))
 a.ok(r.slice(-2).every(v=>!v.amount&&v.formulaIssue))
})
test('不同项目的多笔价格不套用末尾算式，括号后可写单位或句号',async()=>{
 const text='8.5 晚餐 12 / 地铁 2+3'
 a.ok(!parse(text)[0].selected)
 a.ok(!parse('8.5 晚餐 12元+饮料 3')[0].selected)
 const result=await extract(text,[answer('12'),answer('3','地铁','公共交通')])
 a.equal(result.rows.length,2)
 a.ok(result.rows.every(r=>!r.selected))
 a.equal(parse('8.5 晚餐 12×(2+1)元。')[0].amount,'36.00')
 a.equal(parse('8.5 晚餐 '+expr+'。')[0].amount,'148.80')
})
test('表格与 JSON 的金额列可写算式，零元合法，空值和冲突不入账',()=>{
 const data='日期,收支,说明,金额,分类\n2026-08-05,支出,晚餐,'+expr+',正餐\n2026-08-06,收入,工资,2000+30,工资薪酬\n2026-08-07,支出,午餐,5-5,正餐\n2026-08-08,支出,晚餐,3+4=8,正餐'
 const rows=parse(data)
 a.deepEqual(rows.map(v=>v.amount),['148.80','2030.00','0.00',''])
 a.deepEqual(rows.map(v=>v.selected),[true,true,true,false])
 const obj=[{date:'2026-08-05',note:'晚餐',amount:expr}]
 a.equal(parse(JSON.stringify(obj))[0].amount,'148.80')
})
test('AI 留空、只返回末项、错误总额或拆成多笔都以原文整笔算式为准',async()=>{
 for(const items of [[answer()],[answer('138')],[answer('148.8')],[answer('8.5')],[answer(expr)],[answer('234.9')],[answer('0.90'),answer('2'),answer('138')]]){
  const result=await extract(line,items)
  const [r]=result.rows
  a.equal(result.rows.length,1)
  a.equal(r.amount,'148.80');a.equal(r.kind,'out');a.equal(r.at.slice(0,10),'2026-08-05')
  a.ok(r.selected);a.deepEqual(r.gaps,[]);a.equal(G.groups(result.rows,'amount').length,0)
  a.ok(r.why.some(w=>w.includes(expr+' = 148.80')))
  a.equal(Batch.tally(result.rows,[],{}).read().expense,14880)
 }
 const miss=await extract(line,[])
 a.equal(miss.rows[0].amount,'148.80');a.ok(!miss.rows[0].selected)
 const orig=await extract('8.5 晚餐 138',[answer('100+38')])
 a.equal(orig.rows.length,0)
})
test('AI 遇到算式冲突只补问一次，支持按组输入算式，手动修改后不残留旧算式',async()=>{
 const text=['8.5 晚餐 4×2+','8.6 晚餐 4×2=9'].join('\n')
 const {rows}=await extract(text,[answer('2'),{...answer('9'),line:2,date:'8.6'}])
 const groups=G.groups(rows,'amount')
 a.equal(groups.length,1);a.equal(groups[0].rows.length,2)
 a.deepEqual(rows.map(r=>r.amount),['',''])
 a.throws(()=>G.apply(groups[0],[[0,'2+2'],[1,'2÷0']]))
 a.ok(rows.every(r=>!r.amount))
 G.apply(groups[0],[[0,'2+2'],[1,expr]])
 a.deepEqual(rows.map(r=>r.amount),['4.00','148.80'])
 a.ok(rows.every(r=>r.selected&&!G.pending(r)&&!r.formulaIssue))
 a.ok(rows[1].why.some(x=>x.includes('148.80')))
 MathInput.annotate(rows[1],MathInput.read('5'))
 a.ok(!rows[1].formula&&!rows[1].why.some(x=>x.includes('148.80')))
})
test('模拟 Word 第 165 行按一个项目入账，暂停后不重算已确认的批次，撤回与重复校验同普通金额',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'expressions-'))
 const file=path.join(dir,'账单.docx')
 const paras=Array.from({length:165},(_,i)=>'<w:p><w:r><w:t>'+(i===164?line:'说明文字')+'</w:t></w:r></w:p>')
 fs.writeFileSync(file,zipSync({'word/document.xml':Buffer.from('<w:document>'+paras.join('')+'</w:document>')}))
 const plain=await ingest({files:[file],now})
 a.equal(plain.rows.find(x=>x.note==='晚餐').amount,'148.80')
 const doc=await ingest({files:[file],organize:true})
 const job=O.create(doc,'gpt-api','',[],now)
 const parts=[]
 let calls=0
 const run=async(id,prompt)=>{
  const {lines}=JSON.parse(prompt.split('\n').at(-1))
  calls++
  return {text:JSON.stringify({items:lines.filter(([,s])=>s.includes('晚餐')).map(([n])=>({...answer(),line:n}))})}
 }
 for(let n=0;n<6;n++)await job.next(run,(i,part)=>{parts[i]=part})
 const restarted=O.resume(job.source(),'gpt-api',[],parts)
 const result=await restarted.next(run)
 a.equal(calls,7);a.equal(result.rows.length,1)
 const row=result.rows[0]
 a.equal(row.originLine,165);a.equal(row.amount,'148.80');a.ok(row.selected)
 const book=L.apply(L.blank(),'add',{revision:0,items:result.rows}).next
 a.equal(book.rows[0].amount,14880)
 Batch.mark(result.rows,book.rows);a.ok(!row.selected&&row.duplicate)
 const previous=L.apply(book,'undo',{revision:book.revision}).next
 a.equal(previous.rows.length,0)
})
