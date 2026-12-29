'use strict'
// Used by both the form preview and the main process. Only the main process
// can commit an address or issue an HTTP request.
const ApiAddress=(()=>{
 const defaults=Object.freeze({
  'gpt-api':'https://api.openai.com/v1',
  'gemini-api':'https://generativelanguage.googleapis.com/v1beta/openai',
  'deepseek-api':'https://api.deepseek.com'
 })
 function resolve(id,value=defaults[id],exact=false){
  if(!Object.hasOwn(defaults,id))throw Error('未知 API 服务')
  if(typeof value!=='string'||typeof exact!=='boolean')throw Error('请检查 API 地址设置')
  const raw=value.trim()
  if(!raw)throw Error('请填写 API 地址，或恢复默认地址')
  if(raw.length>2048||!/^https?:\/\/[^/]/i.test(raw)||/[\s\\\x00-\x1f\x7f]/.test(raw))throw Error('请填写完整的 HTTPS 地址')
  if(/[?#@]/.test(raw)||/%(?:0[ad]|00|40|3f|23)/i.test(raw)||/(?:sk-[a-z0-9_-]{10,}|AIza[\w-]{20,})/i.test(raw))throw Error('请勿在地址中包含用户名、密码、密钥、查询参数或片段')
  let u
  try{u=new URL(raw)}catch{throw Error('地址格式有误，请检查域名和端口')}
  if(u.username||u.password||!u.hostname||u.port==='0')throw Error('请检查 API 域名和端口')
  if(u.protocol!=='https:'&&!['localhost','127.0.0.1','[::1]'].includes(u.hostname))throw Error('中转站请使用 HTTPS，只有本机服务可以使用 HTTP')
  const official=defaults[id]+'/chat/completions'
  const url=exact?u.href:u.href.replace(/\/+$/,'')
  let endpoint=url
  if(!exact&&!url.endsWith('/chat/completions')){
   // A host on its own uses the provider's official prefix or the standard
   // relay prefix. An explicit base path always takes precedence.
   if(url===u.origin)endpoint=url===new URL(official).origin?defaults[id]:url+'/v1'
   endpoint+='/chat/completions'
  }
  if(endpoint.length>2048)throw Error('实际请求地址不能超过 2048 个字符')
  return {url,exact,endpoint,custom:endpoint!==official,host:u.host}
 }
 return {resolve,defaults}
})()
if(typeof module!=='undefined')module.exports=ApiAddress
