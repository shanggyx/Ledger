'use strict'
const fs=require('node:fs'),disk=fs.promises,path=require('node:path')
const {DatabaseSync}=require('node:sqlite')
const {createHash,randomUUID}=require('node:crypto')
const {vaultPath}=require('./vault.cjs')

const week=7*86400000,cap=2
const marker='.ledger-workspace'
const real=p=>fs.realpathSync.native(p)
const same=(a,b)=>path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase()
const below=(dir,file)=>{
 const r=path.relative(dir,file)
 return !r||r!=='..'&&!r.startsWith('..'+path.sep)&&!path.isAbsolute(r)
}
const stat=p=>fs.lstatSync(p,{throwIfNoEntry:false})
const directory=p=>{const s=stat(p);return s?.isDirectory()&&!s.isSymbolicLink()}
const regular=p=>{const s=stat(p);return s?.isFile()&&!s.isSymbolicLink()}
const fileId=s=>s.dev+'-'+s.ino
function local(p){
 if(typeof p!=='string'||!/^[A-Z]:[\\/]/i.test(p)||/[\u0000-\u001f:*?"<>|]/.test(p.slice(2))||
    p.slice(3).split(/[\\/]/).some(name=>/[ .]$/.test(name)||/^(?:con|aux|nul|prn|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)))
  throw Error('请填写本地磁盘上的完整文件夹路径')
 const target=path.resolve(p)
 if(same(path.parse(target).root,target))throw Error('请选择一个专用文件夹，不能使用磁盘根目录')
 if(/^C:/i.test(target))throw Error('C 盘用于安装和更新，请选择数据盘上的文件夹')
 return target
}
function quota(moves,now){
 const recent=moves.filter(t=>t>now-week).sort((a,b)=>a-b)
 return {recent,remaining:Math.max(0,cap-recent.length),nextAt:recent.length>=cap?recent[0]+week:null}
}
function checkQuota(moves,now){
 const q=quota(moves,now)
 if(!q.remaining)throw Error('最近 7 天已成功迁移 2 次，下一次可在 '+new Date(q.nextAt).toLocaleString('zh-CN',{hour12:false})+' 后进行')
 return q
}
function validAnchor(row){
 const moves=JSON.parse(row.moves)
 if(!Array.isArray(moves)||moves.length>cap||!moves.every(Number.isSafeInteger)||!/^[a-f0-9-]{36}$/.test(row.identity))
  throw Error('存储位置记录损坏，已停止写入')
 return {...row,moves}
}
function validateActive(dir,identity){
 local(dir)
 if(!directory(dir)||!regular(path.join(dir,'ledger.sqlite'))||!regular(path.join(dir,marker))||
    fs.readFileSync(path.join(dir,marker),'utf8')!==identity)
  throw Error('未找到上次使用的完整工作区，请检查磁盘和原路径。不会创建空账本。')
 local(real(dir))
}
function inspectDatabase(file,read){
 if(!regular(file))throw Error('工作区缺少数据库文件，已中止迁移')
 const db=new DatabaseSync(file,{readOnly:true})
 try{
  db.exec('PRAGMA trusted_schema=OFF')
  if(db.prepare('PRAGMA quick_check').get()?.quick_check!=='ok')throw Error('数据库完整性检查未通过')
  return read?.(db)
 }finally{db.close()}
}
function validateDatabases(dir){
 const books=inspectDatabase(path.join(dir,'ledger.sqlite'),db=>db.prepare('SELECT vaults.file FROM accounts LEFT JOIN vaults USING(id)').all())
 if(!books.length)throw Error('工作区没有可迁移的账户')
 for(const {file} of books){
  inspectDatabase(vaultPath(dir,file),db=>{
   if(!db.prepare('SELECT 1 FROM marker LIMIT 1').get())throw Error('工作区账本标识无效')
   db.prepare('SELECT name FROM data LIMIT 1').get()
  })
 }
}
async function inventory(base,signal){
 const files=[],dirs=[]
 let bytes=0
 async function visit(dir,rel){
  const list=await disk.readdir(dir)
  for(const name of list.sort()){
   signal?.throwIfAborted()
   const file=path.join(dir,name),key=path.join(rel,name)
   const info=await disk.lstat(file,{bigint:true})
   if(info.isSymbolicLink()||!info.isFile()&&!info.isDirectory())throw Error('工作区含有链接或特殊文件，无法安全迁移')
   if(info.isDirectory()){dirs.push(key);await visit(file,key);continue}
   const size=Number(info.size)
   files.push({key,size,id:fileId(info),mtime:String(info.mtimeNs)})
   bytes+=size
  }
 }
 await visit(base,'')
 return {files,dirs,bytes}
}
function checkSpace(parent,bytes){
 const s=fs.statfsSync(parent)
 if(s.bavail*s.bsize<bytes+8*1024**2)throw Error('目标磁盘可用空间不足，已保留原工作区')
}
function checkTarget(root,from,input){
 const to=local(input)
 const parent=path.dirname(to)
 if(!directory(parent)&&!stat(parent)?.isSymbolicLink())throw Error('目标的上级文件夹不存在，请先选择一个已有目录')
 const physical=local(path.join(real(parent),path.basename(to))),source=real(from)
 if(!same(path.parse(physical).root,path.parse(to).root))throw Error('请选择数据盘上的真实文件夹')
 if(below(source,physical)||below(physical,source))throw Error('新旧工作区不能相同或互相包含')
 const base=real(root)
 if(below(physical,base)||['Profile','Temp','Logs','QA','Builds','Publisher','Reports'].some(name=>below(path.join(base,name),physical)))
  throw Error('请选择独立于应用缓存、报告和更新的文件夹')
 const existing=stat(to)
 if(existing&&(!directory(to)||!same(real(to),physical)||fs.readdirSync(to).length))throw Error('目标须为新文件夹或空文件夹，不能覆盖已有文件或使用链接')
 return {to,physical,existing:!!existing}
}
async function digest(file,signal){
 const hash=createHash('sha256')
 for await(const chunk of fs.createReadStream(file,{signal}))hash.update(chunk)
 return hash.digest('hex')
}
async function copyOne(file,dest,owned,signal,progress){
 const handle=await disk.open(dest,'wx')
 const hash=createHash('sha256')
 try{
  const id=fileId(await handle.stat({bigint:true}))
  owned.push({key:file.key,id})
  for await(const chunk of fs.createReadStream(file.source,{signal})){
   signal.throwIfAborted()
   hash.update(chunk)
   await handle.writeFile(chunk)
   progress(chunk.length)
  }
  await handle.sync()
 }finally{await handle.close()}
 file.hash=hash.digest('hex')
 if(await digest(dest,signal)!==file.hash)throw Error('目标文件校验未通过，原件已保留')
 owned.at(-1).hash=file.hash
}
// Only retire files observed during this transaction. Never recursively delete a
// directory or remove a new file that another program put there in the meantime.
async function retire(root,files,dirs,removeRoot){
 let complete=true
 for(const {key,id,hash} of files){
  try{
   const file=path.join(root,key)
   const st=await disk.lstat(file,{bigint:true})
   if(!below(root,file)||!same(real(file),file)||!st.isFile()||fileId(st)!==id||
      hash&&await digest(file)!==hash){complete=false;continue}
   await disk.unlink(file)
  }catch(error){if(error.code!=='ENOENT')complete=false}
 }
 for(const key of [...dirs].reverse()){
  const dir=path.join(root,key)
  try{if(!below(root,dir)||!same(real(dir),dir))throw Error();await disk.rmdir(dir)}catch{complete=false}
 }
 if(removeRoot&&complete){
  try{if(!same(real(root),root))throw Error();await disk.rmdir(root)}catch{complete=false}
 }
 return complete
}
// This small, fixed registry stays with the app's F: profile. The actual account
// database, every encrypted vault, drafts and all nested files move together.
class Workspace{
 constructor(root,now=Date.now){
  this.root=root;this.now=now;this.ticket=null;this.busy=false
  this.dir=path.join(root,'Workspace')
  const registry=path.join(root,'workspace-location.sqlite')
  this.required=path.join(root,'workspace-location.required')
  const existing=stat(registry)
  if(!existing&&stat(this.required))throw Error('找不到上次使用的存储位置记录，已停止写入')
  if(existing&&!regular(registry))throw Error('存储位置记录异常')
  this.db=new DatabaseSync(registry)
  try{
   this.db.exec('PRAGMA synchronous=FULL;PRAGMA trusted_schema=OFF;PRAGMA busy_timeout=3000;CREATE TABLE IF NOT EXISTS location(slot INTEGER PRIMARY KEY CHECK(slot=1),dir TEXT NOT NULL,identity TEXT NOT NULL,moves TEXT NOT NULL,notice TEXT NOT NULL)')
   const row=this.record()
   if(row){
    this.dir=row.dir;this.identity=row.identity
    validateActive(this.dir,this.identity)
   }else{
    if(stat(this.required))throw Error('存档位置记录不完整，未更换工作区')
    if(stat(this.dir)&&!directory(this.dir))throw Error('默认工作区不是独立文件夹')
    if(!stat(this.dir))fs.mkdirSync(this.dir)
    if(!regular(path.join(this.dir,'ledger.sqlite'))&&fs.readdirSync(this.dir).length)
     throw Error('默认账户库缺失，已停止创建新账本')
   }
  }catch(e){this.close();throw e}
 }
 record(){
  const row=this.db.prepare('SELECT * FROM location WHERE slot=1').get()
  return row?validAnchor(row):null
 }
 // Register an older installation only after Accounts has opened it successfully.
 attach(){
  if(this.identity){this.markRequired();return}
  if(!regular(path.join(this.dir,'ledger.sqlite')))throw Error('账户库未就绪')
  const file=path.join(this.dir,marker)
  const identity=regular(file)?fs.readFileSync(file,'utf8'):randomUUID()
  if(!stat(file))fs.writeFileSync(file,identity,{flag:'wx',flush:true})
  if(!/^[a-f0-9-]{36}$/.test(identity))throw Error('工作区标识无效')
  validateActive(this.dir,identity)
  this.db.prepare("INSERT INTO location VALUES(1,?,?,'[]','')").run(this.dir,identity)
  this.identity=identity
  this.markRequired()
 }
 markRequired(){
  if(!stat(this.required))fs.writeFileSync(this.required,'Ledger workspace registry v1',{flag:'wx',flush:true})
 }
 current(){
  const r=this.record()
  if(!r||r.dir!==this.dir||r.identity!==this.identity)throw Error('存档位置已变化，请重新打开拾账')
  return r
 }
 status(){
  const row=this.current()
  return {directory:row.dir,notice:row.notice,...quota(row.moves,this.now())}
 }
 async plan(input,owner){
  if(this.busy)throw Error('已有迁移任务')
  this.ticket=null
  const {remaining}=checkQuota(this.current().moves,this.now())
  validateActive(this.dir,this.identity)
  const target=checkTarget(this.root,this.dir,input)
  const {files,bytes}=await inventory(this.dir)
  checkSpace(path.dirname(target.physical),bytes)
  const plan={id:randomUUID(),from:this.dir,to:target.to,remaining,bytes,count:files.length}
  this.ticket={...plan,owner,physical:target.physical,expiry:this.now()+300000}
  return plan
 }
 commit(to,from){
  this.db.exec('BEGIN IMMEDIATE')
  try{
   const at=this.now()
   const {recent}=checkQuota(this.current().moves,at)
   this.db.prepare('UPDATE location SET dir=?,moves=?,notice=? WHERE slot=1')
    .run(to,JSON.stringify([...recent,at]),'已切换到新位置，旧目录清理尚未确认。请检查 '+from)
   this.db.exec('COMMIT')
  }catch(e){
   if(this.db.isTransaction)this.db.exec('ROLLBACK')
   throw e
  }
  this.dir=to
 }
 async move({id,owner,confirmed,pause,bind,progress=()=>{},signal=new AbortController().signal}){
  if(this.busy)throw Error('已有迁移任务')
  const ticket=this.ticket
  if(!confirmed||!ticket||ticket.id!==id||ticket.owner!==owner||this.now()>=ticket.expiry||ticket.from!==this.dir)
   throw Error('请先检查目标并确认迁移')
  this.ticket=null
  checkQuota(this.current().moves,this.now())
  const from=this.dir,source=real(from)
  validateActive(from,this.identity)
  const {to,physical,existing}=checkTarget(this.root,from,ticket.to)
  if(!same(physical,ticket.physical))throw Error('目标位置已变化，请重新选择文件夹')
  const files=[],dirs=[]
  let paused=false,created=false,attached=false,manifest
  this.busy=true
  const notify=(n,title,detail='',cancellable=true)=>{try{progress(n,title,detail,cancellable)}catch{}}
  try{
   try{
    notify(2,'准备迁移','正在关闭账本写入')
    signal.throwIfAborted()
    pause();paused=true
    validateDatabases(source)
    manifest=await inventory(source,signal)
    if(manifest.files.length!==ticket.count||ticket.bytes!==manifest.bytes)throw Error('工作区在确认后发生变化，请重新检查')
    checkSpace(path.dirname(physical),manifest.bytes)
    this.db.prepare('UPDATE location SET notice=? WHERE slot=1').run('上次迁移中断，仍使用原存档。目标目录可能含有未完成的副本。请检查 '+to)
    if(!existing){await disk.mkdir(physical);created=true}
    if(!same(real(physical),physical)||!directory(physical)||(await disk.readdir(physical)).length)throw Error('目标文件夹已变化')
    for(const name of manifest.dirs){
     signal.throwIfAborted()
     await disk.mkdir(path.join(physical,name));dirs.push(name)
    }
    let copied=0
    for(const [i,file] of manifest.files.entries()){
     signal.throwIfAborted()
     file.source=path.join(source,file.key)
     const dest=path.join(physical,file.key)
     if(!same(real(file.source),file.source)||!same(real(path.dirname(dest)),path.dirname(dest)))throw Error('迁移期间文件位置发生变化')
     const detail='共 '+manifest.files.length+' 个文件，正在处理第 '+(i+1)+' 个'
     await copyOne(file,dest,files,signal,n=>{
      copied+=n
      notify(5+Math.floor(65*copied/Math.max(1,manifest.bytes)),'复制并核对文件',detail)
     })
    }
    notify(72,'核验所有账户与账本','正在检查文件清单和数据库')
    const original=await inventory(source,signal),copiedTree=await inventory(physical,signal)
    if(original.files.length!==manifest.files.length||copiedTree.files.length!==manifest.files.length||
       JSON.stringify(original.dirs)!==JSON.stringify(manifest.dirs)||JSON.stringify(copiedTree.dirs)!==JSON.stringify(manifest.dirs))
     throw Error('迁移前后工作区文件清单不一致')
    for(const [i,file] of manifest.files.entries()){
     const a=original.files[i],b=copiedTree.files[i]
     if(a.key!==file.key||b.key!==file.key||a.id!==file.id||a.mtime!==file.mtime||b.id!==files[i].id||
        a.size!==file.size||b.size!==file.size||await digest(file.source,signal)!==file.hash||
        await digest(path.join(physical,file.key),signal)!==file.hash)throw Error('文件完整性验证失败')
     notify(72+Math.floor(16*(i+1)/manifest.files.length),'核验所有账户与账本','已校验 '+(i+1)+' / '+manifest.files.length+' 个文件')
    }
    validateActive(to,this.identity)
    if(!same(real(to),physical))throw Error('目标位置已变化')
    validateDatabases(physical)
    signal.throwIfAborted()
    notify(90,'切换存档位置','正在重新打开加密账本与草稿',false)
    bind(to);attached=true
    this.commit(to,from)
   }catch(error){
    if(attached)pause()
    if(paused)bind(from)
    const clean=await retire(physical,files,dirs,created)
    if(clean)try{this.db.exec("UPDATE location SET notice='' WHERE slot=1")}catch{}
    if(!clean)throw Error('迁移未完成，仍使用原位置。目标中有未能清理的副本，请检查 '+to)
    if(signal.aborted)throw Error('已取消迁移，继续使用原位置，未扣次数')
    throw error
   }
   notify(95,'清理旧位置','新存档已生效，正在移除已验证的原件',false)
   // The new directory and usage counter are already committed atomically.
   // A cleanup failure can never redirect subsequent writes to an old copy.
   const cleaned=await retire(source,manifest.files,manifest.dirs,true)
   if(cleaned)try{this.db.exec("UPDATE location SET notice='' WHERE slot=1")}catch{}
   notify(100,'迁移完成','全部账户已切换到新位置',false)
   return this.status()
  }finally{this.busy=false}
 }
 close(){this.db?.close();this.db=null}
}
module.exports={Workspace,quota,week,checkTarget,validateActive,validateDatabases}
