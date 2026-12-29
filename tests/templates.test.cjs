'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {template,demo,example}=require('../lib/templates.cjs'),{ingest}=require('../lib/import.cjs')
const S=require('../ui/formats.js'),L=require('../lib/ledger.cjs'),B=require('../ui/core.js')
test('所有帮助示例仅用本机规则入账与总结，三种可复制文本和五种文件一致',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'templates-'))
 const check=({rows,issues})=>{
  assert.deepEqual(issues,[])
  assert.equal(rows.length,3)
  assert.ok(rows.every(r=>r.selected&&r.at==='2026-01-18T12:00'))
  assert.deepEqual(rows.map(x=>x.label),S.entries.map(x=>x.label))
  const book=L.apply(L.blank(),'add',{items:rows,revision:0}).next
  const span=B.period('day',rows[0].at)
  const spend=L.prepareReport(book,span,'out'),both=L.prepareReport(book,span,'both')
  assert.equal(spend.sections.length,1)
  assert.equal(spend.sections[0].total,3250)
  assert.deepEqual(both.sections.map(x=>x.total),[3250,800000])
  assert.equal(B.stats(book.rows).net,796750)
  assert.match(spend.summary,/32\.50/)
 }
 for(const [type,t] of Object.entries(S.types)){
  const live=demo(type)
  assert.deepEqual([live.count,live.expense,live.income,live.net],[3,3250,800000,796750])
  check(await ingest({input:example(type)}))
  for(const ext of t.extensions){
   const file=path.join(dir,'test.'+ext)
   fs.writeFileSync(file,template(ext))
   check(await ingest({files:[file]}))
  }
 }
 assert.throws(()=>template('other'));assert.throws(()=>example('constructor'))
})

test('导入说明和两个文件选择器共用格式清单，模板均可回读',()=>{
 const supported=['xlsx','csv','tsv','docx','doc','txt','md','log','html','htm','pdf','json','zip']
 assert.deepEqual(S.accept.split(',').sort(),supported.map(ext=>'.'+ext).sort())
 for(const ext of supported){
  assert.doesNotThrow(()=>S.checkFile('账单.2026.'+ext.toUpperCase()))
 }
 for(const spec of Object.values(S.types)){
  for(const ext of spec.extensions)assert.ok(supported.includes(ext))
 }
 assert.throws(()=>S.checkFile('账单.xls'),/XLSX/)
 assert.throws(()=>S.checkFile('扫描.JPEG'),/识别为文字/)
 assert.throws(()=>S.checkFile('明细.xlsx.exe'),/暂不支持/)
 assert.throws(()=>S.checkFile('无扩展名'),/暂不支持/)
})
