'use strict'
// The renderer, main process and import worker must agree on every user limit.
const InputLimits=(()=>{
 const MB=1024*1024
 const fields=Object.freeze({
  chars:['聊天框字符数',100000,500000,'字符'],
  count:['文件与链接总数',20,50,'个'],
  single:['单文件大小',20,50,'MB'],
  total:['单批文件总量',64,128,'MB'],
  members:['解压条目数',150,150,'个'],
  expanded:['解压后总量',64,64,'MB']
 })
 const defaults=Object.freeze(Object.fromEntries(Object.entries(fields).map(([k,[,v]])=>[k,v])))
 // The shortest non-empty text candidate plus its separator takes two code points.
 // Even the largest allowed chat draft fits. Bound expansion across file inputs too.
 const rows=Math.ceil(fields.chars[2]/2)
 const rowError=()=>Error('本批超过 '+rows.toLocaleString('zh-CN')+' 条候选流水，请减少附件或拆分后导入')
 function validate(config){
  if(!config||typeof config!=='object'||Array.isArray(config))throw Error('请完整填写输入限制')
  const result={}
  for(const [key,[title,,max]] of Object.entries(fields)){
   const n=config[key]
   if(!Number.isSafeInteger(n)||n<1||n>max)throw Error(title+'须为 1 至 '+max.toLocaleString('zh-CN')+' 之间的整数')
   result[key]=n
  }
  if(result.single>result.total)throw Error('单文件大小不能超过单批文件总量')
  return result
 }
 function get(prefs){return prefs?.inputCaps===undefined?{...defaults}:validate(prefs.inputCaps)}
 // Count Unicode code points: a surrogate pair is never split or counted twice.
 function length(text){
  let chars=text.length
  if(/[\uD800-\uDBFF]/.test(text)){
   for(let i=0;i<text.length;i++)if(text.codePointAt(i)>65535){chars--;i++}
  }
  return chars
 }
 function assertText(text,limits){
  if(typeof text!=='string')throw Error('输入必须为文字')
  if(text.length>limits.chars*2||length(text)>limits.chars)throw Error('聊天框最多 '+limits.chars.toLocaleString('zh-CN')+' 个字符。请分批输入或调整上限。')
  return text
 }
 function split(text){
  const urls=[],lines=[]
  for(const line of text.split(/\r\n?|\n/)){
   const s=line.trim()
   if(/^https?:\/\//i.test(s))urls.push(s)
   else lines.push(line)
  }
  return {urls,manual:lines.join('\n').trim()}
 }
 function usage(text,files){
  const links=text.match(/^[^\S\r\n]*https?:\/\//gim)?.length||0
  return {chars:length(text),links,count:files.length+links,bytes:files.reduce((s,f)=>s+f.size,0)}
 }
 function assertCount(n,limits){
  if(!Number.isSafeInteger(n)||n<0||n>limits.count)throw Error('文件和链接合计最多 '+limits.count+' 个，请分批添加')
 }
 function assertSize(size,already,limits){
  if(!Number.isSafeInteger(size)||size<0)throw Error('无法确认文件大小')
  if(size>limits.single*MB)throw Error('单文件上限为 '+limits.single+' MB，请拆分文件')
  if(already+size>limits.total*MB)throw Error('文件与链接合计超过 '+limits.total+' MB，请分批导入')
 }
 function assertBatch(text,files,limits){
  assertText(text,limits)
  const status=usage(text,files)
  assertCount(status.count,limits)
  let n=0
  for(const file of files){assertSize(file.size,n,limits);n+=file.size}
  return status
 }
 return {fields,defaults,MB,rows,rowError,validate,get,length,assertText,assertCount,assertSize,assertBatch,split,usage}
})()
if(typeof module!=='undefined')module.exports=InputLimits
