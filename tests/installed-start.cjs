const fs=require('node:fs'),{spawnSync}=require('node:child_process')
const env={...process.env,ELECTRON_NO_ATTACH_CONSOLE:'1'}
delete env.ELECTRON_RUN_AS_NODE
const r=spawnSync(require('electron'),['tests/installed.cjs','--noerrdialogs','--disable-crash-reporter','--user-data-dir='+fs.realpathSync.native('F:\\UserData\\Ledger\\QA\\Check\\Profile')],{windowsHide:true,stdio:'inherit',env,timeout:45000})
process.exitCode=r.status??1
