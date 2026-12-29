'use strict'
const Report=(()=>{
 const B=typeof module==='undefined'?Book:require('./core.js')
 const esc=s=>String(s??'').replace(/[<>"'&]/g,c=>({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','&':'&amp;'})[c])
 const name={out:'支出',in:'收入',both:'收支与差额'}
 const palette=['#e96d39','#2ea980','#508ee7','#936edd','#db9d32','#cc6487','#52a7bb','#cf5754','#8a9099']
 const color=(g,i)=>B.groups.find(x=>x[0]===g)?.[2]||palette[i%palette.length]
 function section(s){
  let angle=0
  const legend=s.groups.map(([g,value],i)=>{
   const percent=s.total?value*100/s.total:0
   return '<button class="key" data-filter="'+s.kind+'|g|'+esc(g)+'"><i style="background:'+color(g,i)+'"></i><span>'+esc(g)+'</span><b>'+B.money(value)+'</b><small>'+(s.total?percent.toFixed(1)+'%':'—')+'</small></button>'
  }).join('')
  const stops=s.groups.map(([g,v],i)=>color(g,i)+' '+angle+'% '+(angle+=v*100/s.total)+'%').join(',')
  const top=Math.max(1,...s.trend.map(x=>x[1]))
  const bars=s.trend.map(([t,v])=>{
   const label=t==='?'?'时间未定':t.length===16?t.slice(-5):t.length===13?t.slice(-2)+' 时':t.length===10?t.slice(5):t
   return '<button class="barcol" data-filter="'+s.kind+'|t|'+t+'" title="'+(t==='?'?'时间未定':t.replace('T',' '))+' · '+B.money(v)+'"><span class="barvalue">'+B.money(v)+'</span><i style="height:'+Math.max(2,v/top*108)+'px"></i><small>'+label+'</small></button>'
  }).join('')
  return '<div class="rgrid '+s.kind+'"><section class="rbox"><h3>'+name[s.kind]+'构成</h3><div class="parts"><button class="ring" data-filter="'+s.kind+'|all|" aria-label="全部'+name[s.kind]+'" style="background:'+(s.total?'conic-gradient('+stops+')':'#eee')+'"><span><small>'+name[s.kind]+'合计</small><strong>'+B.money(s.total)+'</strong></span></button><div class="legend">'+(legend||'<p>暂无分类金额</p>')+'</div></div></section><section class="rbox"><h3>'+name[s.kind]+'趋势</h3><div class="rtrend">'+(bars||'暂无流水')+'</div><small>按有记录的时段显示 · 点击柱子查看明细</small></section></div>'
 }
 function markup(rep){
  const {list,sections,summary,ai,provider,missing}=rep
  const lengths=new Map(sections.map(s=>[s.kind,s.trend.find(([k])=>k!=='?')?.[0].length]))
  const timeKey=r=>{
   const size=lengths.get(r.kind)
   return size?B.Time.bucket(r,size):'?'
  }
  return '<article class="report"><section class="rbox intro"><h3>本期摘要</h3><p>'+esc(summary)+'</p>'+(ai?'<h3>AI 解读 · '+esc(provider)+'</h3><p>'+esc(ai)+'</p>':'')+missing.map(s=>'<div class="rnote">'+esc(s)+'</div>').join('')+'</section>'+sections.map(section).join('')+'<section class="rbox rtable"><div class="rhead"><h3>流水明细 <small class="rselection"></small></h3><button data-filter="">显示全部</button></div><div class="rrows">'+[...list].sort((a,b)=>b.at.localeCompare(a.at)).map(r=>'<div class="rrow" data-kind="'+r.kind+'" data-g="'+esc(r.kind==='in'?r.label:B.cat(r.label).group)+'" data-t="'+timeKey(r)+'" data-amount="'+r.amount+'"><small title="'+esc(r.timing?.basis)+'">'+esc(B.Time.format(r,false,rep.span[0].length===19))+(B.Time.rough(r)?' <em>约</em>':'')+'</small><span>'+esc(r.note)+'</span><small>'+esc(r.label)+'</small><b class="'+r.kind+'">'+(r.kind==='in'?'+':'−')+B.money(r.amount)+'</b></div>').join('')+'</div><small class="rcount">'+list.length+' 笔</small></section></article>'
 }
 function bind(root){
  const panel=root.querySelector('.report')
  if(!panel)return
  panel.onclick=e=>{
   const button=e.target.closest('[data-filter]')
   if(!button)return
   const [kind,key,value]=button.dataset.filter.split('|')
   let count=0,amount=0
   for(const row of panel.querySelectorAll('.rrow')){
    row.hidden=!!kind&&(row.dataset.kind!==kind||(key==='g'&&row.dataset.g!==value)||(key==='t'&&!row.dataset.t.startsWith(value)))
    if(!row.hidden){count++;amount+=Number(row.dataset.amount)}
   }
   for(const b of panel.querySelectorAll('[data-filter]'))b.classList.toggle('picked',b===button&&!!kind)
   panel.querySelector('.rselection').textContent=kind?((kind==='in'?'收入':'支出')+' · '+(value==='?'?'时间未定':value||'全部').replace('T',' ')):''
   panel.querySelector('.rcount').textContent=count+' 笔'+(kind?' · ¥'+(amount/100).toFixed(2):'')
   panel.querySelector('.rtable').scrollIntoView({block:'nearest',behavior:'instant'})
  }
 }
 function download(rep,css){
  const title='拾账 · '+name[rep.mode]+'报告'
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\';style-src \'unsafe-inline\';script-src \'unsafe-inline\';base-uri \'none\'"><title>'+title+'</title><style>*{box-sizing:border-box}body{max-width:1180px;margin:auto;padding:4%;background:#fafaf9;font:14px/1.6 Segoe UI,Microsoft YaHei UI,sans-serif;color:#292929}button{cursor:pointer;font:inherit;color:inherit;border:0;background:none}h3{margin:0}'+css+'</style><h1>'+title+'</h1><p>'+rep.span.map(t=>t.replace('T',' ')).join(' 至 ')+'</p>'+markup(rep)+'<script>('+bind.toString()+')(document)</script></html>'
 }
 function csv(rep){
  const field=s=>'"'+String(s).replace(/^[\s]*[=+@\-\t\r]/,x=>"'"+x).replaceAll('"','""')+'"'
  return '\uFEFF日期,收支,分类,说明,金额,时间依据\r\n'+rep.list.map(r=>[B.Time.csv(r,rep.span[0].length===19),name[r.kind],r.label,r.note,B.decimal(r.amount),r.timing?.basis||''].map(field).join(',')).join('\r\n')
 }
 return {markup,bind,download,csv,esc,name}
})()
if(typeof module!=='undefined')module.exports=Report
