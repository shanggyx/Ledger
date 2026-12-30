'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const online=require('../lib/online.cjs'),update=require('../lib/update.cjs')
const root=require('node:os').tmpdir()
fs.mkdirSync(root,{recursive:true})
const dir=fs.mkdtempSync(path.join(root,'network-'))
const endpoint='https://github.com/shanggyx/Ledger/releases/latest/download/latest.json'
const hash=data=>crypto.createHash('sha256').update(data).digest('hex')
const sample=Buffer.from('synthetic download test')
const offer={version:'0.1.6',delta:true,bytes:sample.length,hash:hash(sample)}

test('固定 GitHub 仓库、HTTPS 和允许的发布附件，不接受自定义下载地址',()=>{
 assert.equal(online.asset('0.1.6','Ledger-Update-0.1.6-x64.exe'),'https://github.com/shanggyx/Ledger/releases/download/v0.1.6/Ledger-Update-0.1.6-x64.exe')
 for(const version of ['0.1.6/..','0.1.06','0.1.6?','0.1','0.1.6#','0.1.6-beta'])assert.throws(()=>online.asset(version,'runtime.sha256'))
 assert.throws(()=>online.asset('0.1.6','../index'))
 for(const u of ['http://github.com/a','https://github.com:80/test','https://github.com.invalid','https://name@github.com/x','file:///C:/temp','not a url'])assert.equal(online.allowed(u),false)
 assert.ok(online.allowed('https://release-assets.githubusercontent.com/path'))
})
test('在线检查不回退本地清单，不传 cookie 或身份信息，断网、超时和取消可区分',async()=>{
 const fetch=async (url,options)=>{
  assert.equal(url,endpoint)
  assert.equal(options.credentials,'omit');assert.equal(options.cache,'no-store')
  assert.equal(options.referrerPolicy,'no-referrer')
  assert.equal(options.body,undefined);assert.equal(options.headers,undefined)
  return new Response('not a release',{status:404})
 }
 await assert.rejects(update.check(dir,'0.1.5',false,undefined,{fetch}),/GitHub 返回 HTTP 404/)
 await assert.rejects(update.check(dir,'0.1.5',false,undefined,{fetch:async()=>{throw Error('offline')}}),/无法连接 GitHub/)
 const blocked=(_,o)=>new Promise((_,reject)=>o.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}))
 await assert.rejects(online.receive(blocked,endpoint,{timeout:40,limit:32}),/GitHub 超时/)
 const c=new AbortController()
 const request=online.manifest(blocked,c.signal);c.abort()
 await assert.rejects(request,/已取消更新/)
 await assert.rejects(update.prepare(dir,'0.1.5',{online:true}),/联网验证/)
})
test('拒绝错误来源、超长、截断、校验不符的发布文件，失败后没有半包',async()=>{
 const response=new Response('bad')
 Object.defineProperty(response,'url',{value:'https://other.invalid/file'})
 await assert.rejects(online.manifest(async()=>response),/来源/)
 await assert.rejects(online.manifest(async()=>new Response('x'.repeat(32769))),/大小限制/)
 await assert.rejects(online.runtime(async()=>new Response('fake'),{version:offer.version,runtime:'a'.repeat(64),runtimeBytes:4}),/运行时清单校验失败/)
 const get=s=>online.download(async()=>new Response(s),dir,offer)
 await assert.rejects(get('short'),/长度不符/)
 await assert.rejects(get(Buffer.alloc(offer.bytes)),/完整性校验失败/)
 await assert.rejects(get(Buffer.alloc(offer.bytes+1)),/大小限制/)
 const c=new AbortController()
 await assert.rejects(online.download(async()=>new Response(sample),dir,offer,{signal:c.signal,progress:n=>{if(n)c.abort()}}),/取消/)
 assert.deepEqual(fs.readdirSync(path.join(dir,'Temp','Downloads')),[])
})
test('分块下载计数真实完整，并校验签名中指定的哈希和长度',async()=>{
 const progress=[]
 const fetch=async url=>{
  assert.equal(url,online.asset(offer.version,'Ledger-Update-0.1.6-x64.exe'))
  return new Response(new ReadableStream({start(controller){
   controller.enqueue(sample.subarray(0,5));controller.enqueue(sample.subarray(5));controller.close()
  }}))
 }
 const part=await online.download(fetch,dir,offer,{progress:(n,size)=>{assert.equal(size,sample.length);progress.push(n)}})
 try{
  assert.deepEqual(fs.readFileSync(part),sample)
  assert.deepEqual(progress,[0,5,sample.length])
 }finally{fs.unlinkSync(part)}
})
test('错误签名和格式损坏的清单不能被视为最新版',async()=>{
 const check=body=>update.check(dir,'9999.0.0',true,undefined,{fetch:async()=>new Response(body)})
 await assert.rejects(check('<html>'),/无法解析/)
 await assert.rejects(check(JSON.stringify({data:{version:'0.1.6'},signature:'AA=='})),/签名无效/)
})
