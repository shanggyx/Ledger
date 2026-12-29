'use strict'
const {DatabaseSync}=require('node:sqlite')
const path=require('node:path')
const {randomUUID}=require('node:crypto')
const {subkey,seal,open}=require('./crypto.cjs')
function vaultPath(root,name){
 if(!/^book-[a-f0-9-]{36}\.sqlite$/.test(name))throw Error('账本路径无效')
 return path.join(root,name)
}
function migrate(root,id,master){
 const file='book-'+randomUUID()+'.sqlite'
 const db=new DatabaseSync(vaultPath(root,file))
 try{
  db.exec('CREATE TABLE marker(value BLOB);CREATE TABLE data(name TEXT PRIMARY KEY, value BLOB NOT NULL)')
  db.prepare('INSERT INTO marker VALUES(?)').run(seal(subkey(master,'rows'),'Ledger','check'))
 }finally{db.close()}
 return file
}
class Vault{
 constructor(accounts){
  this.db=new DatabaseSync(accounts.file())
  this.db.exec('PRAGMA synchronous=FULL;PRAGMA busy_timeout=3000;PRAGMA trusted_schema=OFF')
  this.key=subkey(accounts.master,'book')
 }
 read(name,fallback){
  const row=this.db.prepare('SELECT value FROM data WHERE name=?').get(name)
  return row?JSON.parse(open(this.key,row.value,name).toString()):fallback
 }
 write(name,value){
  const payload=seal(this.key,JSON.stringify(value),name)
  this.db.prepare('INSERT OR REPLACE INTO data VALUES(?,?)').run(name,payload)
 }
 transaction(fn){
  this.db.exec('BEGIN IMMEDIATE')
  try{
   const result=fn()
   this.db.exec('COMMIT')
   return result
  }catch(e){
   if(this.db.isTransaction)this.db.exec('ROLLBACK')
   throw e
  }
 }
 close(){this.key.fill(0);this.db.close()}
}
module.exports={Vault,migrate,vaultPath}
