'use strict'
const {zipSync}=require('fflate')
const format=require('../ui/formats.js')
const {parse,mark}=require('./parse.cjs')
const L=require('./ledger.cjs'),B=require('../ui/core.js')
const declared='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const base='http://schemas.openxmlformats.org/'
const ns=base+'officeDocument/2006/relationships'
const mime='application/vnd.openxmlformats-officedocument.'
const relationships=(type,target)=>declared+`<Relationships xmlns="${base}package/2006/relationships"><Relationship Id="rId1" Type="${ns}/${type}" Target="${target}"/></Relationships>`
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
function office(main,parts){
 const list={'_rels/.rels':Buffer.from(relationships('officeDocument',main))}
 let overrides=''
 for(const [file,[type,content]] of Object.entries(parts)){
  if(type)overrides+=`<Override PartName="/${file}" ContentType="${mime}${type}+xml"/>`
  list[file]=Buffer.from(content)
 }
 list['[Content_Types].xml']=Buffer.from(declared+`<Types xmlns="${base}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${overrides}</Types>`)
 return Buffer.from(zipSync(list))
}
function word(){
 const body=format.text.split('\n').map(s=>'<w:p><w:r><w:t>'+esc(s)+'</w:t></w:r></w:p>').join('')
 return office('word/document.xml',{
  'word/document.xml':['wordprocessingml.document.main',declared+`<w:document xmlns:w="${base}wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>`]
 })
}
function sheet(){
 const sheetNS=base+'spreadsheetml/2006/main'
 const rows=format.table.map((row,r)=>`<row r="${r+1}">`+row.map((s,c)=>{
  const ref=String.fromCharCode(65+c)+(r+1)
  return c===3&&r?`<c r="${ref}"><v>${s}</v></c>`:`<c r="${ref}" t="inlineStr"><is><t>${esc(s)}</t></is></c>`
 }).join('')+'</row>').join('')
 return office('xl/workbook.xml',{
  'xl/workbook.xml':['spreadsheetml.sheet.main',declared+`<workbook xmlns="${sheetNS}" xmlns:r="${ns}"><sheets><sheet name="账单" sheetId="1" r:id="rId1"/></sheets></workbook>`],
  'xl/_rels/workbook.xml.rels':[null,relationships('worksheet','worksheets/sheet1.xml')],
  'xl/worksheets/sheet1.xml':['spreadsheetml.worksheet',declared+`<worksheet xmlns="${sheetNS}"><cols><col min="1" max="5" width="18" customWidth="1"/></cols><sheetData>${rows}</sheetData></worksheet>`]
 })
}
function template(ext){
 switch(ext){
  case 'txt':return Buffer.from(format.text.replaceAll('\n','\r\n'))
  case 'csv':return Buffer.from('\ufeff'+format.csv.replaceAll('\n','\r\n'))
  case 'json':return Buffer.from(format.json)
  case 'docx':return word()
  case 'xlsx':return sheet()
  default:throw Error('请选择提供的模板格式')
 }
}
function example(type){
 if(!Object.hasOwn(format.types,type))throw Error('示例类型无效')
 return format.types[type].example
}
function demo(type){
 const rows=mark(parse(example(type)),[]).filter(r=>r.selected).map(row=>L.entry(row))
 const span=B.period('day',rows[0].at)
 const report=L.prepareReport({rows},span,'out')
 return {...B.stats(rows),count:rows.length,summary:report.summary}
}
module.exports={template,example,demo}
