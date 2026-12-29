'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const path=require('node:path'),fs=require('node:fs')
const u=require('../lib/update.cjs'),r=require('../lib/restart.cjs')
const root=fs.realpathSync.native('F:\\UserData\\Ledger')
const dir=fs.mkdtempSync(path.join(root,'QA','updates-'))
const exe=path.join(dir,'Ledger.exe')
const version='0.0.0'
test('更新前校验运行时的每一个文件，报告真实计数并能取消',async()=>{
 const stage=path.join(dir,'Builds',version)
 fs.mkdirSync(stage,{recursive:true})
 fs.writeFileSync(exe,'temporary test file')
 const list=[]
 for(let i=0;i<64;i++){
  const name='example-'+i+'.txt',file=path.join(dir,name)
  fs.writeFileSync(file,'test '+i)
  list.push(await u.sha(file)+'  '+name)
 }
 const file=path.join(stage,'runtime.sha256')
 fs.writeFileSync(file,list.join('\r\n')+'\r\n')
 const data={version,runtime:await u.sha(file),launcher:await u.sha(exe)}
 let count=-1
 const part=(n,max)=>{assert.equal(++count,n);assert.equal(max,65)}
 assert.ok(await u.compatible(dir,data,exe,{part}))
 assert.equal(count,65)
 assert.ok(await u.compatible(dir,data,exe.split(path.sep).join('/')))
 fs.writeFileSync(path.join(dir,'example-62.txt'),'changed')
 assert.equal(await u.compatible(dir,data,exe),false)
 const c=new AbortController()
 await assert.rejects(u.compatible(dir,data,exe,{signal:c.signal,part:()=>c.abort()}),/取消/)
 await assert.rejects(u.sha(exe,{signal:c.signal}),/取消/)
})
test('窗口回执要求真实可见、未崩溃且编号匹配',()=>{
 const id='a'.repeat(32),appWindow={isVisible:()=>false}
 const folder=r.folder(dir,id)
 fs.mkdirSync(folder,{recursive:true})
 const proof=path.join(folder,'window-ready.txt')
 assert.equal(r.acknowledge(dir,id,version,appWindow),false)
 assert.ok(!fs.existsSync(proof))
 assert.throws(()=>r.folder(dir,'../bad'))
 const w={isVisible:()=>true,isDestroyed:()=>false,webContents:{isCrashed:()=>true},getNativeWindowHandle:()=>Buffer.alloc(8,1)}
 assert.equal(r.acknowledge(dir,id,version,w),false)
 w.webContents.isCrashed=()=>false
 assert.equal(r.acknowledge(dir,id,version,w),true)
 assert.deepEqual(fs.readFileSync(proof,'utf8').split('\r\n').slice(0,3),[version,id,String(process.pid)])
})
test('复用原生重启器后，缺失更新包给出失败回执，不能误报成功',async t=>{
 const compiler=path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe')
 const marker=path.join(process.env.LOCALAPPDATA,'Programs','Ledger','Ledger.install.ini')
 if(!fs.existsSync(compiler)||!fs.existsSync(marker))return t.skip('需要本机安装版和 .NET Framework 编译器')
 const host=path.join(dir,'LedgerUpdate.exe')
 require('node:child_process').execFileSync(compiler,['/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/reference:System.Web.Extensions.dll','/out:'+host,'UpdateHost.cs'],{windowsHide:true})
 const opts={root,version,delta:true,hash:'0'.repeat(64),mode:'verify',host:{path:host,hash:'0'.repeat(64)}}
 await assert.rejects(r.stage(opts),/辅助程序校验/)
 opts.host.hash=await r.digest(host)
 const plan=await r.stage(opts)
 const result=await require('./transfer.cjs')(plan,18000)
 assert.equal(result.status,'failed')
 assert.match(result.message,/找不到更新包/)
 assert.equal(result.mode,'verify')
 assert.ok(!fs.existsSync(path.join(plan.dir,'window-ready.txt')))
})
