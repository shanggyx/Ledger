const {createCanvas,loadImage}=require('@napi-rs/canvas'),fs=require('node:fs')
loadImage(fs.readFileSync('ui/icon.svg')).then(img=>{
 const canvas=createCanvas(256,256)
 canvas.getContext('2d').drawImage(img,0,0,256,256)
 fs.writeFileSync('ui/icon.png',canvas.toBuffer('image/png'))
})
