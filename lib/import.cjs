'use strict'
const fs=require('node:fs/promises'),path=require('node:path'),zlib=require('node:zlib')
const {parse,mark}=require('./parse.cjs')
const B=require('../ui/core.js')
const I=require('../ui/input-limits.js')
const cap=20*I.MB
// A failed or interrupted download still consumes its actual bytes.
function byteMeter(caps=I.defaults){
 const limits=I.validate(caps)
 let used=0
 return {
  check(size){I.assertSize(size,used,limits)},
  async collect(stream,expected){
   let n=0
   try{
    if(expected!=null)I.assertSize(expected,used,limits)
    const chunks=[]
    for await(const part of stream){
     I.assertSize(n+part.length,used-n,limits)
     used+=part.length;n+=part.length;chunks.push(part)
    }
    if(expected!=null&&n!==expected)throw Error('文件大小发生变化，请重新读取')
    return Buffer.concat(chunks,n)
   }finally{stream.destroy?.()}
  },
  get used(){return used}
 }
}
function decode(data){
 if(data[0]===255&&data[1]===254)return new TextDecoder('utf-16le').decode(data)
 try{return new TextDecoder('utf8',{fatal:true}).decode(data)}catch{return new TextDecoder('gb18030').decode(data)}
}
function xml(s){
 return s.replace(/<[^>]*>/g,'').replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,(_,x)=>x[0]==='#'?String.fromCodePoint(Math.min(0x10ffff,Number(x.slice(1).replace(/^x/,'0x'))||32)):({amp:'&',lt:'<',gt:'>',apos:"'",quot:'"',nbsp:' '})[x]||' ')
}
// Read visible Word text only. Paragraph/line breaks and table cell boundaries
// matter to the ledger parser. Ignore field instructions and tracked deletions.
function wordText(body){
 const {SaxesParser}=require('saxes')
 const parser=new SaxesParser(),tokens=[]
 let skip=0,writing=false,cell=0,run=0
 const append=text=>{if(text)tokens.push(text)}
 const tagName=tag=>tag.name.slice(tag.name.lastIndexOf(':')+1)
 parser.on('doctype',()=>{throw Error('Word 正文包含不支持的文档类型定义')})
 parser.on('opentag',tag=>{
  const name=tagName(tag)
  if(skip||name==='del'||name==='moveFrom'){skip++;return}
  if(name==='tc')cell++
  if(name==='r')run++
  if(name==='t')writing=true
  else if(name==='br'||name==='cr')append('\n')
  else if(name==='tab'&&run)append('\t')
 })
 parser.on('text',text=>{if(writing&&!skip)append(text)})
 parser.on('closetag',tag=>{
  if(skip){skip--;return}
  switch(tagName(tag)){
   case 'r':run--;break
   case 't':writing=false;break
   case 'p':append(cell?' ':'\n');break
   case 'tc':
    cell--
    if(tokens.at(-1)===' ')tokens.pop()
    append('\t');break
   case 'tr':
    if(tokens.at(-1)==='\t')tokens.pop()
    append('\n');break
  }
 })
 try{parser.write(body.toString('utf8')).close()}
 catch{throw Error('Word 正文格式异常，请用 Word 另存为 DOCX 后重试')}
 return tokens.join('')
}
function html(s){
 return xml(s.replace(/<(script|style|svg|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi,'').replace(/<\/?(?:p|br|div|li|tr|h[1-6])\b[^>]*>/gi,'\n').replace(/<\/t[dh]>/gi,'\t'))
}
// Read selected members directly in memory. No extracted path is ever opened.
function unzip(buf,budget,accept=()=>true){
 const pos=buf.lastIndexOf(Buffer.from([80,75,5,6]))
 if(pos<0||pos+22>buf.length)throw Error('压缩包损坏或格式不支持')
 const count=buf.readUInt16LE(pos+10)
 let p=buf.readUInt32LE(pos+16)
 if(count>1800||p>=buf.length)throw Error('压缩包目录过大或为 ZIP64')
 const map=new Map()
 for(let n=0;n<count;n++){
  if(buf.readUInt32LE(p)!==0x02014b50)throw Error('ZIP 目录损坏')
  const len=buf.readUInt16LE(p+28),name=decode(buf.subarray(p+46,p+46+len))
  const flags=buf.readUInt16LE(p+8),method=buf.readUInt16LE(p+10),size=buf.readUInt32LE(p+24),packed=buf.readUInt32LE(p+20),crc=buf.readUInt32LE(p+16),q=buf.readUInt32LE(p+42)
  p+=46+len+buf.readUInt16LE(p+30)+buf.readUInt16LE(p+32)
  if(name.endsWith('/')||!accept(name))continue
  if(flags&1)throw Error('ZIP 已加密，请先在本机解密')
  if(--budget.files<0)throw Error('解压超过本批条目上限，请减少文件数量')
  if(size>(budget.perFile??cap))throw Error('解压超过单条目上限 '+(budget.perFile??cap)/I.MB+' MB')
  if((budget.bytes-=size)<0)throw Error('解压超过本批总量上限，请分批导入')
  if(buf.readUInt32LE(q)!==0x04034b50||![0,8].includes(method))throw Error('ZIP 压缩方式不支持')
  const start=q+30+buf.readUInt16LE(q+26)+buf.readUInt16LE(q+28)
  const raw=buf.subarray(start,start+packed)
  const body=method===0?raw:zlib.inflateRawSync(raw,{maxOutputLength:size+1})
  if(body.length!==size||zlib.crc32(body)!==crc||map.has(name))throw Error('压缩包存在重名文件或校验失败')
  map.set(name,body)
 }
 return map
}
function sheets(map){
 const shared=Array.from((map.get('xl/sharedStrings.xml')?.toString()||'').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g),m=>xml(m[1]))
 const result=[]
 for(const [name,raw] of map)if(name.startsWith('xl/worksheets/')){
  const lines=[]
  for(const row of raw.toString().matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)){
   const fields=[]
   for(const [,attr,body] of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)){
    const ref=/\br="([A-Z]{1,3})\d+"/.exec(attr)
    const index=ref?[...ref[1]].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1:fields.length
    if(index>255)continue
    let v=/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1]??xml(body||'')
    if(/\bt="s"/.test(attr))v=shared[+v]??''
    else if(/日期|时间|date/i.test(lines[0]?.[index])&&+v>20000&&+v<100000)v=new Date(Math.round((v-25569)*86400000)).toISOString().slice(0,Number.isInteger(+v)?10:19)
    fields[index]=String(v).replace(/[\t\n"]/g,' ')
   }
   if(fields.length)lines.push(fields)
  }
  result.push([path.basename(name,'.xml')+'.tsv',lines.map(r=>r.join('\t')).join('\n')])
 }
 return result
}
async function pdf(data){
 const pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs')
 const task=pdfjs.getDocument({data:new Uint8Array(data),isEvalSupported:false,useSystemFonts:false,disableFontFace:true,cMapUrl:path.resolve(__dirname,'../node_modules/pdfjs-dist/cmaps').split(path.sep).join('/')+'/',standardFontDataUrl:path.resolve(__dirname,'../node_modules/pdfjs-dist/standard_fonts').split(path.sep).join('/')+'/',cMapPacked:true})
 try{
  const doc=await task.promise
  if(doc.numPages>150)throw Error('PDF 超过 150 页，请拆分')
  const lines=[]
  for(let n=1;n<=doc.numPages;n++){
   const page=await doc.getPage(n),content=await page.getTextContent()
   let line='',y
   for(const item of content.items){
    if(!item.str)continue
    const h=item.transform[5]
    if(y!=null&&Math.abs(y-h)>3){lines.push(line);line=''}
    line+=item.str;y=h
    if(item.hasEOL){lines.push(line);line=''}
   }
   if(line)lines.push(line)
   page.cleanup()
  }
  if(!lines.join('').trim())throw Error('PDF 无文字层，可能是扫描件，请先 OCR')
  return lines.join('\n')
 }catch(e){if(e.name==='PasswordException')throw Error('PDF 受密码保护，请先解密');throw e}
 finally{await task.destroy()}
}
async function link(s,meter=byteMeter()){
 const {publicIP}=require('./address.cjs')
 const https=require('node:https'),dns=require('node:dns/promises')
 const u=new URL(s)
 if(u.protocol!=='https:'||u.port||u.username||u.password||u.href.length>4096||!u.hostname.includes('.'))throw Error('只读取公开 HTTPS 链接，不支持登录或自定义端口')
 const {address}=await dns.lookup(u.hostname,{family:4})
 if(!publicIP(address))throw Error('不访问内网、代理保留地址或本机链接')
 return new Promise((resolve,reject)=>{
  const req=https.get(u,{agent:false,lookup:(host,o,cb)=>cb(null,o.all?[{address,family:4}]:address,4),signal:AbortSignal.timeout(12000),headers:{'Accept-Encoding':'identity'}},res=>{
   if(res.statusCode!==200){res.destroy();return reject(Error('链接返回 HTTP '+res.statusCode+'，请粘贴最终的公开链接'))}
   const header=res.headers['content-length']
   const expected=header==null?undefined:Number(header)
   meter.collect(res,expected).then(data=>{
    const type=String(res.headers['content-type']||'')
    const ext=type.includes('html')?'.html':type.includes('pdf')?'.pdf':path.extname(u.pathname)||'.txt'
    resolve([u.hostname+ext,data])
   }).catch(reject)
  })
  req.on('error',()=>reject(Error('链接读取失败，请检查网络、证书或访问权限')))
 })
}
async function ingest({input='',files=[],known=[],force='',now=B.stamp(),caps=I.defaults,organize=false}){
 const limits=I.validate(caps),meter=byteMeter(limits)
 I.assertText(input,limits)
 if(!Array.isArray(files)||files.some(f=>typeof f!=='string'))throw Error('文件列表无效')
 const {urls,manual}=I.split(input)
 I.assertCount(files.length+urls.length,limits)
 const memory=B.learned(known)
 const rows=[],issues=[],budget={bytes:limits.expanded*I.MB,files:limits.members,perFile:Math.min(limits.single,20)*I.MB}
 const warn=(source,e)=>issues.push(source+' · '+String(e.message||e).slice(0,200))
 const documents=[]
 let documentId=0
 function consume(source,s){
  if(organize){
   if(!s.trim())warn(source,Error('没有可读取的文字，扫描件请先识别文字'))
   else if(s.length>3000000)warn(source,Error('文字超过 300 万字符，请拆分'))
   else documents.push({source,text:s})
   return
  }
  const id=++documentId
  try{
   const more=parse(s,source,now,force,memory,I.rows-rows.length)
   if(!more.length)throw Error('未发现账单行')
   for(const row of more){
    if(row.missingDay)row.dateGroup=id+'-'+row.dateGroup
    rows.push(row)
   }
  }catch(e){warn(source,e)}
 }
 async function read(name,buf,level=0){
  const source=path.basename(name).slice(0,90),ext=path.extname(name).toLowerCase()
  try{
   if(level>3)throw Error('嵌套压缩超过 3 层')
   I.assertSize(buf.length,0,limits)
   if(ext==='.zip'){
    const parts=unzip(buf,budget,n=>!n.startsWith('__MACOSX/'))
    if(!parts.size)throw Error('压缩包为空')
    for(const [key,data] of parts)await read(key,data,level+1)
   }else if(ext==='.docx'){
    const body=unzip(buf,budget,n=>n==='word/document.xml').get('word/document.xml')
    if(!body)throw Error('Word 文档正文丢失或被加密')
    consume(source,wordText(body))
   }else if(ext==='.xlsx'){
    const list=sheets(unzip(buf,budget,n=>/^xl\/(?:sharedStrings|worksheets\/sheet\d+)\.xml$/.test(n)))
    if(!list.length)throw Error('没有可读工作表')
    for(const [key,s] of list)consume(source+' · '+key,s)
   }else if(ext==='.pdf')consume(source,await pdf(buf))
   else if(ext==='.doc'){
    const WordExtractor=require('word-extractor')
    consume(source,(await new WordExtractor().extract(buf)).getBody())
   }else if(['.html','.htm'].includes(ext))consume(source,html(decode(buf)))
   else if(['.txt','.md','.csv','.tsv','.json','.log'].includes(ext))consume(source,decode(buf))
   else throw Error('暂不支持这种格式，请另存为 TXT、CSV 或 DOCX')
  }catch(e){warn(source,e)}
 }
 if(manual)consume('手动输入',manual)
 for(const file of files){
  try{
   if(!path.isAbsolute(file)||file.startsWith('\\\\'))throw Error('仅支持本机文件')
   const handle=await fs.open(file,'r')
   try{
    const st=await handle.stat()
    if(!st.isFile())throw Error('请选择普通文件')
    meter.check(st.size)
    const data=await meter.collect(handle.createReadStream({autoClose:false}),st.size)
    await read(file,data)
   }finally{await handle.close()}
  }catch(e){warn(path.basename(file),e)}
 }
 for(const [i,s] of urls.entries()){
  try{const [name,data]=await link(s,meter);await read(name,data)}catch(e){warn('公开链接 '+(i+1),e)}
 }
 if(organize)return {documents,issues,bytes:meter.used}
 require('./dates.cjs').habits(rows,known)
 return {rows:mark(rows,known),issues,bytes:meter.used}
}
module.exports={ingest,unzip,decode,html,pdf,link,byteMeter,wordText}
const {parentPort,workerData}=require('node:worker_threads')
if(parentPort&&workerData?.job==='import')ingest(workerData).then(data=>{
 // On Windows the new worker file can be loaded by an older window just
 // before restart. Never let an old client save a range as its first day.
 if(!workerData.timeRanges&&data.rows.some(r=>r.missingDay||B.Time.rough(r)))
  return parentPort.postMessage({error:'时间识别已升级。请先保留未提交的内容，重开拾账后再导入。'})
 parentPort.postMessage({data})
},err=>parentPort.postMessage({error:err.message}))
