'use strict'
const numberLabel=n=>n.toLocaleString('zh-CN')
function dataSize(bytes){
 if(!bytes)return '0 MB'
 if(bytes<1024)return bytes+' B'
 if(bytes<InputLimits.MB)return +(bytes/1024).toFixed(1)+' KB'
 return +(bytes/InputLimits.MB).toFixed(2)+' MB'
}
let draftEditor
const currentDraft=()=>draftEditor?draftEditor.read():draft
function releaseEditor(keep=true){
 if(!draftEditor)return
 if(keep)draft=draftEditor.read()
 draftEditor.destroy()
 draftEditor=null
}
function saveSoon(){
 clearTimeout(timer)
 timer=setTimeout(()=>{
  if(draftEditor?.composing)saveSoon()
  else flush().catch(error)
 },500)
}
function inputMeter(stats=draftEditor?.stats()){
 const el=$('#meter')
 if(!el||!stats)return
 const limits=InputLimits.get(state.prefs)
 const {chars,links,nonempty}=stats
 const bytes=files.reduce((sum,f)=>sum+f.size,0),count=files.length+links
 const counts=numberLabel(chars)+' / '+numberLabel(limits.chars)+' 字符'
 const totals='附件与链接 '+count+' / '+limits.count+'　'+dataSize(bytes)+' / '+limits.total+' MB'
 const title='每批最多 '+numberLabel(InputLimits.rows)+' 条候选流水，独立日期行不计入。单个附件 '+limits.single+' MB。点击调整输入限制。'
 if(el.title!==title)el.title=title
 const setText=(target,value)=>{if(target.textContent!==value)target.textContent=value}
 setText($('#chatUsage'),counts)
 setText($('#fileUsage'),totals+(links?' · '+links+' 个链接待下载':''))
 el.classList.toggle('near',chars>=limits.chars*.9||count>=limits.count*.9||bytes>=limits.total*InputLimits.MB*.9)
 const invalid=count>limits.count||chars>limits.chars||bytes>limits.total*InputLimits.MB||files.some(f=>f.size>limits.single*InputLimits.MB)
 const button=$('.send'),locked=pending||invalid||!nonempty&&!files.length
 if(button.disabled!==locked)button.disabled=locked
 setText($('#composeIssue'),invalid?'已超过当前上限，请减少输入或调整限制。':'')
}
function intakeSettings(){
 const limits=InputLimits.get(state.prefs)
 const control=key=>{
  const [name,def,max,unit]=InputLimits.fields[key]
  return `<label class="cap-field"><span>${name}</span><span class="cap-value"><input id="cap-${key}" type="number" min="1" max="${max}" step="1" value="${limits[key]}" required><span>${unit}</span></span><small>默认 ${numberLabel(def)} · 最高 ${numberLabel(max)}</small></label>`
 }
 return `<section class="card caps"><div class="cardhead"><h2 class="grow">输入限制</h2>${btn('defaultCaps','填入默认值','rotate-ccw','link')}</div>
 <p class="sub">仅对当前账户生效。更改后点击保存，已有草稿和附件不会被截断。</p>
 <div class="cap-grid">${['chars','count','single','total'].map(control).join('')}</div>
 <p class="sub">文件与独占一行的链接共用数量和大小额度，按实际字节计算。聊天框按字符计数，换行占 1 个字符。日期可以单独占行，下面的流水沿用该日期。所有来源合计最多 ${numberLabel(InputLimits.rows)} 条候选流水，每笔说明最长 180 字。</p>
 <h3>压缩文件与办公文档</h3><div class="cap-grid">${['members','expanded'].map(control).join('')}</div>
 <p class="sub">ZIP、DOCX、XLSX 共用解压额度。单个解压条目不超过 20 MB，也受单文件上限约束。ZIP 支持 3 层嵌套。1 MB 按 1,048,576 字节计算。</p>
 <div class="actions">${btn('saveCaps','保存输入限制','check','primary')}</div></section>`
}
async function saveInputCaps(){
 const values=Object.fromEntries(Object.keys(InputLimits.fields).map(k=>[k,Number(val('cap-'+k))]))
 const caps=InputLimits.validate(values)
 try{InputLimits.assertBatch(currentDraft(),files,caps)}catch(e){throw Error('当前草稿或附件超出新上限。请先处理后再保存。'+e.message)}
 await flush()
 await change('inputCaps',{caps},'输入限制已保存')
}
