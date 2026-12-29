'use strict'
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto')
const network=require('./online.cjs')
const restart=require('./restart.cjs')
const {promises:disk}=fs
const noop=()=>{}
function abortIf(signal){if(signal?.aborted)throw Error('已取消更新')}
async function sha(file,{signal,bytes}={}){
 abortIf(signal)
 const hash=crypto.createHash('sha256')
 let n=0
 try{
  for await(const chunk of fs.createReadStream(file,{highWaterMark:1024*1024,signal})){
   hash.update(chunk);n+=chunk.length;bytes?.(n)
  }
 }catch(e){abortIf(signal);throw e}
 return hash.digest('hex')
}
function newer(next,current){
 if(!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(next))return false
 const a=next.split('.').map(Number),b=current.split('.').map(Number)
 for(let i=0;i<3;i++)if(a[i]!==b[i])return a[i]>b[i]
 return false
}
async function compatible(root,data,exe,{signal,part=noop,runtimeText}={}){
 try{
  abortIf(signal)
  const manifest=path.join(root,'Builds',data.version,'runtime.sha256')
  if(!data.runtime||!runtimeText&&await sha(manifest,{signal})!==data.runtime)return false
  const dir=path.dirname(path.resolve(exe))
  const list=(runtimeText||await disk.readFile(manifest,'utf8')).trim().split(/\r?\n/)
  if(list.length<10||list.length>30000)return false
  let cursor=0,done=0,ok=true
  part(0,list.length+1)
  const launcher=async()=>{
   if(!(data.launchers||[data.launcher]).includes(await sha(exe,{signal})))ok=false
   part(++done,list.length+1)
  }
  async function lane(){
   while(ok&&cursor<list.length){
    abortIf(signal)
    const line=list[cursor++]
    if(!/^[0-9a-f]{64}  .+/.test(line)){ok=false;break}
    const file=path.resolve(dir,line.slice(66))
    if(!file.startsWith(dir+path.sep)||await sha(file,{signal})!==line.slice(0,64)){ok=false;break}
    part(++done,list.length+1)
   }
  }
  // Bound disk concurrency. Do not trust a previous check if any file changes.
  const results=await Promise.allSettled([launcher(),...Array.from({length:5},lane)])
  abortIf(signal)
  return ok&&done===list.length+1&&results.every(x=>x.status==='fulfilled')
 }catch(e){abortIf(signal);return false}
}
function verify(text,online=true){
 if(typeof text!=='string'||Buffer.byteLength(text)>32768)throw Error('更新清单大小异常')
 let envelope
 try{envelope=JSON.parse(text)}catch{throw Error('无法解析更新清单，请检查网络连接')}
 const {data,signature}=envelope||{}
 if(!data||typeof signature!=='string'||!crypto.verify('sha256',Buffer.from(JSON.stringify(data)),{key:fs.readFileSync(path.join(__dirname,'publisher.pem')),dsaEncoding:'ieee-p1363'},Buffer.from(signature,'base64')))throw Error('更新清单签名无效，已拒绝安装')
 const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
 const size=(x,max)=>Number.isSafeInteger(x)&&x>0&&x<=max
 if(typeof data.version!=='string'||!network.releaseVersion.test(data.version)||!hex(data.full))throw Error('无效的更新版本')
 if(online){
  if(data.product!=='io.github.shanggyx.Ledger'||!size(data.fullBytes,1024**3)||!hex(data.host))throw Error('更新清单的应用标识或文件信息无效')
  if(data.from&&(!network.releaseVersion.test(data.from)||!newer(data.version,data.from)||!size(data.deltaBytes,64*1024**2)||!size(data.runtimeBytes,1024**2)||!hex(data.delta)||!hex(data.runtime)||!Array.isArray(data.launchers)||!data.launchers.every(hex)))throw Error('无效的增量更新信息')
 }
 return data
}
// Only build and QA tooling can use the local manifest. All desktop checks pass
// a dedicated, credential-free Electron session fetcher and never fall back.
async function check(root,version,strict=false,exe=process.execPath,{signal,progress=noop,fetch}={}){
 abortIf(signal)
 progress(0,'正在检查更新',fetch?'正在请求 GitHub Releases 的最新版本':'正在检查构建清单')
 const file=path.join(root,'Builds','latest.json')
 if(!fetch&&!fs.existsSync(file)){
  if(strict)throw Error('未找到签名清单')
  return null
 }
 const text=fetch?await network.manifest(fetch,signal):await disk.readFile(file,'utf8')
 progress(3,'正在验证版本','核对发布者签名与应用标识')
 const data=verify(text,!!fetch)
 abortIf(signal)
 if(!newer(data.version,version)){progress(100,'已是最新版本','v'+version);return null}
 let last=-1
 const runtimeText=fetch&&data.from===version?await network.runtime(fetch,data,signal):undefined
 const delta=data.from===version&&await compatible(root,data,exe,{signal,runtimeText,part:(done,total)=>{
  const percent=5+Math.floor(done*93/total)
  if(last===percent)return
  last=percent
  progress(percent,'正在核对运行环境','已校验 '+done+' / '+total+' 个程序文件')
 }})
 abortIf(signal)
 const hash=delta?data.delta:data.full
 if(!/^[a-f0-9]{64}$/.test(hash))throw Error('更新清单不完整')
 progress(100,'可更新至 v'+data.version,delta?'可复用现有运行时':'需要完整安装包')
 return {version:data.version,delta,hash,host:data.host,bytes:delta?data.deltaBytes:data.fullBytes,online:!!fetch}
}
async function publishToCache(file,target,hash,signal){
 const dir=path.dirname(target)
 await disk.mkdir(dir,{recursive:true})
 const st=await disk.lstat(dir)
 if(!st.isDirectory()||st.isSymbolicLink())throw Error('更新存储位置不符合要求')
 if(fs.existsSync(target)){
  const saved=await disk.lstat(target)
  if(!saved.isFile()||saved.isSymbolicLink())throw Error('更新包存储位置不符合要求')
  if(await sha(target,{signal})===hash)return
 }
 // Only replace a corrupt cache after the newly downloaded copy is verified.
 const temp=path.join(dir,'.'+crypto.randomUUID()+'.part')
 try{
  await disk.copyFile(file,temp,fs.constants.COPYFILE_EXCL)
  if(await sha(temp,{signal})!==hash)throw Error('已保存的更新包校验失败，请重新获取')
  abortIf(signal)
  await disk.rename(temp,target)
 }catch(e){
  if(e.code==='ENOSPC')throw Error('更新包存储空间不足，请清理后重试')
  throw e
 }finally{await disk.unlink(temp).catch(()=>{})}
}
async function prepare(root,version,shown,{exe=process.execPath,mode='apply',progress=noop,signal,started=Date.now(),host,fetch}={}){
 root=fs.realpathSync.native(root)
 let last=-1
 const step=(percent,phase,detail)=>{
  abortIf(signal)
  if(last===percent)return
  last=percent;progress(percent,phase,detail)
 }
 if(shown?.online&&!fetch)throw Error('需要联网验证 GitHub 上的最新版本')
 const latest=await check(root,version,true,exe,{signal,fetch,progress:(n,title,detail)=>step(1+Math.floor(n*0.13),title,detail)})
 if(!latest||!shown||latest.hash!==shown.hash||latest.version!==shown.version||latest.delta!==shown.delta)throw Error('更新内容已改变，请重新检查')
 const {delta,hash}=latest,name='Ledger-'+(delta?'Update':'Setup')+'-'+latest.version+'-x64.exe'
 const format=n=>(n/1048576).toFixed(2)+' MB'
 const local=path.join(root,'Builds',latest.version,name)
 const target=delta?path.join(process.env.LOCALAPPDATA,'Ledger','Updates',name):local
 let part
 try{
  if(fetch){
   part=await network.download(fetch,root,latest,{signal,progress:(n,total)=>step(15+Math.floor(n*(delta?28:62)/total),'正在从 GitHub 下载'+(delta?'增量包':'完整包'),format(n)+' / '+format(total))})
  }else if(await sha(local,{signal})!==hash)throw Error('安装包完整性校验失败，请重新获取')
  step(delta?44:79,'正在复核安装包','核对文件长度和 SHA-256 校验值')
  await publishToCache(part||local,target,hash,signal)
 }finally{
  if(part)await disk.unlink(part).catch(()=>{})
 }
 step(delta?46:83,'正在准备安装','检查更新程序，保留原有账本和设置')
 const plan=await restart.stage({root,hash,delta,version:latest.version,mode:!delta&&mode==='apply'?'finish':mode,started,host})
 step(delta?47:85,'准备完成',delta?'即将在当前窗口安装增量更新':'应用将关闭，安装运行时后自动打开')
 return plan
}
module.exports={check,prepare,sha,newer,compatible,verify}
