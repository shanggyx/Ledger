'use strict'
const exampleGuides={
 text:`<p>每行一笔，写「说明 金额」。收入建议加「收入」，支出可加「支出」。单独一行写日期，下面几笔共用该日期。也可写「2026-01-18 12:30 午餐 28.50」。</p>
 <p>日期可以写成 2026-01-18、1月18日或 1.18。只写月日可在核对时调整起始年。也能写「昨天午餐 28」「上周三打车 32」「去年12月下旬 房租 800」。写明的时刻优先，例如「昨晚 20:10 买书 38」。</p>`,
 sheet:`<p>第一行放表头，每行一笔。说明和金额必填，建议填写日期。日期建议用 2026-01-18，可加 12:30。前后两笔同日时，空白日期可沿用这一天。否则会提示选择大致时间。</p>
 <p>「收支」可写支出或收入，省略时按说明判断。「分类」可选，使用拾账已有的小类名。未知分类由本机匹配，可手动修改。CSV 用英文逗号，TSV 用制表符。</p>`,
 json:`<p>推荐用数组，每条记录包含日期 at、说明 note 和金额 amount。日期写成 2026-01-18 或 2026-01-18T12:30。收支 kind 和分类 label 可选，out 表示支出，in 表示收入。</p>
 <p>也可使用中文字段「日期、说明、金额、收支、分类」。保存为 UTF-8 编码的 .json 文件，或直接粘贴这个数组。</p>`
}
async function showExamples(type='text'){
 const spec=LocalFormats.types[type]
 if(!spec)return
 const choose=Object.entries(LocalFormats.types).map(([key,x])=>[key,x.name])
 const example=spec.example
 const actions=spec.extensions.map(ext=>btn('template','下载 '+ext.toUpperCase(),'download','outline','data-id="'+ext+'"')).join('')
 dialog('本地记账格式与示例',`<div class="format-guide">
  <p>点击下方「本次用本机识别」，收支方向选「自动识别」。按 Enter 或点击箭头预览，确认后入账。以下均为虚构数据。</p>
  ${tabs(choose,type,'exampleType')}
  <div class="example-box"><pre>${E(example)}</pre><div class="flex">${btn('copyExample','复制示例','copy','link','data-id="'+type+'"')}<span class="grow"></span>${actions}</div></div>
  <p id="exampleNotice" class="sub green" role="status"></p>
  <div class="example-result" id="demoResult" role="status">正在本机试算…</div>
  <h3>内容怎么写</h3>${exampleGuides[type]}
  <h3>同一笔有多个价格怎么办</h3>
  <p>把算式写在项目后面，如「8.5 晚餐 0.9×2+3.6+3.6+0.9×2+138」。拾账会按 8 月 5 日的一笔晚餐计算，核对时显示 148.80 元。表格里的「金额」、手动填写和补问也可以直接输入算式。</p>
  <p>支持加减乘除及括号，先乘除后加减。普通文字中，单独的减号或斜杠容易和日期混淆，请写成「晚餐 =50-8」或「车费 60÷3」。金额必须非负且精确到分，算式不完整或与所写合计不符时请核实实付金额。</p>
  <h3>记不清时间怎么办</h3>
  <p>拾账会在本机参考日期行、学期、相邻记录和早午晚餐等线索。同名、同收支方向的账目有至少 4 天在同一时段且占比达到 80% 时，会建议这个时段。缺少日期时会问「大概是什么时候？」。可选刚刚、昨天、上周、某个月或上中下旬、年份和自定义范围。可以整组应用或跳过，点预览中的时间就能逐笔改。</p>
  <p>只记得日期可以不填几点。日、周、月和年预算都只计入时间完全落在本期内的支出。例如只记得某个月，就计入月预算和年预算。原有流水可在编辑时点「只记得大概」。</p>
  <p>用人民币元，金额 ≥ 0，整数最多 10 位，最多 2 位小数。负数、缺失金额、缺少说明、多个含糊数字或疑似重复时会提示并默认跳过。请在「查看未选」里修正后勾选。单笔说明最多 180 字，超过 4,096 字符的单条内容请先拆行。</p>
  <h3>可以导入哪些文件</h3>
  <p>文字类支持 TXT、Word（DOC、DOCX）、可选中文字的 PDF、MD、HTML 和日志。表格支持 CSV、TSV、XLSX。也支持 JSON 和这些文件组成的 ZIP。扫描件需先识别为文字。公开 HTTPS 直链各占一行，下载文件时需要联网。</p>
  <h3>如何只用本机生成总结</h3>
  <p>在「设置 → 模型服务」把「收支总结」设为「本机统计」并保存，记账分类也会使用本机规则。入账后打开「收支报告」，选对应的日期范围（示例是 2026 年 1 月 18 日），点击「生成总结」。默认只统计支出，可切换收入或收支与差额。</p>
 </div>`,btn('dismiss','关闭','','outline')+btn('models','模型设置','sliders-horizontal','outline')+btn('useLocal','本次用本机识别','','primary'),true)
 const box=$('#demoResult')
 try{
  const result=await send('exampleDemo',{type})
  if(box.isConnected)box.textContent='本地试算 · '+result.count+' 笔　支出 '+B.money(result.expense)+'　收入 '+B.money(result.income)+'　差额 '+B.money(result.net)+'　·　未入账'
 }catch(e){if(box.isConnected)box.textContent='试算失败，'+e.message}
}
async function exampleAction(action,id){
 if(action==='examples'||action==='exampleType')return showExamples(id||'text')
 if(action==='useLocal'){
  dismiss();localOnce=state.prefs.provider!=='local'&&!state.prefs.needsModelSave;focusEntry();intakeHint();return
 }
 const notice=$('#exampleNotice')
 if(action==='copyExample'){
  await send('exampleCopy',{type:id})
  notice.textContent='已复制示例，草稿保持不变。'
 }else{
  const saved=await send('exampleDownload',{ext:id})
  if(saved)notice.textContent='模板已保存到 '+saved
 }
}
