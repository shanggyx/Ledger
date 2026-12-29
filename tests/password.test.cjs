'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {Accounts}=require('../lib/accounts.cjs')
const {passwordStrength,PASSWORD_MIN_LENGTH}=require('../ui/password.js')
test('密码长度边界与强度检查',()=>{
 assert.equal(PASSWORD_MIN_LENGTH,8)
 assert.equal(passwordStrength('Xv8!U9p'),0)
 assert.equal(passwordStrength('Xv8!U9🧾'),0)
 assert.ok(passwordStrength('Xv8!U9p🧾'))
 assert.ok(passwordStrength('Xv8!U9pz'))
 assert.ok(passwordStrength('Xv8!U9pzC324'))
 assert.equal(passwordStrength('12345678'),0)
 assert.equal(passwordStrength('Ledger9!'),0)
})
test('新建账户、修改及恢复密码均拒绝 7 位，允许符合强度规则的 8 位',async()=>{
 const root=fs.mkdtempSync('F:/UserData/Ledger/QA/password-')
 const account=new Accounts(root)
 const name='密码验收'
 const dispatch=(op,password,extra={})=>account.dispatch(op,{name,password,...extra},account.generation,null,async()=>{})
 const short='Xv8!U9p',one='Xv8!U9pz',two='Jw6@B3rx',three='Pk3+zV7m'
 try{
  await assert.rejects(dispatch('register',short),/8 至 128/)
  await dispatch('register',one)
  await assert.rejects(dispatch('updateProfile',one,{newPassword:short}),/8 至 128/)
  await dispatch('updateProfile',one,{newPassword:two})
  const {code}=await dispatch('recoveryCode',two)
  await dispatch('logout')
  await dispatch('login',two)
  await dispatch('logout')
  await assert.rejects(dispatch('resetPassword',short,{code}),/8 至 128/)
  await dispatch('resetPassword',three,{code})
  await dispatch('login',three)
  assert.equal(account.user.display,name)
  await dispatch('logout')
 }finally{account.db.close()}
})
