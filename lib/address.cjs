const net=require('node:net')
function publicIP(ip){
  if(!net.isIPv4(ip))return false
  const [a,b,c]=ip.split('.').map(Number)
  return a>0&&a<224&&a!==10&&a!==127&&!(a===169&&b===254)&&!(a===172&&b>=16&&b<=31)&&
    !(a===100&&b>=64&&b<=127)&&!(a===192&&(b===168||b===0||b===88&&c===99))&&
    !(a===198&&(b===18||b===19||b===51&&c===100))&&!(a===203&&b===0&&c===113)
}

module.exports={publicIP}
