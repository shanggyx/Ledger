'use strict'
const {spawn}=require('node:child_process')
const path=require('node:path'),fs=require('node:fs')
const root='F:\\UserData\\Ledger',run='Run'+Date.now(),qa=path.join(root,'QA',run)
fs.mkdirSync(qa,{recursive:true})
console.log(qa)
const env={...process.env,TEMP:root+'\\Temp',TMP:root+'\\Temp',LEDGER_TEST:'1',LEDGER_RUN:run,ELECTRON_NO_ATTACH_CONSOLE:'1',ELECTRON_DISABLE_SECURITY_WARNINGS:'true'}
delete env.ELECTRON_RUN_AS_NODE
for(const key of ['OPENAI_API_KEY','GEMINI_API_KEY','DEEPSEEK_API_KEY'])delete env[key]
const child=spawn(require('electron'),['.','--noerrdialogs','--disable-crash-reporter','--user-data-dir='+qa+'\\Profile'],{env,windowsHide:true,stdio:'inherit'})
const t=setTimeout(()=>{console.error('UI timeout');child.kill()},110000)
child.on('exit',code=>{clearTimeout(t);process.exitCode=code??1;console.log('exit',code,qa)})
