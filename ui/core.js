'use strict'
const Book=(()=>{
 const Time=typeof module==='undefined'?LedgerTime:require('./time.js')
 const groups=[
 ['餐饮','utensils','#ec7546','正餐:吃饭 早餐 早饭 午饭 午餐 晚饭 晚餐 夜宵 面馆 火锅 餐厅 食堂 快餐 麦当劳 肯德基 小吃 饭店 烧烤 餐饮 麻辣烫 拉面 米饭 盒饭 盖饭 馄饨 饺子 煎饼 包子 鸡腿 粉面 食堂饭 卤肉饭|外卖:外卖 饿了么 美团外卖|咖啡茶饮:咖啡 奶茶 茶饮 咖啡店 瑞幸 星巴克 蜜雪 饮料|生鲜零食:超市 买菜 菜场 水果 零食 生鲜 牛奶 面包 蛋糕 酸奶 饼干 方便面'],
 ['居住','house','#8e78ce','房租:房租 租房 房贷|水电燃气:水费 电费 燃气 水电 煤气 暖气 热水 洗澡费|物业维修:物业 维修 家政|网络通信:宽带 流量包 话费 手机费'],
 ['出行','train-front','#488fe4','公共交通:公交 地铁 公交卡 交通卡 轻轨|打车骑行:打车 滴滴 网约车 出租车 单车 骑行|长途交通:高铁 火车票 机票 动车|用车:停车 加油 充电桩 洗车 油费 过路费'],
 ['学习科研','graduation-cap','#26a486','科研 API:科研api openaiapi api充值 api费用 api费 模型调用 token 硅基流动 deepseekapi api|AI 工具:chatgpt gptplus codex cursor claude gemini antigravity ai工具 copilot deepseek chatgptplus|算力与云服务:服务器 gpu 算力 autodl 云主机 云服务 阿里云 租卡|书刊课程:买书 课程 学费 书籍 书店 培训 教材 资料费|学术活动:论文 版面费 会议费 注册费 审稿'],
 ['购物','shopping-bag','#da9b34','服饰鞋包:衣服 服装 裤子 上衣 外套 鞋 袜 服饰 羽绒服|日用百货:纸巾 洗衣液 牙膏 日用 百货 家具|数码家电:电脑 键盘 显卡 显示器 耳机 家电 鼠标 手机壳|美妆护理:护肤 美妆 理发 洗发'],
 ['人情社交','gift','#d7698c','聚会请客:聚餐 请客 聚会 团建|礼物红包:礼物 红包 随礼 礼金 份子钱|家庭支持:孝敬 赡养 给爸 给妈'],
 ['休闲旅行','tent-tree','#4ca4b6','影音游戏:电影 游戏 蒸汽 steam 音乐 视频会员 演唱会|旅行住宿:旅游 旅行 酒店 民宿 景区 门票|运动爱好:健身 跑步 游泳 球馆 摄影'],
 ['医疗健康','heart-pulse','#d15d55','医疗药品:挂号 看病 医院 医疗 药房 买药 牙科 门诊|体检保健:体检 保健|保险:保险 医保'],
 ['其他支出','ellipsis','#93999e','服务费用:手续费 快递 运费 邮费|待分类:'],
 ['收入','wallet','#22916e','工资薪酬:工资 薪水 奖金 年终奖 发薪|兼职项目:兼职 稿费 外包 劳务|奖助补贴:奖学金 助学金 补贴 津贴|退款报销:退款 报销 返现 退费|其他收入:收入 收到 入账 收款 转入 利息']]
 const categories=groups.flatMap(([group,icon,color,spec],i)=>spec.split('|').map(s=>{
  const [label,words]=s.split(':')
  return {group,label,icon,color,kind:i===groups.length-1?'in':'out',words:words.split(' ').filter(Boolean)}
 }))
 const cat=label=>categories.find(c=>c.label===label)
 const norm=s=>String(s).normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu,'')
 function learned(rows){
  const index=new Map()
  for(const r of rows)if(r.learn){
   const key=r.kind+'|'+norm(r.note)
   if(!index.has(key))index.set(key,r)
  }
  return index
 }
 const scores=categories.map(c=>[c,c.words.map(w=>[w,w.length+(w.endsWith('api')?12:0)])])
 function classify(note,kind,rows=[]){
  const key=norm(note)
  kind=kind||(/工资|薪水|奖金|奖学金|补贴|报销|退款|退费|收入|收到|收款|入账|转入|返现|稿费|兼职/.test(key)&&!/支出|付给|发给|支付/.test(key)?'in':'out')
  const memory=rows instanceof Map?rows.get(kind+'|'+key):rows.find(r=>r.learn&&r.kind===kind&&norm(r.note)===key)
  if(memory)return {kind,label:memory.label,why:'沿用你的修正'}
  let score=0,best,tie=false
  for(const [c,words] of scores){
   if(c.kind!==kind)continue
   for(const [word,weight] of words){
    if(weight<score||!key.includes(word))continue
    if(weight>score){score=weight;best=c;tie=false}
    else if(best!==c)tie=true
   }
  }
  return {kind,label:best?.label||(kind==='in'?'其他收入':'待分类'),why:!best?'未识别分类，请核对':tie?'有多个可能分类，请核对':'关键词匹配'}
 }
 function cents(s){
  s=String(s??'').trim()
  if(!/^\d{1,10}(?:\.\d{1,2})?$/.test(s))throw Error('金额必须 ≥ 0，最多 10 位整数、2 位小数')
  const [a,b='']=s.split('.')
  return Number(a)*100+Number(b.padEnd(2,'0'))
 }
 const decimal=n=>(n/100).toFixed(2)
 const money=n=>(n<0?'−':'')+'¥'+decimal(Math.abs(n)).replace(/\B(?=(\d{3})+\.)/g,',')
 // Normalize the same formats shown on the ledger and history cards once per query.
 function amountMatcher(query){
  const raw=query.normalize('NFKC').trim().replace(/^−/,'-')
  const match=/^([+-]?)\s*¥?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{0,2})?)$/.exec(raw)
  if(!match)return ()=>false
  const kind=match[1]==='+'?'in':match[1]==='-'?'out':''
  const value=match[2].replaceAll(',','')
  return row=>(!kind||kind===row.kind)&&decimal(row.amount).includes(value)
 }
 const pad=n=>String(n).padStart(2,'0')
 const date=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())
 const stamp=(d=new Date())=>date(d)+'T'+pad(d.getHours())+':'+pad(d.getMinutes())
 const precise=(d=new Date())=>stamp(d)+':'+pad(d.getSeconds())
 const moment=r=>r.at+':'+pad(r.second??0)
 function valid(s){return typeof s==='string'&&/^(?:19|20|21)\d\d-\d\d-\d\dT\d\d:\d\d$/.test(s)&&stamp(new Date(s))===s}
 function shift(s,unit,n){
  const d=new Date(s)
  if(unit==='year'||unit==='month'){
   const wanted=d.getDate();d.setDate(1);d.setMonth(d.getMonth()+n*(unit==='year'?12:1))
   d.setDate(Math.min(wanted,new Date(d.getFullYear(),d.getMonth()+1,0).getDate()))
  }else if(unit==='hour')d.setHours(d.getHours()+n)
  else d.setDate(d.getDate()+n*(unit==='week'?7:1))
  return stamp(d)
 }
 function period(unit,at=unit==='live'?precise():stamp(),start,end){
  let a=at.slice(0,10),b=a
  if(unit==='live'){
   const until=new Date(at)
   return [precise(new Date(+until-300000)),precise(until)]
  }
  if(unit==='hour')return [at.slice(0,14)+'00',at.slice(0,14)+'59']
  if(unit==='week'){a=shift(at,'day',-((new Date(at).getDay()+6)%7)).slice(0,10);b=shift(a+'T12:00','day',6).slice(0,10)}
  if(unit==='month'){a=a.slice(0,7)+'-01';b=shift(shift(a+'T12:00','month',1),'day',-1).slice(0,10)}
  if(unit==='year'){a=a.slice(0,4)+'-01-01';b=b.slice(0,4)+'-12-31'}
  if(unit==='custom'){a=start;b=end}
  return [a+'T00:00',b+'T23:59']
 }
 const validEdge=t=>typeof t==='string'&&valid(t.slice(0,16))&&(t.length===16||/^:[0-5]\d$/.test(t.slice(16)))
 function range([a,b]){
  if(!validEdge(a)||!validEdge(b)||a.length!==b.length||a>b)throw Error('请选择有效的起止时间，结束不能早于开始')
 }
 // Rolling snapshots use (start, end] so a new entry is visible immediately.
 // Previously saved calendar periods use inclusive minute boundaries.
 function inside(r,[a,b]){
  if(Time.rough(r))return Time.contained(r,a,b)
  if(a.length===16)return r.at>=a&&r.at<=b
  const t=moment(r)
  return t>a&&t<=b
 }
 function liveChange(rows,at){
  const [start,end]=period('live',at)
  let next=Infinity
  for(const r of rows){
   if(Time.rough(r))continue
   const t=moment(r)
   if(t<=start)continue
   next=Math.min(next,+new Date(t)+(t<=end?300000:0))
  }
  return next
 }
 const sum=rows=>rows.reduce((n,r)=>n+r.amount,0)
 function stats(rows){
  const expense=sum(rows.filter(r=>r.kind==='out')),income=sum(rows.filter(r=>r.kind==='in'))
  if(!Number.isSafeInteger(expense)||!Number.isSafeInteger(income)||expense>9e14||income>9e14)throw Error('账本金额总计超出精确计算范围')
  return {expense,income,net:income-expense}
 }
 function by(rows,fn){
  const m=new Map()
  for(const r of rows){const k=fn(r);m.set(k,(m.get(k)??0)+r.amount)}
  return [...m].sort((a,b)=>b[1]-a[1])
 }
 const budgetUnits=Object.freeze({day:'日',week:'周',month:'月',year:'年'})
 // Keep pre-existing month limits in their original field, even for a book
 // that has never been opened with the other three calendar limits.
 function budgetLimits(book,unit){
  if(!Object.hasOwn(budgetUnits,unit))throw Error('未知预算周期')
  return (unit==='month'?book.limits:book.periodLimits?.[unit])||{}
 }
 function budgetUsage(rows,window){
  const span=typeof window==='string'?period('month',window+'-01T12:00'):window
  const amounts=new Map()
  for(const r of rows)if(r.kind==='out'&&inside(r,span)){
   amounts.set(r.label,(amounts.get(r.label)||0)+r.amount)
  }
  for(const {label,group,kind} of categories)if(kind==='out'&&amounts.has(label)){
   amounts.set(group,(amounts.get(group)||0)+amounts.get(label))
  }
  return amounts
 }
 function budgets(rows,limits,month){
  const amounts=budgetUsage(rows,month)
  return Object.entries(limits).map(([label,limit])=>({label,limit,used:amounts.get(label)||0,month}))
 }
 function currentOver(book,now=stamp(),units=Object.keys(budgetUnits)){
  const result=[]
  for(const unit of units){
   const limits=budgetLimits(book,unit)
   if(!Object.keys(limits).length)continue
   const amounts=budgetUsage(book.rows,period(unit,now))
   for(const [label,limit] of Object.entries(limits)){
    const used=amounts.get(label)||0
    if(used>limit)result.push({unit,label,limit,used})
   }
  }
  return result
 }
 // During review, changing one selected row updates only its own category,
 // parent and periods. Posted entries use the same keys, even for past years.
 function budgetTracker(limits={},periodLimits={}){
  const plans=Object.keys(budgetUnits).map(unit=>[unit,budgetLimits({limits,periodLimits},unit)]).filter(([,caps])=>Object.keys(caps).length)
  const buckets=new Map(),over=new Map(),weeks=new Map()
  function windowKey(unit,day,end){
   if(unit==='day')return day===end?'日预算 '+day:''
   if(unit==='week'){
    let range=weeks.get(day)
    if(!range){
     range=period('week',day+'T12:00').map(t=>t.slice(0,10))
     weeks.set(day,range)
    }
    return end<=range[1]?'周预算 '+range[0]+' 至 '+range[1]:''
   }
   if(unit==='year')return day.slice(0,4)===end.slice(0,4)?'年预算 '+day.slice(0,4):''
   const month=day.slice(0,7)
   return end.startsWith(month)?(plans.length===1?'':'月预算 ')+month:''
  }
  function spend(name,cap,amount,count,onlyTracked){
   let bucket=buckets.get(name)
   if(!bucket){
    if(onlyTracked)return
    buckets.set(name,bucket={used:0,changed:0})
   }
   bucket.used+=amount
   bucket.changed+=count
   if(bucket.changed>0&&bucket.used>cap)over.set(name,bucket.used-cap)
   else over.delete(name)
  }
  function add(r,amount,count,onlyTracked=false){
   if(!plans.length||r.kind!=='out'||r.amount===0)return
   const group=cat(r.label)?.group,day=Time.start(r),end=Time.end(r)
   for(const [unit,caps] of plans){
    const child=Object.hasOwn(caps,r.label),parent=group&&group!==r.label&&Object.hasOwn(caps,group)
    if(!child&&!parent)continue
    const key=windowKey(unit,day,end)
    if(!key)continue
    if(child)spend(key+' · '+r.label,caps[r.label],amount,count,onlyTracked)
    if(parent)spend(key+' · '+group,caps[group],amount,count,onlyTracked)
   }
  }
  function alerts(max=Infinity){
   const result=[]
   for(const [key,surplus] of over){
    result.push(key+' 超出 '+money(surplus))
    if(result.length>=max)break
   }
   return result
  }
  return {active:!!plans.length,add,alerts,get count(){return over.size}}
 }
 function warnings(rows,limits,changed,periodLimits){
  const tracker=budgetTracker(limits,periodLimits)
  if(!tracker.active)return []
  for(const r of changed)tracker.add(r,0,1)
  for(const r of rows)tracker.add(r,r.amount,0,true)
  return tracker.alerts()
 }
 function report(rows,span,mode,now=stamp()){
  range(span)
  if(!['out','in','both'].includes(mode))throw Error('报告类型无效')
  const list=rows.filter(r=>inside(r,span)&&(mode==='both'||r.kind===mode))
  const [a,b]=span
  const days=Math.round((new Date(b.slice(0,10)+'T12:00')-new Date(a.slice(0,10)+'T12:00'))/86400000)+1
  const short=new Date(b)-new Date(a)<60*60000
  const size=short?16:days===1?13:days<=31?10:days<=750?7:4
  const covered=new Set(list.filter(r=>!Time.broad(r)).map(r=>r.at.slice(0,10))).size
  const sections=(mode==='both'?['out','in']:[mode]).map(kind=>{
   const subset=list.filter(r=>r.kind===kind)
   return {kind,total:sum(subset),count:subset.length,groups:by(subset,r=>cat(r.label).group==='收入'?r.label:cat(r.label).group),detail:by(subset,r=>r.label),trend:by(subset,r=>Time.bucket(r,size)).sort(([a],[b])=>a==='?'?1:b==='?'?-1:a.localeCompare(b))}
  })
  const today=now.slice(0,10)
  const future=Math.max(0,Math.min(days,Math.round((new Date(b.slice(0,10)+'T12:00')-new Date(today+'T12:00'))/86400000)))
  const elapsedCovered=new Set(list.filter(r=>!Time.broad(r)&&r.at.slice(0,10)<=today).map(r=>r.at.slice(0,10))).size
  const gaps=days-future-elapsedCovered
  const missing=[]
  const undated=list.filter(Time.broad).length,rough=list.filter(Time.rough).length
  const partial=rows.filter(r=>(mode==='both'||r.kind===mode)&&Time.overlap(r,span)).length
  if(rough){
   const indefinite=sections.some(s=>s.trend.some(x=>x[0]==='?'))
   const note=undated?undated+' 笔只记到日期范围，金额已计入，未计入有流水的天数。':rough+' 笔没记具体时刻，金额已计入。'
   missing.push(note+(indefinite?'点击「时间未定」查看无法细分的流水。':''))
  }
  if(partial)missing.push('另有 '+partial+' 笔大致时间与本期重叠，无法确认发生在本期内，未计入合计。可扩大时间范围查看。')
  if(!list.length)missing.push('所选时段没有符合条件的记录，无法计算占比。请核对时间和收支范围。')
  else if(!short&&gaps>0)missing.push(gaps+(undated?' 天没有明确到日的流水，不能据此判断当天无消费。':' 天没有对应流水，可能未记账或没有交易。仅统计已入账金额。'))
  if(future)missing.push('区间包含 '+future+' 个未来日期，不计入缺失天数。')
  const unknown=list.filter(r=>r.label==='待分类').length
  if(unknown)missing.push(unknown+' 笔支出尚未分类，已计入其他支出。')
  for(const s of sections)if(s.count&&!s.total)missing.push((s.kind==='in'?'收入':'支出')+'合计为零，无法计算占比。')
  else if(!s.count&&mode==='both')missing.push('暂无'+(s.kind==='in'?'收入':'支出')+'记录，差额按已记录金额计算。')
  const summary=sections.map(s=>{
   const title=s.kind==='in'?'收入':'支出'
   if(!s.count)return '暂无'+title+'记录。'
   return title+s.count+' 笔，共 '+money(s.total)+'。'+(s.total?s.groups[0][0]+'占比最高，合计 '+money(s.groups[0][1])+'，占 '+(100*s.groups[0][1]/s.total).toFixed(1)+'%。':'')
  }).join('\n')+(mode==='both'?'\n收支差额 '+money(stats(list).net)+'。':'')
  return {span,mode,sections,summary,missing,covered,days,list}
 }
 function autoSpan(freq,now=stamp()){
  if(!['day','week','month'].includes(freq))return null
  return period(freq,shift(now,freq,-1))
 }
 return {Time,groups,categories,cat,norm,learned,classify,cents,decimal,money,amountMatcher,pad,date,stamp,precise,moment,liveChange,valid,shift,period,range,inside,sum,stats,by,budgetUnits,budgetLimits,currentOver,budgetTracker,budgetUsage,budgets,warnings,report,autoSpan}
})()
if(typeof module!=='undefined')module.exports=Book
