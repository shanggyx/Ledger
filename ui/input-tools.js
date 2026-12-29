'use strict'
const numberLabel=n=>n.toLocaleString('zh-CN')
function dataSize(bytes){
 if(!bytes)return '0 MB'
 if(bytes<1024)return bytes+' B'
 if(bytes<InputLimits.MB)return +(bytes/1024).toFixed(1)+' KB'
 return +(bytes/InputLimits.MB).toFixed(2)+' MB'
}
function inputMeter(){
 const el=$('#meter')
 if(!el)return
 const limits=InputLimits.get(state.prefs)
 const u=InputLimits.usage(draft,files)
 const counts=numberLabel(u.chars)+' / '+numberLabel(limits.chars)+' 字符'
 const totals='附件与链接 '+u.count+' / '+limits.count+'　'+dataSize(u.bytes)+' / '+limits.total+' MB'
 const title='输入限制 · 单文件 '+limits.single+' MB，文件与链接共 '+limits.count+' 个，每批合计 '+limits.total+' MB。点击调整。'
 el.title=title;el.setAttribute('aria-label',title+' '+counts+' '+totals)
 $('#chatUsage').textContent=counts
 $('#fileUsage').textContent=totals+(u.links?' · '+u.links+' 个链接待下载':'')
 el.classList.toggle('near',u.chars>=limits.chars*.9||u.count>=limits.count*.9||u.bytes>=limits.total*InputLimits.MB*.9)
 const invalid=u.count>limits.count||u.chars>limits.chars||u.bytes>limits.total*InputLimits.MB||files.some(f=>f.size>limits.single*InputLimits.MB)
 $('.send').disabled=pending||invalid||!draft.trim()&&!files.length
 $('#composeIssue').textContent=invalid?'已超过当前上限，请减少输入或调整限制。':''
}
function updateDraft(area){
 const next=area.value,limits=InputLimits.get(state.prefs)
 try{InputLimits.assertText(next,limits)}
 catch(e){
  const cursor=area.selectionStart
  area.value=draft;area.setSelectionRange(Math.min(cursor,draft.length),Math.min(cursor,draft.length))
  toast(e.message+' 已保留原输入。');inputMeter();return
 }
 draft=next;inputMeter()
 clearTimeout(timer)
 timer=setTimeout(()=>flush().catch(error),500)
}
function validatePaste(area,e){
 const data=e.clipboardData
 if(data?.files?.length){e.preventDefault();attach(data.files);return}
 const text=data?.getData('text/plain')
 if(!text)return
 const limits=InputLimits.get(state.prefs)
 try{
  if(text.length>limits.chars*3)throw Error('聊天框最多 '+numberLabel(limits.chars)+' 个字符，请分批粘贴。')
  const combined=area.value.slice(0,area.selectionStart)+text.replace(/\r\n?/g,'\n')+area.value.slice(area.selectionEnd)
  InputLimits.assertText(combined,limits)
 }catch(err){e.preventDefault();toast(err.message+' 未粘贴，原输入已保留。')}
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
 <p class="sub">文件与独占一行的链接共用数量和大小额度，按实际字节计算。每批最多 ${numberLabel(InputLimits.rows)} 笔，每笔说明最长 180 字。聊天框的换行也占 1 个字符。</p>
 <h3>压缩文件与办公文档</h3><div class="cap-grid">${['members','expanded'].map(control).join('')}</div>
 <p class="sub">ZIP、DOCX、XLSX 共用解压额度。单个解压条目不超过 20 MB，也受单文件上限约束。ZIP 支持 3 层嵌套。1 MB 按 1,048,576 字节计算。</p>
 <div class="actions">${btn('saveCaps','保存输入限制','check','primary')}</div></section>`
}
async function saveInputCaps(){
 const values=Object.fromEntries(Object.keys(InputLimits.fields).map(k=>[k,Number(val('cap-'+k))]))
 const caps=InputLimits.validate(values)
 try{InputLimits.assertBatch(draft,files,caps)}catch(e){throw Error('当前草稿或附件超出新上限。请先处理后再保存。'+e.message)}
 await flush()
 await change('inputCaps',{caps},'输入限制已保存')
}
