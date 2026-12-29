'use strict'

const Address=require('../ui/api-address.js')
// API credentials and request destinations are scoped to the unlocked account.
// Older vaults only contain {key,model} and use the unchanged official routes.
const providers={
 'gpt-api':{label:'GPT API',env:'OPENAI_API_KEY',override:'LEDGER_GPT_MODEL',model:'gpt-4.1-mini'},
 'gemini-api':{label:'Gemini API',env:'GEMINI_API_KEY',override:'LEDGER_GEMINI_MODEL',model:'gemini-2.5-flash'},
 'deepseek-api':{label:'DeepSeek API',env:'DEEPSEEK_API_KEY',override:'LEDGER_DEEPSEEK_MODEL',model:'deepseek-chat'}
}
const ids=Object.freeze(Object.keys(providers))
const session=new Map()
function provider(id){
 if(!ids.includes(id))throw Error('未知 API 服务')
 return providers[id]
}
function validModel(id,name,custom){
 if(typeof name!=='string'||/^(sk-|AIza|Bearer)/i.test(name))return false
 if(custom)return /^[a-zA-Z0-9][a-zA-Z0-9._:/@-]{0,119}$/.test(name)&&!name.includes('://')
 const family=id==='gpt-api'?/^(?:gpt-|o\d)/:id==='gemini-api'?/^gemini-/:/^deepseek-/
 return family.test(name)&&/^[a-zA-Z0-9._-]{2,120}$/.test(name)
}
function configuration(id,{key,model,url,locked=false,exact=false}){
 provider(id)
 if(typeof key!=='string'||key!==''&&!/^[!-~]{8,512}$/.test(key.trim()))throw Error('请输入有效的 API 密钥')
 if(typeof locked!=='boolean')throw Error('请检查地址固定状态')
 const address=Address.resolve(id,url,exact)
 const name=typeof model==='string'?model.trim():''
 if(!validModel(id,name,address.custom))throw Error('请核对模型名称。中转站可填写服务商提供的模型 ID')
 const token=key.trim()
 if(token&&(name===token||address.endpoint.includes(token)))throw Error('请只在密钥栏填写 API 密钥')
 return {key:token,model:name,url:address.url,exact,locked}
}
function configure(id,key,model,options={}){
 provider(id)
 if(key===null){session.delete(id);return}
 session.set(id,configuration(id,{...options,key,model}))
}
function secret(id,address){
 const saved=session.get(id)?.key
 if(saved||address.custom)return saved||''
 const value=process.env[provider(id).env]?.trim()||''
 return /^[!-~]{8,512}$/.test(value)?value:''
}
function describe(id){
 const p=provider(id),saved=session.get(id)
 const address=Address.resolve(id,saved?.url,saved?.exact)
 const key=secret(id,address)
 const name=saved?.model||process.env[p.override]?.trim()||p.model
 const model=validModel(id,name,address.custom)&&(!key||!name.includes(key))?name:''
 return {id,temporary:!!saved?.key,label:p.label,model,ready:!!model&&/^[\x21-\x7e]+$/.test(key),env:p.env,
  url:address.url,exact:address.exact,locked:!!saved?.locked,destination:address.custom?address.endpoint:''}
}
// Revalidate the form in the main process. An address change never inherits a
// stored token, even if both destinations have the same host. Commit to disk
// before changing the session so a failed write leaves the old route active.
function save(vault,p){
 const id=p.id,old=describe(id),current=session.get(id)
 let next
 if(p.clear===true){
  if(!current?.key)throw Error('此账户没有保存该服务的密钥')
  if(p.confirmed!==true)throw Error('请先确认清除密钥')
  next={...current,key:''}
 }else{
  if(p.originalUrl!==old.url||p.originalExact!==old.exact||p.originalLocked!==old.locked)throw Error('配置已变化，请重新打开配置')
  if(typeof p.url!=='string'||typeof p.exact!=='boolean'||typeof p.locked!=='boolean'||typeof p.key!=='string')throw Error('请检查 API 配置')
  if(old.locked&&p.unlocked!==true&&(!p.locked||old.url!==p.url||old.exact!==p.exact))throw Error('请先解锁 API 地址')
  const {endpoint}=Address.resolve(id,p.url,p.exact)
  const changed=endpoint!==Address.resolve(id,old.url,old.exact).endpoint
  const key=p.key.trim()
  if(changed&&current?.key&&!key)throw Error('更换地址请重新输入对应密钥，或先清除已保存的密钥')
  next=configuration(id,{...p,key:key||(!changed&&current?.key)||''})
  for(const secret of [next.key,current?.key,process.env[provider(id).env]?.trim()]){
   if(secret?.length>=8&&(next.model.includes(secret)||endpoint.includes(secret)))throw Error('请只在密钥栏填写 API 密钥')
  }
  if((changed||key&&current?.key)&&p.confirmed!==true)throw Error('请先确认更换地址或替换密钥')
 }
 vault.write('credentials',{...vault.read('credentials',{}),[id]:next})
 session.set(id,next)
}

function readUsage(u={}){
  const counts={
    input_tokens:u.prompt_tokens,
    cached_input_tokens:u.prompt_tokens_details?.cached_tokens??u.prompt_cache_hit_tokens,
    output_tokens:u.completion_tokens
  }
  // Missing usage data is different from a measured zero.
  return Object.fromEntries(Object.entries(counts).filter(([,n])=>Number.isSafeInteger(n)&&n>=0))
}

function httpError(label,status){
  const hint={
    400:'请检查模型名、输入长度和 JSON 支持',401:'请检查密钥',402:'请检查账户余额',
    403:'请检查模型权限',404:'请检查请求地址和模型名称',429:'请检查额度或稍后重试'
  }[status]||'请求未完成'
  return Error(label+' HTTP '+status+'，'+hint)
}

async function request(id,prompt,{signal,schema}={}){
  const {label,model,ready,url,exact,destination}=describe(id),provider=providers[id]
  const address=Address.resolve(id,url,exact),token=secret(id,address)
  if(typeof prompt!=='string'||!prompt.trim())throw Error('请填写 API 请求内容')
  if(!model)throw Error('请检查模型配置 '+provider.override)
  if(!ready)throw Error(label+(destination?' 需要配置此地址对应的密钥':' 需要配置有效的 API 密钥'))
  if(signal?.aborted)throw Error(label+' 请求已取消')
  const timeout=AbortSignal.timeout(180000)
  const body={
    model,
    messages:[{role:'system',content:'仅输出要求的 JSON 对象，不要使用 Markdown 代码块。'},{role:'user',content:prompt}],
    response_format:id==='gpt-api'&&schema?schema:{type:'json_object'},
    ...(id==='gpt-api'?{max_completion_tokens:4096,store:false}:{max_tokens:4096})
  }
  let response,data
  try{
    response=await fetch(address.endpoint,{
      method:'POST',redirect:'error',signal:signal?AbortSignal.any([signal,timeout]):timeout,
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify(body)
    })
    if(response.ok)data=await response.json()
    else await response.body?.cancel()
  }catch{
    // Never include server response bodies, raw transport errors or abort reasons in reports.
    if(signal?.aborted)throw Error(label+' 请求已取消')
    if(timeout.aborted)throw Error(label+' 请求超时')
    throw Error(label+(response?' 返回内容不完整或格式有误':' 连接失败，请检查网络或重定向'))
  }
  if(!response.ok)throw httpError(label,response.status)
  const choice=data?.choices?.[0],text=choice?.message?.content
  if(choice?.finish_reason==='length')throw Error(label+' 输出被截断，请缩小任务范围')
  if(choice?.finish_reason!=='stop'||choice.message?.refusal||typeof text!=='string'||!text.trim()){
    throw Error(label+' 未返回完整文本')
  }
  if(text.includes(token))throw Error(label+' 返回内容包含密钥，已停止处理')
  const reported=typeof data.model==='string'&&/^[\w./:-]{1,160}$/.test(data.model)&&!data.model.includes(token)?data.model:undefined
  return {text,usage:readUsage(data.usage??{}),model:reported}
}

module.exports={ids,describe,request,configure,save}
