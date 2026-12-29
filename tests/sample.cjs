const path=require('node:path'),fs=require('node:fs')
const B=require('../ui/core.js'),P=require('../lib/parse.cjs'),L=require('../lib/ledger.cjs'),R=require('../ui/report.js')
const root='F:/UserData/Ledger/示例'
fs.mkdirSync(root,{recursive:true})
const csv='日期,收支,说明,金额,分类\r\n'+[
 ['01 09:00','收入','工资','8500','工资薪酬'],['01 10:00','支出','月租','2100','房租'],
 ['03 08:20','支出','地铁','4','公共交通'],['03 12:20','支出','午饭','28','正餐'],
 ['05 15:00','支出','Cursor','145','AI 工具'],['05 17:40','支出','科研 API','60','科研 API'],
 ['07 15:10','支出',' GPU 服务器','320','算力与云服务'],['07 19:00','支出','晚餐','36','正餐'],
 ['12 09:30','支出','地铁','4','公共交通'],['12 14:00','支出','教材','72','书刊课程'],
 ['14 20:00','支出','水电','168','水电燃气'],['14 21:00','支出','话费','39','网络通信'],
 ['18 18:10','支出','生日礼物','99','礼物红包'],['18 20:50','支出','聚餐','165','聚会请客'],
 ['20 10:00','收入','项目兼职','850','兼职项目'],['20 21:30','支出','游戏','59','影音游戏'],
 ['23 20:00','支出','运动鞋','249','服饰鞋包'],['25 14:30','支出','买药','36.8','医疗药品'],
 ['28 15:30','支出','咖啡','18.5','咖啡茶饮'],['28 19:10','支出','打车','32.60','打车骑行']
].map(row=>'2026-12-'+row.join(',')).join('\r\n')
const rows=P.parse(csv,'示例.csv')
if(rows.some(r=>!r.selected)||rows.length!==20)throw Error('sample format')
const book=L.apply(L.blank(),'add',{items:rows,revision:0}).next
fs.writeFileSync(path.join(root,'模拟流水-2026-12.csv'),'\uFEFF'+csv)
const span=B.period('month','2026-12-01T01:00')
for(const mode of ['out','both']){
 const rep=B.report(book.rows,span,mode)
 const title='示例-'+R.name[mode]+'报告.html'
 const html=R.download(rep,fs.readFileSync('ui/report.css','utf8')).replace('<h1>拾账','<h1>拾账示例（模拟数据）')
 fs.writeFileSync(path.join(root,title),html)
}
console.log(B.stats(book.rows))
