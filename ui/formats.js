'use strict'
// Single source for the examples, downloadable files and offline self-check.
const LocalFormats=(()=>{
 const entries=[
  {at:'2026-01-18',kind:'out',note:'午餐',amount:'28.50',label:'正餐'},
  {at:'2026-01-18',kind:'out',note:'地铁',amount:'4',label:'公共交通'},
  {at:'2026-01-18',kind:'in',note:'工资',amount:'8000',label:'工资薪酬'}
 ]
 const text='2026-01-18\n午餐 28.50\n地铁 4\n收入 工资 8000'
 const table=[['日期','收支','说明','金额','分类'],...entries.map(x=>[x.at,x.kind==='in'?'收入':'支出',x.note,x.amount,x.label])]
 const csv=table.map(row=>row.join(',')).join('\n')
 const json='[\n'+entries.map(x=>'  '+JSON.stringify(x).replace(',"note"',',\n   "note"')).join(',\n')+'\n]'
 const types={
  text:{name:'聊天框和文档',example:text,extensions:['txt','docx']},
  sheet:{name:'表格',example:csv,extensions:['xlsx','csv']},
  json:{name:'JSON',example:json,extensions:['json']}
 }
 // Drive both file pickers and the in-app format list from one set of extensions.
 const files={
  sheet:{name:'Excel 与表格',icon:'sheet',ext:['xlsx','csv','tsv']},
  text:{name:'Word 与文本',icon:'file-text',ext:['docx','doc','txt','md','log','html','htm']},
  pdf:{name:'PDF 文档',icon:'file-type',ext:['pdf'],hint:'需有可选取的文字'},
  json:{name:'JSON 数据',icon:'braces',ext:['json'],hint:'记录数组'},
  zip:{name:'ZIP 压缩包',icon:'file-archive',ext:['zip'],hint:'可混合多种账单'}
 }
 const extensions=Object.values(files).flatMap(item=>item.ext)
 const accept=extensions.map(x=>'.'+x).join(',')
 function checkFile(name){
  const ext=/\.([^.]+)$/.exec(name)?.[1].toLowerCase()
  if(extensions.includes(ext))return
  const advice=ext==='xls'?'请用 Excel 另存为 XLSX。':/^(png|jpe?g|webp|bmp|gif|heic)$/.test(ext)?'图片请先识别为文字，再保存为 TXT。':'请按示例另存为 XLSX、DOCX 或 TXT。'
  throw Error('暂不支持「'+name+'」。'+advice)
 }
 return {entries,text,table,csv,json,types,files,accept,checkFile}
})()
if(typeof module!=='undefined')module.exports=LocalFormats
