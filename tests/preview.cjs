const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const root='F:/UserData/Ledger',dir=path.join(root,'示例'),run=process.argv[2]
if(!/^Run\d+$/.test(run))throw Error('Choose a test run')
const views=[['home','整体概览','模拟数据 · 收支合计、聊天记账和最近流水'],['review','入账核对','逐笔调整时间、金额和分类，选择是否记住修正'],['list','流水明细','按时段、说明、分类或收支方向查找流水'],['budget','分类预算','每个大类、子类都能单独设置月度上限'],['over','超额提醒','同一笔支出触发的预算提醒会合并显示'],['report','收支报告','点右上方的交互报告，实际试用图表筛选'],['live','实时收支','滚动显示最近 5 分钟的收支'],['limits','输入限制','为当前账户设置文字、文件和解压上限'],['progress','更新校验','应用内检查与文件校验 · 安装前可以取消'],['installing','更新进度','增量安装留在主窗口，完成后自动重启'],['updates','更新日志','离线查看各版本新增功能和问题修复'],['logout','退出确认','取消后继续当前操作'],['login','账户登录','首次使用创建独立账户，示例数据不会写入正式账本']]
const links=['示例-支出报告.html','示例-收支与差额报告.html']
for(const file of links)assert.ok(fs.existsSync(path.join(dir,file)))
const src=f=>'data:image/png;base64,'+fs.readFileSync(f).toString('base64')
const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>拾账 Ledger · 界面预览</title>
<style>*{box-sizing:border-box}body{margin:0 auto;max-width:1370px;padding:20px 24px;font:14px/1.6 'Segoe UI','Microsoft YaHei UI',sans-serif;background:#fafaf9;color:#292928}header,nav{display:flex;align-items:center;gap:10px;flex-wrap:wrap}h1{font-size:21px;margin:0}span{color:#908d85}header img{width:34px}header div{flex:1}a,button{border:1px solid #e9e6df;color:#373734;border-radius:9px;text-decoration:none;padding:7px 12px;font:inherit;cursor:pointer;background:white}header a:last-child{color:white;background:#e85a27;border-color:#e85a27}nav{margin:16px 0 12px;gap:4px}button{background:transparent;border-color:transparent;color:#625e57}button:hover{background:#efeeeb}button[aria-pressed=true]{color:#c44916;background:#ffe9db;font-weight:600}figure{margin:0}figure img{width:100%;display:block;border-radius:13px;border:1px solid #e5e3df;box-shadow:0 6px 20px #26221508}figcaption{margin:10px;color:#686862;text-align:center}small{font-size:12px;color:#85837c}</style></head>
<body><header><img alt="" src="${src('ui/icon.png')}"><h1>拾账 <span>Ledger</span></h1><small>v${require('../package.json').version} · 实机预览</small><div></div><a href="${links[0]}">支出示例</a><a href="${links[1]}">打开交互收支报告 ↗</a></header>
<nav>${views.map(([,name],i)=>'<button aria-pressed="'+(i===0)+'">'+name+'</button>').join('')}</nav>
${views.map(([name,title,note],i)=>'<figure '+(i?'hidden':'')+'><img src="'+src(path.join(root,'QA',run,name+'.png'))+'" alt="'+title+'"><figcaption>'+note+' · 可用方向键切换</figcaption></figure>').join('')}
<script>let active=0;const buttons=[...document.querySelectorAll('button')],pages=[...document.querySelectorAll('figure')];function select(i){active=(i+buttons.length)%buttons.length;buttons.forEach((b,j)=>{b.setAttribute('aria-pressed',String(j===active));pages[j].hidden=j!==active})}buttons.forEach((b,i)=>b.onclick=()=>select(i));document.onkeydown=e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();select(active+(e.key==='ArrowRight'?1:-1))}}</script></body></html>`
fs.writeFileSync(path.join(dir,'拾账界面预览.html'),html)
assert.equal(html.match(/<figure /g).length,views.length)
new (require('node:vm').Script)(html.split('<script>')[1].split('</script>')[0])
console.log('Verified gallery, 12 views and both report links')
