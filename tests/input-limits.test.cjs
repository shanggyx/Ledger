'use strict'
const {test}=require('node:test'),a=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),{Readable}=require('node:stream')
const {zipSync}=require('fflate')
const I=require('../ui/input-limits.js'),reader=require('../lib/import.cjs'),B=require('../ui/core.js'),R=require('../ui/report.js')
const {MB,defaults}=I
const dir=fs.mkdtempSync('F:/UserData/Ledger/QA/limits-')
const textFile=(name,s)=>{const f=path.join(dir,name);fs.writeFileSync(f,s);return f}
test('聊天框按 Unicode 字符计数，接受上限，不对超长内容做截断',()=>{
 a.equal(I.length('甲\n🧾12元'),6)
 a.deepEqual(I.get({}),defaults)
 for(const chars of [100000,500000]){
  const caps=I.get({inputCaps:{...defaults,chars}})
  const text='账'.repeat(chars-2)+'\n🧾'
  a.equal(I.assertText(text,caps),text)
  a.throws(()=>I.assertText(text+'笔',caps),/聊天框最多/)
 }
})
test('账户设置拒绝错误数值、超上限及单件大于总量',()=>{
 for(const [key,[,,max]] of Object.entries(I.fields)){
  for(const v of [0,1.1,NaN,'1',null,max+1])a.throws(()=>I.validate({...defaults,[key]:v}))
 }
 a.throws(()=>I.validate({...defaults,total:1}),/单文件大小/)
 a.deepEqual(I.validate(defaults),defaults)
})
test('文件和链接共用数量额度，换行、首尾空白与大小写一致',async()=>{
 const input='午饭 8\r\n HTTPS://example.org/t.txt \r\nhttp://example.org/f\n地铁 5'
 a.equal(I.usage(input,[{size:MB}]).count,3)
 a.equal(I.split(input).manual,'午饭 8\n地铁 5')
 a.throws(()=>I.assertBatch(input,[{size:5}],{...defaults,count:2}),/合计最多/)
 await a.rejects(reader.ingest({input,files:['unused'],caps:{...defaults,count:2}}),/合计最多/)
 await a.rejects(reader.ingest({input:'字'.repeat(100001)}),/聊天框/)
 const fifty=Array(50).fill({size:1})
 a.equal(I.assertBatch('',fifty,{...defaults,count:50}).count,50)
 a.throws(()=>I.assertBatch('',[...fifty,{size:1}],{...defaults,count:50}),/合计最多/)
})
test('单件、单批文件临界值和实际流量按字节控制',async()=>{
 const meter=reader.byteMeter({...defaults,single:1,total:2})
 const stream=n=>Readable.from([Buffer.alloc(n)])
 const part=await meter.collect(stream(MB),MB)
 a.equal(part.length,MB)
 await a.rejects(meter.collect(stream(1),MB+1),/单文件上限/)
 a.equal(meter.used,MB)
 a.equal((await meter.collect(Readable.from([Buffer.alloc(MB-1),Buffer.alloc(1)]))).length,MB)
 await a.rejects(meter.collect(stream(1)),/合计超过/)
 a.equal(meter.used,2*MB)
 const noSize=reader.byteMeter({...defaults,single:1,total:3})
 await a.rejects(noSize.collect(Readable.from([Buffer.alloc(MB),Buffer.alloc(1)])),/单文件上限/)
 await a.rejects(noSize.collect(stream(10),12),/发生变化/)
 a.equal(noSize.used,MB+10)
 const largest={...defaults,count:50,single:50,total:128}
 const files=[50,50,28].map(n=>({size:n*MB}))
 a.equal(I.assertBatch('',files,largest).bytes,128*MB)
 a.throws(()=>I.assertBatch('',[...files,{size:1}],largest),/合计超过/)
 a.throws(()=>I.assertBatch('',[{size:50*MB+1}],largest),/单文件上限/)
})
test('本地文件与无长度响应、虚报长度的公开链接共同计入单批额度',async t=>{
 const caps={...defaults,single:1,total:1}
 const dns=require('node:dns/promises'),https=require('node:https'),{EventEmitter}=require('node:events')
 t.mock.method(dns,'lookup',async()=>({address:'93.184.216.34',family:4}))
 t.mock.method(https,'get',(u,options,cb)=>{
  const chunks=[Buffer.from('晚餐 7'),Buffer.alloc(4,32)]
  const res=Readable.from(chunks)
  res.headers=u.pathname==='/f.txt'?{'content-length':'1'}:{}
  res.statusCode=200
  queueMicrotask(()=>cb(res))
  return new EventEmitter()
 })
 const f=textFile('first.txt',Buffer.concat([Buffer.from('午饭 1'),Buffer.alloc(MB-Buffer.byteLength('午饭 1')-10,32)]))
 const res=await reader.ingest({input:'https://example.org/b.txt',files:[f],caps})
 a.equal(res.rows.length,1)
 a.match(res.issues[0],/合计超过/)
 a.ok(res.bytes<=MB)
 const mismatch=await reader.ingest({input:'https://example.org/f.txt',caps})
 a.equal(mismatch.rows.length,0);a.match(mismatch.issues[0],/发生变化/)
 const over=await reader.ingest({files:[textFile('tooBig.txt',Buffer.alloc(MB+1))],caps})
 a.match(over.issues[0],/单文件上限/);a.equal(over.bytes,0)
})
test('解压条目、单项大小和累计体积限制覆盖多个文档',async()=>{
 const zip=(name,files)=>textFile(name,zipSync(files))
 const raw=Buffer.from('早饭 7')
 const first=zip('A.zip',{'a.txt':raw}),second=zip('B.zip',{'b.txt':raw})
 const r=await reader.ingest({files:[first,second],caps:{...defaults,members:1}})
 a.equal(r.rows.length,1);a.match(r.issues[0],/解压超过本批条目/)
 const file=zip('C.zip',{'test.txt':Buffer.alloc(MB+1,32)})
 const expanded=await reader.ingest({files:[file],caps:{...defaults,expanded:1}})
 a.match(expanded.issues[0],/解压超过本批总量/)
 const large=await reader.ingest({files:[file],caps:{...defaults,single:1}})
 a.match(large.issues[0],/解压超过单条目/)
})
test('终端导入接受十万字符和超过 2,000 笔的短流水',async()=>{
 const line='午餐'+'甲'.repeat(44)+' 12\n'
 a.equal(line.length,50)
 const ok=await reader.ingest({input:line.repeat(2000)})
 a.equal(ok.rows.length,2000);a.equal(ok.issues.length,0)
 const over=await reader.ingest({input:'早饭 7\n'.repeat(2001)})
 a.equal(over.rows.length,2001);a.equal(over.issues.length,0)
 const large=await reader.ingest({input:' '.repeat(499996)+'午餐 2',caps:{...defaults,chars:500000}})
 a.equal(large.rows[0].amount,'2')
 const bad=await reader.ingest({input:'、'.repeat(500000),caps:{...defaults,chars:500000}})
 a.equal(bad.rows.length,1);a.equal(bad.rows[0].selected,false)
 a.ok(bad.rows[0].blocked&&bad.rows[0].noModel);a.match(bad.rows[0].why[0],/按笔拆行/)
})
test('实时按秒滚动，跨日跨年恰含 300 秒，排除未来与恰好过期的记录',()=>{
 const now='2027-01-01T00:02',span=B.period('live',now)
 a.deepEqual(span,['2026-12-31T23:57:00',now+':00'])
 const precise=B.period('live',now+':24')
 a.equal(new Date(precise[1])-new Date(precise[0]),300000)
 for(const [at,second,value] of [['2026-12-31T23:57',24,false],['2026-12-31T23:57',25,true],[now,24,true],[now,25,false]]){
  a.equal(B.inside({at,second},precise),value)
 }
 a.equal(B.liveChange([{at:'2026-12-31T23:57',second:25}],now+':24'),+new Date(now+':25'))
 a.equal(require('../lib/parse.cjs').parse('2026-12-31 23:58:57 地铁 4')[0].second,57)
 const rows=Array.from({length:7},(_,i)=>({at:B.stamp(new Date(+new Date(now)+(i-5)*60000)),amount:100,kind:'out',label:'正餐',note:'早饭'}))
 const rep=B.report(rows,span,'out',now)
 a.equal(rep.list.length,5);a.equal(rep.sections[0].total,500)
 a.equal(rep.sections[0].trend.length,5);a.equal(rep.list.at(-1).at,now)
 a.match(R.markup(rep),/23:58/)
 const next=B.report(rows,B.period('live','2027-01-01T00:03'),'out',now)
 a.equal(next.list.length,5);a.equal(next.list[0].at,'2026-12-31T23:59')
 a.equal(B.period('hour',now)[0],'2027-01-01T00:00')
})
test('历史日志包含各安装版本，首项版本与安装包一致',()=>{
 const versions=require('../ui/releases.js'),pkg=require('../package.json')
 a.equal(versions[0].version,pkg.version)
 a.equal(new Set(versions.map(x=>x.version)).size,versions.length)
 for(const v of ['0.1.0','0.1.1','0.1.2','0.1.3','0.1.4','0.1.5','0.1.6','0.1.7','0.1.8','0.1.9','0.1.10','0.1.11','0.1.12','0.1.13','0.1.14','0.1.15','0.1.16','0.1.17'])a.ok(versions.some(x=>x.version===v&&x.title&&x.features.length))
 for(let i=1;i<versions.length;i++)a.ok(versions[i-1].version.localeCompare(versions[i].version,'en',{numeric:true})>0)
})
