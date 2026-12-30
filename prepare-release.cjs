'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const {verify,sha,compatible}=require('./lib/update.cjs')
const version=require('./package.json').version
const root=process.env.LEDGER_BUILD_OUTPUT?path.dirname(process.env.LEDGER_BUILD_OUTPUT):'F:/UserData/Ledger',dir=path.join(root,'Builds',version),stage=path.join(dir,'Ledger-win-x64')
const app=path.join(stage,'resources','app')
const file=name=>path.join(dir,name)
function run(exe,args){
 return execFileSync(exe,args,{encoding:'utf8',windowsHide:true,maxBuffer:8*1024*1024}).trim()
}
async function prepare(){
 assert.match(version,/^\d+\.\d+\.\d+$/)
 assert.equal(run('git',['status','--porcelain']),'','Commit release changes before archiving')
 const data=verify(fs.readFileSync(file('latest.json'),'utf8'))
 assert.equal(data.version,version)
 assert.equal(require('./ui/releases.js')[0].version,version)
 assert.equal(JSON.parse(fs.readFileSync(path.join(app,'package.json'),'utf8')).version,version)
 assert.equal(await sha(path.join(app,'LedgerUpdate.exe')),data.host)
 const assets=['latest.json']
 async function check(name,hash,bytes){
  assert.equal(fs.statSync(file(name)).size,bytes,name)
  assert.equal(await sha(file(name)),hash,name)
  assets.push(name)
 }
 await check('Ledger-Setup-'+version+'-x64.exe',data.full,data.fullBytes)
 if(data.from){
  await check('runtime.sha256',data.runtime,data.runtimeBytes)
  await check('Ledger-Update-'+version+'-x64.exe',data.delta,data.deltaBytes)
  // A new full installer can use a different launcher from the supported base versions.
  const exe=path.join(stage,'Ledger.exe')
  assert.ok(await compatible(root,{...data,launchers:[await sha(exe)]},exe))
 }
 const sources=['main.cjs','preload.cjs',...['ui','lib'].flatMap(s=>fs.readdirSync(s).map(n=>path.join(s,n)))]
 for(const rel of sources)assert.equal(await sha(rel),await sha(path.join(app,rel)),rel)
 for(const rel of fs.readdirSync(stage,{recursive:true})){
  const stat=fs.lstatSync(path.join(stage,rel));assert.ok(!stat.isSymbolicLink(),rel)
  assert.doesNotMatch(rel,/(?:^|[\\/])(?:Workspace|Profile|Publisher|QA|Temp|\.git|\.env)(?:[\\/]|$)|\.(?:sqlite.*|key|dpapi|pfx|log|part)$/i)
 }
 const source='Ledger-'+version+'-source.zip',portable='Ledger-'+version+'-portable-x64.zip'
 run('git',['archive','--format=zip','--prefix=Ledger-'+version+'/','--output='+file(source),'HEAD'])
 run('tar.exe',['-a','-cf',file(portable),'-C',dir,'Ledger-win-x64'])
 for(const [archive,required] of [[source,'Ledger-'+version+'/main.cjs'],[portable,'Ledger-win-x64/Ledger.exe']]){
  const entries=run('tar.exe',['-tf',file(archive)]).split(/\r?\n/).map(x=>x.replaceAll('\\','/'))
  assert.ok(entries.includes(required))
  assert.ok(entries.every(x=>!x.startsWith('/')&&!x.includes('..')&&!x.includes(':')))
  assets.push(archive)
 }
 const lines=[]
 for(const name of assets)lines.push(await sha(file(name))+'  '+name)
 fs.writeFileSync(file('SHA256SUMS.txt'),lines.join('\n')+'\n')
 for(const name of [...assets,'SHA256SUMS.txt'])console.log(name,fs.statSync(file(name)).size)
}
prepare().catch(error=>{console.error(error);process.exitCode=1})
