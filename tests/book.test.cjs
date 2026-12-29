'use strict'
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const B=require('../ui/core.js'),L=require('../lib/ledger.cjs'),R=require('../ui/report.js'),P=require('../lib/parse.cjs'),I=require('../lib/import.cjs')
const {Accounts}=require('../lib/accounts.cjs'),{Vault}=require('../lib/vault.cjs')
const {zipSync,strToU8}=require('fflate')
const now='2026-12-29T21:30',sample={at:now,note:'午餐',amount:'12.34',kind:'out',label:'正餐'},income={...sample,kind:'in',label:'工资薪酬',note:'工资',amount:'4000'}
const run=(b,op,args={})=>L.apply(b,op,{...args,revision:b.revision}).next
const add=(b,...items)=>run(b,'add',{items})
const root=fs.mkdtempSync(path.join('F:/UserData/Ledger/QA','checks-'))
function makePDF(line){
 const content='BT /F1 16 Tf 60 720 Td ('+line+') Tj ET'
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>','<< /Length '+content.length+' >>\nstream\n'+content+'\nendstream','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
 let pdf='%PDF-1.4\n',xref='xref\n0 6\n0000000000 65535 f \n'
 objects.forEach((o,i)=>{xref+=String(pdf.length).padStart(10,'0')+' 00000 n \n';pdf+=(i+1)+' 0 obj\n'+o+'\nendobj\n'})
 return Buffer.from(pdf+xref+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+pdf.length+'\n%%EOF\n')
}
test('整数分和非负约束覆盖新增、编辑、预算',()=>{
 a.equal(B.cents('0'),0);a.equal(B.cents('0.1')+B.cents('0.20'),30);a.equal(B.money(123456789),'¥1,234,567.89')
 const b=add(L.blank(),sample)
 for(const amount of ['-1','-0.01','+8','0.001','1e5','NaN','',null,undefined,'99999999999']){
  a.throws(()=>add(b,{...sample,amount}));a.throws(()=>run(b,'edit',{...sample,id:b.rows[0].id,amount}));if(amount!=='')a.throws(()=>run(b,'limits',{limits:{餐饮:amount}}))
 }
 a.throws(()=>add(b,sample,{...sample,at:'2026-02-29T12:00'}));a.equal(b.rows.length,1)
})
test('闰日、月末、周一到周日、跨年与实时窗口',()=>{
 a.deepEqual(B.period('month','2024-02-22T00:15'),['2024-02-01T00:00','2024-02-29T23:59'])
 a.equal(B.shift('2024-02-29T12:31','year',1),'2025-02-28T12:31')
 a.equal(B.shift('2025-01-31T05:21','month',1),'2025-02-28T05:21')
 a.deepEqual(B.period('week',now),['2026-12-28T00:00','2027-01-03T23:59'])
 a.deepEqual(B.period('live',now),['2026-12-29T21:25:00',now+':00'])
 a.deepEqual(B.period('hour',now),['2026-12-29T21:00','2026-12-29T21:59'])
 a.throws(()=>B.range(['2026-12-31T12:00',now]))
})
test('批量撤回、修正记忆、报告恢复及过期防护',()=>{
 const b=add(L.blank(),sample,income)
 const rep=L.prepareReport(b,B.period('month',now),'out')
 b.reports=[rep]
 const c=add(b,{...sample,note:'共享扣费',learn:true,label:'科研 API'},income)
 a.equal(c.reports.length,0)
 a.equal(B.classify('共享扣费','out',c.rows).label,'科研 API')
 const d=run(c,'undo')
 a.deepEqual(d.rows,b.rows);a.deepEqual(d.reports,b.reports);a.equal(B.classify('共享扣费','out',d.rows).label,'待分类')
 a.deepEqual(B.stats(d.rows),{expense:1234,income:400000,net:398766})
 const e=run(d,'edit',{...sample,id:b.rows[0].id,label:'外卖',amount:'99',learn:true})
 a.equal(e.rows[0].amount,9900);a.deepEqual(run(e,'undo').rows,b.rows)
 a.deepEqual(run(run(d,'remove',{id:b.rows[1].id}),'undo').rows,b.rows)
 a.throws(()=>L.apply(e,'undo',{revision:0}))
})
test('大类、子类超额每次提醒，月初重算，撤回还原',()=>{
 let b=run(L.blank(),'limits',{limits:{餐饮:'12.34',正餐:'10',房租:'0'}})
 for(let i=0;i<3;i++){
  const r=L.apply(b,'add',{items:[sample],revision:b.revision})
  a.equal(r.alerts.length,i===0?1:2);b=r.next
 }
 a.equal(B.budgets(b.rows,b.limits,'2027-01')[0].used,0)
 a.equal(B.budgets(run(b,'undo').rows,b.limits,'2026-12')[0].used,2468)
 a.deepEqual(B.warnings(b.rows,b.limits,[income]),[])
})
test('缺失原因、未来日期、收入隔离和零金额',()=>{
 const {rows}=add(L.blank(),sample,income),span=B.period('month',now)
 const rep=B.report(rows,span,'out',now)
 a.equal(rep.list.length,1);a.ok(rep.missing[0].startsWith('28 天'));a.match(rep.missing[1],/2 个未来/)
 const html=R.download(rep,'')
 a.ok(!html.includes('工资'));a.ok(!html.includes('4000'));a.match(html,/conic-gradient/);a.match(html,/data-filter/)
 a.ok(B.report([],span,'in',now).missing.length)
 a.ok(B.report(add(L.blank(),{...sample,amount:'0'}).rows,span,'out',now).missing.join().includes('合计为零'))
 a.match(B.report(rows,span,'both',now).summary,/3,987.66/)
})
test('报告转义 HTML 和 CSV，禁止公式注入',()=>{
 const r=B.report(add(L.blank(),{...sample,note:'=1+1</script><script>alert(1)'}).rows,B.period('month',now),'out')
 a.ok(!R.download(r,'').includes('<script>alert(1)'));a.match(R.csv(r),/'=1/)
})
test('聊天拆分、上下文归类、相对日期、负号和歧义',()=>{
 const p=s=>P.parse(s,'手动输入',now)
 const rows=p('昨天午饭 23.80，地铁 4；收入 工资 8,500.00\n科研API充值 60\n今天 18:23 买书 45元')
 a.equal(rows.length,5);a.equal(rows[0].at,'2026-12-28T12:00');a.equal(rows[2].amount,'8500.00');a.equal(rows[2].kind,'in')
 a.equal(rows[3].label,'科研 API');a.equal(rows[4].at,'2026-12-29T18:23')
 for(const s of ['吃饭 -12','买药 −5.2','测试 -￥10','测试 ￥-10','订单号 112233','余额 55','咖啡 $5','地铁 3 晚饭 25','资料未写金额','2026-02-31 奶茶 8'])a.equal(p(s)[0].selected,false,s)
 a.equal(P.mark(p('早餐 12\n早餐 12'),[])[1].selected,false)
})
test('CSV、JSON、微信表格和 Excel 日期',()=>{
 const data=P.parse('微信支付账单\n交易时间,交易对方,商品,收/支,金额(元),当前状态\n2026-12-28 20:01:00,商家,"午餐,盒饭",支出,￥12.30,支付成功\n2026-12-29 10:32:55,某人,转账,不计收支,80,交易关闭','微信.csv',now)
 a.equal(data[0].amount,'12.30');a.equal(data[0].at,'2026-12-28T20:01');a.equal(data[1].selected,false)
 a.equal(P.parse('[{"日期":"2026-12-23","说明":"工资","金额":1200,"收支":"收入"}]','a.json',now)[0].kind,'in')
})
test('文件实测 · PDF、DOCX、XLSX、ZIP、TXT、HTML、错误原因',async()=>{
 const word=zipSync({'word/document.xml':strToU8('<w:document><w:p><w:r><w:t>咖啡 19.90</w:t></w:r></w:p></w:document>')})
 const row=items=>'<row>'+items.map(v=>'<c t="inlineStr"><is><t>'+v+'</t></is></c>').join('')+'</row>'
 const xlsx=zipSync({'xl/worksheets/sheet1.xml':strToU8('<sheetData>'+row(['日期','收支','说明','金额'])+row(['2026-12-29','收入','兼职','650'])+'</sheetData>')})
 const zip=zipSync({'a.docx':word,'a.xlsx':xlsx,'a.txt':strToU8('奶茶 13'),'a.html':strToU8('<p>地铁 3</p>'),'a.pdf':makePDF('Lunch 25.50'),'a.bmp':strToU8('unsupported')})
 const file=path.join(root,'账单.zip')
 fs.writeFileSync(file,zip)
 const {rows,issues}=await I.ingest({files:[file],now})
 a.deepEqual(rows.map(r=>r.amount),['19.90','650','13','3','25.50'],JSON.stringify({rows,issues}))
 a.equal(rows[1].kind,'in');a.equal(issues.length,1);a.match(issues[0],/不支持/)
 await a.rejects(I.pdf(makePDF('')),/文字层/)
 a.throws(()=>I.unzip(Buffer.from(zip),{bytes:1,files:1}),/解压超过/)
})
test('公开链接拒绝内网和非 HTTPS，禁用外部脚本',async()=>{
 await a.rejects(I.link('http://example.org/'))
 await a.rejects(I.link('https://127.0.0.1/'))
 a.equal(I.html('<script>恶意 300</script><p>午饭 22</p>').trim(),'午饭 22')
})
test('登录强度、加密落盘、独立码、恢复码、账户隔离及过期',async()=>{
 let clock=Date.now()
 const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()}
 const c=new Accounts(root,safe,()=>clock),stop=async()=>{}
 const user={name:'用户甲',password:'Sun!09Zip_LunchCase',remember:true,days:1}
 const act=(op,arg)=>c.dispatch(op,arg,c.generation,null,stop)
 await a.rejects(act('register',{...user,password:'abc12345'}))
 await act('register',user)
 const file=c.file(),v=new Vault(c),book=add(L.blank(),{...sample,note:'流水明文检查'})
 v.write('book',book);a.deepEqual(v.read('book'),book);v.close()
 a.equal(fs.readFileSync(file).includes('流水明文检查'),false)
 const pin=L.setGuard(book,{verify:'pin',pin:'230891'})
 await a.rejects(L.verify(c,pin,{proof:'123456'},'edit'));await L.verify(c,pin,{proof:'230891'},'edit')
 await a.rejects(L.verify(c,book,{proof:'wrong'},'edit'));await L.verify(c,book,{proof:user.password},'edit')
 const repeat=L.setGuard(book,{verify:'repeat'})
 await a.rejects(L.verify(c,repeat,{proof:'12',amount:'12.01'},'edit'));await L.verify(c,repeat,{proof:'12.0',amount:'12'},'edit')
 const code=(await act('recoveryCode',user)).code
 c.saveForReopen();await act('logout');a.ok(await c.restoreOnOpen())
 await act('register',{...user,name:'用户乙'})
 a.notEqual(file,c.file());const other=new Vault(c);a.equal(other.read('book'),undefined);other.close()
 clock+=86400001;a.ok(c.expired());await c.expire(stop)
 const reset={name:user.name,code,password:'Another-42!Leaf-Box'}
 await act('resetPassword',reset);await a.rejects(act('resetPassword',reset));await act('login',reset)
 const restored=new Vault(c);a.deepEqual(restored.read('book'),book);restored.close()
 await act('logout');c.db.close()
})
test('定期总结与提醒去重',()=>{
 const book=L.blank(),due=L.due(book,now)
 a.ok(due.reminder);a.deepEqual(due.span,['2026-12-21T00:00','2026-12-27T23:59'])
 book.ack=now.slice(0,10);book.reports.push(L.prepareReport(book,due.span,'out',true))
 a.deepEqual(L.due(book,now),{reminder:false,span:null})
 a.equal(L.due(book,'2026-12-30T22:00').reminder,true)
})
test('AI 仅发送选中统计，失败可回退',async()=>{
 const book=add(L.blank(),{...sample,note:'私人名称_ABCD'},income)
 const rep=L.prepareReport(book,B.period('month',now),'out')
 const clients=require('../lib/assist-clients.cjs'),original=clients.request
 let prompt
 try{
  clients.request=async(id,p)=>{prompt=p;return {text:'{"summary":"分析成功"}'}}
  const result=await L.analyze(rep,'codex',AbortSignal.timeout(1000))
  a.equal(result.ai,'分析成功');a.ok(!prompt.includes('私人名称_ABCD'));a.ok(!prompt.includes('工资'))
  clients.request=async()=>{throw Error('额度不足')}
  const fallback=await L.analyze(rep,'gpt-api',AbortSignal.timeout(1000))
  a.match(fallback.missing.join(),/额度不足/);a.equal(fallback.summary,rep.summary)
 }finally{clients.request=original}
})
