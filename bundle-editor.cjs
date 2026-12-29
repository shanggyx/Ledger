'use strict'
const fs=require('node:fs'),path=require('node:path')
const {buildSync}=require('esbuild')
const {metafile}=buildSync({
 entryPoints:['composer.mjs'],bundle:true,format:'iife',globalName:'DraftEditor',platform:'browser',
 target:'chrome130',charset:'utf8',minify:true,legalComments:'inline',metafile:true,
 outfile:'ui/composer.min.js',banner:{js:'/*! Ledger text editor. Third-party notices in composer-licenses.txt. */'}
})
const modules=new Set()
for(const src of Object.keys(metafile.outputs['ui/composer.min.js'].inputs)){
 if(!src.startsWith('node_modules/'))continue
 let dir=path.dirname(src)
 while(dir!=='.'&&(!fs.existsSync(path.join(dir,'package.json'))||!fs.existsSync(path.join(dir,'LICENSE'))))dir=path.dirname(dir)
 if(dir==='.')throw Error('Missing license for '+src)
 modules.add(dir)
}
const notices=Array.from(modules).sort().map(dir=>{
 const pkg=JSON.parse(fs.readFileSync(path.join(dir,'package.json'),'utf8'))
 return pkg.name+' '+pkg.version+'\n'+fs.readFileSync(path.join(dir,'LICENSE'),'utf8').trim()
})
fs.writeFileSync('ui/composer-licenses.txt',notices.join('\n\n')+'\n')
console.log('Bundled local editor',metafile.outputs['ui/composer.min.js'].bytes,'bytes',notices.length,'dependency notices')
