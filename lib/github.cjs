'use strict'
const {allowed}=require('./online.cjs')
let isolated
function fetchUpdate(url,options){
 if(!isolated){
  const {session}=require('electron')
  isolated=session.fromPartition('ledger-updates',{cache:false})
  isolated.webRequest.onBeforeRequest((details,next)=>next({cancel:!allowed(details.url)}))
 }
 return isolated.fetch(url,{...options,credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'})
}
module.exports={fetchUpdate}
