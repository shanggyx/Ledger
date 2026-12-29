'use strict'
// This is only an input adapter. Storage and amount verification still receive
// ordinary decimal strings, and the ledger still accepts integer cents only.
const AmountMath=(()=>{
 const core=typeof module==='undefined'?Book:require('./core.js')
 const normalize=s=>s.replace(/[０-９．，＋－＊／＝（）ｘＸ￥]/g,c=>c==='￥'?'¥':String.fromCharCode(c.charCodeAt(0)-65248)).replace(/−/g,'-').trim()
 const candidate=s=>/[+×*xX÷/=]|[\d元)]\s*-/u.test(s)
 const invalid=()=>{throw Error('请检查金额算式，支持加减乘除和括号')}
 function read(value){
  const raw=String(value??'').trim()
  if(raw.length>256)throw Error('每笔金额算式最多 256 个字符')
  const input=normalize(raw).replace(/\)\s*(?:元|块钱?|人民币)$/u,')')
  if(!candidate(input)){
   const cents=core.cents(input)
   return {cents,amount:core.decimal(cents),formula:''}
  }
  // Tokenize the entire string, including optional currency marks. Missing
  // operands, adjacent amounts, unary signs and trailing text are errors.
  const s=input.replace(/^=\s*/,'')
  const money=/(?:¥\s*|人民币\s*)?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)(?:\s*(?:元|块钱?|人民币))?/y
  let i=0,ops=0
  const peek=()=>{while(/\s/.test(s[i]||''))i++;return s[i]||''}
  function number(){
   money.lastIndex=i
   const m=money.exec(s)
   if(!m)invalid()
   i=money.lastIndex
   const amount=m[1].replaceAll(',','').replace(/^\./,'0.')
   return [BigInt(core.cents(amount)),100n]
  }
  // Keep fractions exact until the last operation. No floating point, dynamic
  // code or rounding of a sub-cent result. Both time and depth are bounded.
  function atom(depth){
   if(peek()!=='(')return number()
   if(depth>=8)throw Error('金额算式的括号最多嵌套 8 层')
   i++
   const result=add(depth+1)
   if(peek()!==')')invalid()
   i++
   return result
  }
  function multiply(depth){
   let [a,b]=atom(depth)
   while(/[×*xX÷/]/.test(peek())){
    const divide=/[÷/]/.test(s[i++])
    const [c,d]=atom(depth)
    if(divide&&c===0n)throw Error('金额算式的除数不能为 0')
    a*=divide?d:c;b*=divide?c:d;ops++
    // A parenthesized divisor may be negative. Keep every denominator
    // positive so the final sign check also works for nested divisions.
    if(b<0n){a=-a;b=-b}
   }
   return [a,b]
  }
  function add(depth){
   let [a,b]=multiply(depth)
   while(/[+-]/.test(peek())){
    const sign=s[i++]==='-'?-1n:1n
    const [c,d]=multiply(depth)
    a=a*d+sign*c*b;b*=d;ops++
   }
   return [a,b]
  }
  const [a,b]=add(0)
  const end=peek(),formula=s.slice(0,i).trim()
  if(!ops||end&&end!=='=')invalid()
  if(a<0n)throw Error('计算结果不能为负数，请核实收支方向')
  if((a*100n)%b)throw Error('结果含不足 1 分的金额，请确认实际收付金额')
  const exact=a*100n/b
  if(exact>=1000000000000n)throw Error('计算结果超过金额上限')
  if(end==='='){
   i++;peek()
   const [total]=number()
   if(peek())invalid()
   if(total!==exact)throw Error('算式与所写合计不一致，请核实金额')
  }
  const cents=Number(exact)
  return {cents,amount:core.decimal(cents),formula}
 }
 function describe(calc){
  return '按算式 '+calc.formula+' = '+calc.amount+' 元'
 }
 function annotate(row,calc){
  row.why=row.why.filter(w=>!w.startsWith('按算式 '))
  if(row.formulaIssue&&calc){
   row.why=row.why.filter(w=>w!==row.formulaIssue)
   delete row.formulaIssue
  }
  if(calc?.formula){
   row.formula=calc.formula
   row.why.unshift(describe(calc))
  }else delete row.formula
 }
 return {read,candidate,normalize,describe,annotate}
})()
if(typeof module!=='undefined')module.exports=AmountMath
