'use strict'
// Keep test data and transient CLI directories outside the installed app and user workspace.
const path=require('node:path'),fs=require('node:fs')
if(process.platform!=='win32')throw Error('Desktop tests require Windows x64 and a writable F: volume.')
const qa='F:/UserData/Ledger/QA'
const temp=path.join(qa,'Temp')
fs.mkdirSync(temp,{recursive:true})
process.env.TEMP=process.env.TMP=fs.realpathSync.native(temp)
