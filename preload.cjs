'use strict'
const {contextBridge,ipcRenderer,webUtils}=require('electron')
let generation=0
contextBridge.exposeInMainWorld('desktop',{
 async send(action,arg={}){
  const r=await ipcRenderer.invoke('ledger',action,arg,generation)
  if(r.error)throw Error(r.error)
  if(r.generation!==undefined)generation=r.generation
  return r.value
 },
 async import(input,files,force,intake,organize=false){
  const paths=Array.from(files,f=>webUtils.getPathForFile(f))
  const r=await ipcRenderer.invoke('ledger','import',{input,files:paths,force,intake,organize},generation)
  if(r.error)throw Error(r.error)
  return r.value
 },
 ready(){ipcRenderer.send('page-ready',{title:document.title,login:!!document.querySelector('#credentials'),ready:!!document.querySelector('.hero'),error:!!document.querySelector('.fatal')})},
 cancelMove(){ipcRenderer.send('cancel-workspace')},
 workspaceProgress(fn){ipcRenderer.on('workspace-progress',(_,info)=>fn(info))},
 cancelIntake(id){ipcRenderer.send('cancel-intake',id)},
 cancelUpdate(){ipcRenderer.send('cancel-update')},
 updateProgress(fn){ipcRenderer.on('update-progress',(_,info)=>fn(info))},
 onMaximized(fn){ipcRenderer.on('window-maximized',(_,value)=>fn(value))},
 window(action){if(action==='flushed')ipcRenderer.send('flushed');else ipcRenderer.send('window',action)},
 listen(fn){ipcRenderer.on('change',(_,reason)=>fn(reason))}
})
