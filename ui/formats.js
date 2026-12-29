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
 const json='[\n'+entries.map(x=>'  '+JSON.stringify(x)).join(',\n')+'\n]'
 const types={
  text:{name:'聊天框和文档',example:text,extensions:['txt','docx']},
  sheet:{name:'表格',example:csv,extensions:['xlsx','csv']},
  json:{name:'JSON',example:json,extensions:['json']}
 }
 return {entries,text,table,csv,json,types}
})()
if(typeof module!=='undefined')module.exports=LocalFormats
