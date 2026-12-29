'use strict'
// The hidden application test must never submit a bill to a live service.
module.exports=async(id,prompt,{signal})=>{
 const {lines}=JSON.parse(prompt.split('\n').at(-1))
 await require('node:timers/promises').setTimeout(60,undefined,{signal})
 return {text:JSON.stringify({items:lines.flatMap(([line,content])=>{
  const m=/^(\d{4}-\d{2}-\d{2})\|(.+?)\|实付=(\d+(?:\.\d+)?)$/.exec(content)
  if(m)return [{line,date:m[1],note:m[2],amount:m[3],label:'',kind:'out'}]
  if(content.startsWith('8.5 晚餐 '))return [{line,note:'晚餐',amount:'',date:'8.5',kind:'out',label:'正餐'}]
  if(content.includes('|地铁|待补'))return [{line,note:'地铁',amount:'',date:'',kind:'out',label:''}]
  return []
 })})}
}
