'use strict'
// Opening this guide must not navigate, change the draft, read files or call a model.
function openImport(){
 if(pending)throw Error('正在读取上一批账单，请稍后再添加文件')
 const caps=InputLimits.get(state.prefs)
 const used=InputLimits.usage(currentDraft(),files)
 const limit='文件与链接 '+used.count+' / '+caps.count+' 个　单个 '+caps.single+' MB　合计 '+dataSize(used.bytes)+' / '+caps.total+' MB'
 const kinds=Object.entries(LocalFormats.files).map(([id,item])=>{
  const lines=item.ext.length>4?[item.ext.slice(0,4),item.ext.slice(4)]:[item.ext]
  const detail=lines.map(items=>items.join(' · ').toUpperCase()).join('<br>')+(item.hint?' · '+item.hint:'')
  return btn('importType','<span><b>'+item.name+'</b><small>'+detail+'</small></span>',item.icon,'','data-id="'+id+'" aria-controls="importExample" aria-pressed="'+(id==='sheet')+'"')
 }).join('')
 const actions=`<div class="import-drop">
  ${icon('files')}<div class="grow"><b>拖放文件到这里，也可以多选</b><div class="sub">${limit}${used.links?' · 链接下载后计入大小':''}</div></div>
  <input type="file" id="importFiles" multiple hidden accept="${LocalFormats.accept}">
  ${btn('chooseFiles','选择文件','folder-open','primary')}
 </div>`
 dialog('导入账单',`<div class="import-guide">
  <p class="import-intro">文件会添加到记账框，保留已有文字和附件。格式不规则时，可在记账框点「AI 整理」。核对并确认后才会入账。</p>
  <div class="import-columns">
   <div class="import-kinds" role="group" aria-label="支持的账单格式">${kinds}</div>
   <section id="importExample" aria-live="polite"></section>
  </div>
 </div>`,actions,true)
 importType('sheet')
 const picker=$('#importFiles')
 const receive=list=>{
  if(!picker.isConnected||!dlg.open||!list?.length)return
  try{
   const added=addAttachments(list)
   if(!added)throw Error('这些文件已在记账框中，无需重复添加。')
   dismiss()
   // Keep unsaved form controls on the current page. The attachments are in
   // the same pending batch that will be shown on the next visit to 记一笔.
   if(pendingEdits())return toast('已添加 '+added+' 个附件。请先保存当前改动，再点「记一笔」核对。')
   focusEntry()
  }catch(e){error(e)}
 }
 picker.onchange=()=>{receive(picker.files);picker.value=''}
 const area=$('.import-drop')
 // The whole guide accepts a drop, including the format examples.
 const over=e=>{
  e.preventDefault()
  if(e.dataTransfer.types.includes('Files'))area.classList.add('dragging')
 }
 const leave=()=>area.classList.remove('dragging')
 const drop=e=>{e.preventDefault();leave();receive(e.dataTransfer.files)}
 // Scope all handlers to this render. A previous dialog may still have a
 // queued close event when another import guide opens.
 for(const node of dlg.children){
  node.ondragover=over
  node.ondragleave=e=>{if(!dlg.contains(e.relatedTarget))leave()}
  node.ondrop=drop
 }
}
function importType(id){
 const panel=$('#importExample')
 if(!panel||!Object.hasOwn(LocalFormats.files,id))return
 const caps=InputLimits.get(state.prefs)
 const [title,kind,hint]={
  sheet:['表格示例','sheet','首行写表头，每行一笔。说明和金额必填，建议填写日期。收支和分类可选。CSV 用英文逗号，TSV 用制表符。'],
  text:['文档示例','text','每行写一笔「说明 金额」，收入前加「收入」。日期可单独占一行，下面的记录沿用该日期。缺少日期时可在核对前补选。'],
  pdf:['PDF 正文示例','text','限 150 页以内、能选中文字的 PDF。每笔保留说明和金额。扫描件或图片请先识别为文字，受密码保护的文件请先解密。'],
  json:['JSON 示例','json','UTF-8 数组。note 和 amount 必填，kind 填 out（支出）或 in（收入）。'],
  zip:['压缩包示例',null,'把多份支持的账单放入未加密的 ZIP。最多嵌套 3 层。ZIP、DOCX 和 XLSX 共用本批解压额度，最多 '+caps.members+' 个条目、'+caps.expanded+' MB，单条目不超过 '+Math.min(20,caps.single)+' MB。']
 }[id]
 for(const el of $$('.import-kinds button'))el.setAttribute('aria-pressed',String(el.dataset.id===id))
 const spec=LocalFormats.types[kind]
 const copy=spec?btn('copyExample','复制示例','copy','link','data-id="'+kind+'"'):''
 let sample
 if(!spec){
  sample=`<div class="import-tree"><b>${icon('file-archive')}一月账单.zip</b>
   <span>${icon('sheet')}日常收支.xlsx</span><span>${icon('file-text')}出差记录.docx</span><span>${icon('file-type')}交通账单.pdf</span></div>`
 }else if(kind==='sheet'){
  const [cols,...rows]=LocalFormats.table
  sample=`<table aria-label="收支表格示例"><thead><tr>${cols.map(s=>'<th scope="col">'+E(s)+'</th>').join('')}</tr></thead>
   <tbody>${rows.map(row=>'<tr>'+row.map(s=>'<td>'+E(s)+'</td>').join('')+'</tr>').join('')}</tbody></table>`
 }else sample=`<pre>${E(spec.example)}</pre>`
 const templates=spec&&id!=='pdf'?spec.extensions.map(ext=>btn('template',ext.toUpperCase()+' 模板','download','outline','data-id="'+ext+'"')).join(''):''
 panel.dataset.format=id
 panel.innerHTML=`<div class="flex"><h3 class="grow">${title}</h3>${copy}</div>
  <div class="import-sample">${sample}</div><p>${hint}</p>
  ${spec?'<p>金额以元为单位，不能为负，最多两位小数。</p>':''}
  <div class="import-templates">${templates}<span id="exampleNotice" role="status" class="green"></span></div>`
 icons()
}
