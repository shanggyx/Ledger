'use strict'
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const disk=fs.promises
const base='https://github.com/shanggyx/Ledger/releases/'
const hosts=new Set(['github.com','objects.githubusercontent.com','release-assets.githubusercontent.com','github-releases.githubusercontent.com'])
function allowed(url){
 try{
  const u=new URL(url)
  return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&hosts.has(u.hostname)
 }catch{return false}
}
const releaseVersion=/^(?:0|[1-9]\d{0,3})(?:\.(?:0|[1-9]\d{0,3})){2}$/
function asset(version,name){
 if(!releaseVersion.test(version)||!['runtime.sha256','Ledger-Setup-'+version+'-x64.exe','Ledger-Update-'+version+'-x64.exe'].includes(name))throw Error('版本或附件名不合法')
 return base+'download/v'+version+'/'+name
}
function cancelled(signal){if(signal?.aborted)throw Error('已取消更新')}
async function receive(fetch,url,{signal,timeout=24000,limit,expected,write}){
 if(typeof fetch!=='function'||!url.startsWith(base))throw Error('未能使用 GitHub 在线更新服务')
 cancelled(signal)
 const controller=new AbortController(),abort=()=>controller.abort()
 signal?.addEventListener('abort',abort,{once:true})
 let timed=false
 const timer=setTimeout(()=>{timed=true;abort()},timeout)
 const digest=crypto.createHash('sha256')
 let n=0
 try{
  const response=await fetch(url,{signal:controller.signal,cache:'no-store',credentials:'omit',redirect:'follow',referrerPolicy:'no-referrer'})
  if(response.status!==200||!response.body)throw Error('GitHub 返回 HTTP '+response.status+'，请稍后重试')
  if(response.url&&!allowed(response.url))throw Error('GitHub 更新文件的来源不符合要求')
  const length=response.headers.get('content-length')
  if(length!=null&&Number(length)>limit)throw Error('GitHub 更新文件超出大小限制')
  for await(const data of response.body){
   cancelled(signal)
   n+=data.byteLength
   if(n>limit)throw Error('GitHub 更新文件超出大小限制')
   digest.update(data);await write(data,n)
  }
  if(!n||expected&&n!==expected)throw Error('下载文件长度不符，请重试')
  return digest.digest('hex')
 }catch(e){
  cancelled(signal)
  if(timed)throw Error('连接 GitHub 超时，请检查网络后重试')
  if(e.code==='ENOSPC')throw Error('更新目录空间不足，请清理存储空间后重试')
  if(/^(?:GitHub|下载文件)/.test(e.message))throw e
  throw Error('无法连接 GitHub 或读取发布附件，请检查网络和代理后重试')
 }finally{
  clearTimeout(timer);signal?.removeEventListener('abort',abort);abort()
 }
}
async function textFile(fetch,url,limit,signal,hash,expected){
 const chunks=[]
 const actual=await receive(fetch,url,{limit,signal,expected,write:c=>chunks.push(c)})
 if(hash&&actual!==hash)throw Error('运行时清单校验失败，已停止更新')
 return Buffer.concat(chunks).toString('utf8')
}
const manifest=(fetch,signal)=>textFile(fetch,base+'latest/download/latest.json',32768,signal)
const runtime=(fetch,data,signal)=>textFile(fetch,asset(data.version,'runtime.sha256'),1024*1024,signal,data.runtime,data.runtimeBytes)
async function download(fetch,root,release,{signal,progress=()=>{}}={}){
 const {version,delta,hash,bytes}=release
 const name='Ledger-'+(delta?'Update':'Setup')+'-'+version+'-x64.exe'
 const url=asset(version,name)
 if(!Number.isSafeInteger(bytes)||bytes<1||bytes>(delta?64*1024*1024:1024**3))throw Error('更新包长度无效')
 const folder=path.join(root,'Temp','Downloads')
 await disk.mkdir(folder,{recursive:true})
 const real=fs.realpathSync.native(folder),parent=fs.realpathSync.native(root)
 if(!/^F:\\/i.test(real)||!real.toLowerCase().startsWith(parent.toLowerCase()+path.sep))throw Error('临时目录不在原 F 盘工作区')
 const st=await disk.statfs(real)
 if(st.bavail*st.bsize<bytes+128*1024**2)throw Error('F 盘更新空间不足，请清理后重试')
 const part=path.join(real,crypto.randomUUID()+'.part')
 const out=await disk.open(part,'wx',0o600)
 let closed=false,ok=false
 try{
  progress(0,bytes)
  const actual=await receive(fetch,url,{signal,limit:bytes,expected:bytes,timeout:delta?180000:1200000,write:async(data,n)=>{
   await out.writeFile(data);progress(n,bytes)
  }})
  await out.sync();await out.close();closed=true
  cancelled(signal)
  if(actual!==hash)throw Error('更新包完整性校验失败，已停止安装')
  ok=true;return part
 }finally{
  if(!closed)await out.close().catch(()=>{})
  if(!ok)await disk.unlink(part).catch(()=>{})
 }
}
module.exports={manifest,runtime,download,asset,receive,releaseVersion,allowed}
