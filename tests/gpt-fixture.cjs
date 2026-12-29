'use strict'
// Used only in the unpackaged, hidden desktop tests. No network requests.
module.exports=async function fixture(id,prompt,{signal}){
 require('node:assert/strict').ok(['gpt-api','gemini-api'].includes(id))
 await require('node:timers/promises').setTimeout(160,undefined,{signal})
 const rows=JSON.parse(prompt.split('\n').at(-1).replace(/^[^[]*\[[^\]]*\] /,''))
 const code=require('../ui/core.js').categories.filter(x=>x.label!=='待分类').findIndex(x=>x.label==='公共交通')+1
 return {text:JSON.stringify({items:rows.map(([id])=>({id,category:code}))})}
}
