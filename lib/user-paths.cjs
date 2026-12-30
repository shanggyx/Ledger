'use strict'
const fs=require('node:fs'),path=require('node:path')
function location(name,local=process.env.LOCALAPPDATA){
  if(!local||!path.isAbsolute(local))throw Error('当前用户的本地目录不可用')
  const file=path.join(local,'PersonalAppPaths',name+'.path')
  if(!fs.lstatSync(file,{throwIfNoEntry:false})){
    if(fs.lstatSync(file+'.required',{throwIfNoEntry:false}))throw Error('请恢复原位置文件 '+file)
    return null
  }
  const [dir,expected,...extra]=fs.readFileSync(file,'utf8').trim().split(/\r?\n/)
  if(extra.length||!path.isAbsolute(dir)||!expected||fs.realpathSync.native(dir).toLowerCase()!==expected.toLowerCase())
    throw Error('原目录已改变，请检查 '+file)
  return dir
}
module.exports={location}
