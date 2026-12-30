'use strict'
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {execFileSync}=require('node:child_process')
const {NtExecutable,NtExecutableResource,Data,Resource}=require('resedit')
const pkg=require('./package.json')
require('./bundle-editor.cjs')
const version=process.argv[2]||pkg.version
const releases=require('./ui/releases.js')
if(version!==pkg.version||releases[0].version!==version)throw Error('请同步更新 package.json 和 ui/releases.js 中的版本号')
const from=process.argv[3]||''
if(from&&!releases.some(r=>r.version===from))throw Error('请在历史日志中保留上一版本的更新报告')
if(!/^\d+\.\d+\.\d+$/.test(version)||from&&!/^\d+\.\d+\.\d+$/.test(from))throw Error('Invalid version')
const out=process.env.LEDGER_BUILD_OUTPUT||'F:\\UserData\\Ledger\\Builds',dir=path.join(out,version),stage=path.join(dir,'Ledger-win-x64')
const app=path.join(stage,'resources','app')
const target=name=>path.join(stage,name)
const sha=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const run=(exe,args)=>execFileSync(exe,args,{windowsHide:true,stdio:'inherit'})
const packages=['fflate','pdfjs-dist','@napi-rs/canvas','@napi-rs/canvas-win32-x64-msvc','node-readable-to-web-readable-stream','word-extractor','saxes','xmlchars','yauzl','pend','fd-slicer','buffer-crc32']
function collect(dir,root=stage,result=[]){
 for(const ent of fs.readdirSync(dir,{withFileTypes:true})){
  const file=path.join(dir,ent.name)
  if(file===app){collect(path.join(app,'node_modules'),root,result);continue}
  if(file===target('Ledger.exe')||file===target('Ledger.ico'))continue
  if(ent.isDirectory())collect(file,root,result)
  else if(ent.isFile())result.push(sha(file)+'  '+path.relative(root,file))
  else throw Error('Build must not contain links: '+file)
 }
 return result
}
async function build(){
 if(process.platform!=='win32'||process.arch!=='x64')throw Error('Windows x64 required')
 const runtime=path.dirname(require('electron'))
 fs.mkdirSync(dir,{recursive:true})
 if(!process.argv.includes('--compile-only')){
  fs.cpSync(runtime,stage,{recursive:true,filter:f=>!['default_app.asar','electron.exe'].includes(path.basename(f))})
  fs.mkdirSync(app,{recursive:true})
  for(const name of ['lib','ui','preload.cjs','main.cjs'])fs.cpSync(path.join(__dirname,name),path.join(app,name),{recursive:true})
  for(const name of packages){
   const rel=path.join('node_modules',name)
   fs.cpSync(path.join(__dirname,rel),path.join(app,rel),{recursive:true,filter:f=>!f.endsWith('.map')})
  }
  for(const name of ['dist/umd/lucide.min.js','LICENSE']){
   const rel=path.join('node_modules/lucide',name)
   if(fs.existsSync(rel))fs.cpSync(rel,path.join(app,rel))
  }
  const {name,productName,main,description}=pkg
  const ico=await (await import('png-to-ico')).default('ui/icon.png')
  fs.writeFileSync(target('Ledger.ico'),ico)
  const compiler=path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe')
  const host=path.join(app,'LedgerUpdate.exe')
  run(compiler,['/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/reference:System.Web.Extensions.dll','/win32icon:'+target('Ledger.ico'),'/out:'+host,'UpdateHost.cs'])
  fs.writeFileSync(path.join(app,'package.json'),JSON.stringify({name,productName,main,description,version,updateHost:sha(host)}))
  const exe=NtExecutable.from(fs.readFileSync(path.join(runtime,'electron.exe')),{ignoreCert:true})
  const res=NtExecutableResource.from(exe)
  Resource.IconGroupEntry.replaceIconsForResource(res.entries,1,1033,Data.IconFile.from(ico).icons.map(i=>i.data))
  const info=Resource.VersionInfo.fromEntries(res.entries)[0]
  info.setFileVersion(version+'.0');info.setProductVersion(version+'.0')
  info.setStringValues({codepage:1200,lang:1033},{CompanyName:'shanggyx',FileDescription:'拾账 Ledger',InternalName:'Ledger',ProductName:productName,OriginalFilename:'Ledger.exe'})
  info.outputToResourceEntries(res.entries);res.outputResource(exe)
  fs.writeFileSync(target('Ledger.exe'),Buffer.from(exe.generate()))
 }
 const manifest=path.join(dir,'runtime.sha256')
 fs.writeFileSync(manifest,collect(stage).sort().join('\r\n')+'\r\n')
 const args=['/Q','/O'+dir,'/DAppVersion='+version,'/DStage='+stage]
 const compile=extra=>run(process.env.ISCC_PATH||'iscc.exe',[...args,...extra,path.join(__dirname,'installer.iss')])
 if(!process.argv.includes('--delta-only'))compile([])
 const result={version,product:'io.github.shanggyx.Ledger',fullBytes:fs.statSync(path.join(dir,'Ledger-Setup-'+version+'-x64.exe')).size,host:sha(path.join(app,'LedgerUpdate.exe')),full:sha(path.join(dir,'Ledger-Setup-'+version+'-x64.exe'))}
 if(from){
  const prev=path.join(out,from)
  if(sha(manifest)!==sha(path.join(prev,'runtime.sha256')))throw Error('Runtime changed. Full install required.')
  const before=JSON.parse(fs.readFileSync(path.join(prev,'latest.json'),'utf8')).data
  const launchers=[...new Set([sha(path.join(prev,'Ledger-win-x64','Ledger.exe')),...(before.launchers||[before.launcher])].filter(Boolean))]
  const launcher=launchers.at(-1)
  compile(['/DDelta','/DFromVersion='+from,'/DManifest='+manifest,'/DLauncherHashes='+launchers.join(',')])
  Object.assign(result,{from,deltaBytes:fs.statSync(path.join(dir,'Ledger-Update-'+version+'-x64.exe')).size,runtimeBytes:fs.statSync(manifest).size,launcher,launchers,runtime:sha(manifest),delta:sha(path.join(dir,'Ledger-Update-'+version+'-x64.exe'))})
 }
 fs.writeFileSync(path.join(out,'payload.json'),JSON.stringify(result))
 run('pwsh.exe',['-NoProfile','-NonInteractive','-File',path.join(__dirname,'sign.ps1'),'-Output',out,'-Version',version])
 fs.copyFileSync(path.join(out,'latest.json'),path.join(dir,'latest.json'))
 console.log('Build complete',result)
}
build().catch(e=>{console.error(e);process.exitCode=1})
