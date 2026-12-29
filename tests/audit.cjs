'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {check,sha,compatible}=require('../lib/update.cjs')
const root='F:/UserData/Ledger',version=require('../package.json').version
const exe=path.join(process.env.LOCALAPPDATA,'Programs','Ledger','Ledger.exe')
const installed=path.join(path.dirname(exe),'resources','app'),dest=path.join(process.env.LOCALAPPDATA,'Ledger','Updates')
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'))
async function audit(){
 const {data}=read(path.join(root,'Builds/latest.json'))
 const local=read(path.join(installed,'package.json'))
 assert.equal(data.version,version);assert.equal(local.version,version)
 assert.equal(await check(root,version,true,exe),null)
 assert.ok(await compatible(root,data,exe))
 assert.equal(local.updateHost,data.host);assert.equal(await sha(path.join(installed,'LedgerUpdate.exe')),data.host)
 const packages=fs.readdirSync(dest).filter(name=>name.endsWith('.exe'))
 assert.equal(packages.length,2)
 for(const [kind,expected] of [['Setup',data.full],['Update',data.delta]]){
  const name='Ledger-'+kind+'-'+version+'-x64.exe'
  assert.equal(await sha(path.join(dest,name)),expected)
  assert.equal(await sha(path.join(root,'Builds',version,name)),expected)
 }
 let files=0
 for(const f of ['main.cjs','preload.cjs',...['ui','lib'].flatMap(dir=>fs.readdirSync(dir).map(name=>path.join(dir,name)))]){
  assert.equal(await sha(path.join(installed,f)),await sha(f),f)
  files++
 }
 const qa=path.join(root,'QA/Check')
 const checks=read(path.join(qa,'incremental-'+version+'.json'))
 assert.equal(checks.boot.visible,false);assert.equal(checks.boot.ready,true)
 const after=read(path.join(qa,'preserve-'+version+'.json'))
 const before=read(path.join(qa,'preserve-0.1.0.json'))
 const fields=['rows','cents','budget','draftPreserved','reminder']
 for(const k of fields)assert.equal(after[k],before[k])
 const audit={version,exe,files,packages,verified:['signature','runtime','source','package hashes','restart','vault and preferences'],before,after,when:new Date().toISOString()}
 fs.writeFileSync(path.join(qa,'audit.json'),JSON.stringify(audit,null,2))
 console.log(audit)
}
audit().catch(e=>{console.error(e);process.exitCode=1})
