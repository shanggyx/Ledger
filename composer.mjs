// The editor is bundled locally. No external scripts, services, plugins or language modes.
import {EditorState,Transaction,StateField} from '@codemirror/state'
import {EditorView,keymap,placeholder,WidgetType,Decoration} from '@codemirror/view'
import {history,historyKeymap,standardKeymap} from '@codemirror/commands'

function measure(text){
 const {chars,links}=InputLimits.usage(text,[])
 return {chars,links,nonempty:/\S/u.test(text)?1:0}
}
function countLines(doc,ranges){
 let nonempty=0,links=0
 for(const [first,last] of ranges){
  for(const line of doc.iterLines(first,last+1)){
   if(/\S/u.test(line))nonempty++
   if(/^[^\S\r\n]*https?:\/\//im.test(line))links+=line.match(/^[^\S\r\n]*https?:\/\//gim).length
  }
 }
 return {nonempty,links}
}
function extend(ranges,doc,from,to){
 const a=doc.lineAt(from).number,b=doc.lineAt(to).number,tail=ranges.at(-1)
 if(tail&&a<=tail[1]+1)tail[1]=Math.max(tail[1],b)
 else ranges.push([a,b])
}
function stats(doc){
 if(doc.lines===1)return measure(doc.toString())
 return {chars:InputLimits.length(doc.toString()),...countLines(doc,[[1,doc.lines]])}
}
// Only read inserted/deleted text and the logical lines it touches. Disjoint
// edits on a single line are counted once (important for history operations).
function delta(tr,previous){
 const old=tr.startState.doc,doc=tr.newDoc,removed=[],added=[]
 let chars=previous.chars
 tr.changes.iterChanges((a,b,c,d,inserted)=>{
  chars+=InputLimits.length(inserted.toString())-InputLimits.length(old.sliceString(a,b))
  extend(removed,old,a,b);extend(added,doc,c,d)
 })
 const minus=countLines(old,removed),plus=countLines(doc,added)
 return {chars,links:previous.links-minus.links+plus.links,nonempty:previous.nonempty-minus.nonempty+plus.nonempty}
}

/* Chromium can spend hundreds of milliseconds laying out a single very long
 * editable line after a caret jump. Zero-height CodeMirror block widgets give
 * it shorter visual lines without adding characters to a bill, URL or clipboard.
 * Keep existing boundaries when editing so typing doesn't redraw the suffix. */
const splitSize=960,wrapAt=4096
const graphemes=new Intl.Segmenter('zh',{granularity:'grapheme'})
class VisualBreak extends WidgetType{
 get estimatedHeight(){return 0}
 toDOM(){
  const el=document.createElement('div')
  el.className='cm-visual-split'
  el.style.cssText='height:0;overflow:hidden;pointer-events:none'
  el.setAttribute('aria-hidden','true')
  return el
 }
}
// Anchor before the following visual segment. The opposite side can cause
// Chromium to duplicate text during an IME composition next to the break.
const splitDecoration=Decoration.widget({widget:new VisualBreak(),block:true,side:-1})
function splitLongLines(doc,ranges,previous=Decoration.none){
 const points=[],spans=[]
 for(const [first,last] of ranges){
  let from=doc.line(first).from
  spans.push([from,doc.line(last).to])
  for(const text of doc.iterLines(first,last+1)){
   if(text.length>=wrapAt){
    const clusters=graphemes.segment(text)
    for(let offset=splitSize;offset<text.length-128;offset+=splitSize){
     const p=from+clusters.containing(offset).index
     if(p>from&&(!points.length||points.at(-1).from<p))points.push(splitDecoration.range(p))
    }
   }
   from+=text.length+1
  }
 }
 if(!previous.size)return points.length?Decoration.set(points):Decoration.none
 return previous.update({filterFrom:spans[0][0],filterTo:spans.at(-1)[1],
  filter:p=>!spans.some(([from,to])=>from<=p&&p<=to),add:points})
}
const longLineBreaks=StateField.define({
 create:({doc})=>doc.length<wrapAt?Decoration.none:splitLongLines(doc,[[1,doc.lines]]),
 update:(value,tr)=>{
  if(!tr.docChanged)return value
  if(tr.isUserEvent('input.type.compose'))return value.map(tr.changes)
  const doc=tr.newDoc,old=tr.startState.doc
  if(doc.length<wrapAt)return Decoration.none
  const mapped=value.map(tr.changes),ranges=[]
  tr.changes.iterChangedRanges((a,b,c,d)=>{
   const line=doc.lineAt(c),prior=old.lineAt(a)
   // Splitting, joining, or pasting several lines also affects both ends.
   if(d>line.to||b>prior.to){extend(ranges,doc,c,d);return}
   if(line.length<wrapAt&&prior.length<wrapAt)return
   let rebuild=line.length<wrapAt||d-c>splitSize/2||b-a>splitSize/2
   if(!rebuild){
    let left=line.from,right=line.to
    mapped.between(Math.max(left,c-2*splitSize),Math.min(right,d+2*splitSize),pos=>{
     if(pos<=c)left=Math.max(left,pos)
     if(pos>=d)right=Math.min(right,pos)
     if(pos>=c-3&&pos<=d+3)rebuild=true // a grapheme can now span a break
    })
    if(right-left>splitSize*1.8)rebuild=true
   }
   if(rebuild)extend(ranges,doc,c,d)
  })
  return ranges.length?splitLongLines(doc,ranges,mapped):mapped
 },
 provide:field=>EditorView.decorations.from(field)
})

export function mount(parent,config){
 const cache=new WeakMap()
 function inspect(doc){
  let result=cache.get(doc)
  if(!result){result=stats(doc);cache.set(doc,result)}
  return result
 }
 const reject=()=>config.limitReached()
 const sizeFilter=EditorState.transactionFilter.of(tr=>{
  if(!tr.docChanged)return tr
  const size=delta(tr,inspect(tr.startState.doc))
  if(size.chars>config.limit){reject();return []}
  cache.set(tr.newDoc,size)
  return tr
 })
 const replace=(view,text,event)=>{
  if(text.length>3*config.limit){reject();return}
  view.dispatch({...view.state.replaceSelection(text.replace(/\r\n?/g,'\n')),userEvent:event,scrollIntoView:true})
 }
 const handlers=EditorView.domEventHandlers({
  keydown(e,v){
   if(e.key!=='Enter'||e.isComposing||e.keyCode===229||v.compositionStarted)return false
   if(!e.repeat){
    if(e.shiftKey)replace(v,'\n','input.type')
    else config.submit()
   }
   return true
  },
  paste(e,v){
   const data=e.clipboardData
   if(!data)return false
   if(data.files.length)config.attach(data.files)
   else{
    const text=data.getData('text/plain')||data.getData('text/uri-list')
    if(text)replace(v,text,'input.paste')
   }
   return true
  },
  beforeinput(e,v){
   if(e.inputType!=='insertText'||!e.cancelable||e.isComposing||!e.data||e.data.length<64)return false
   replace(v,e.data,'input.type')
   return true
  },
  drop(e){
   if(e.dataTransfer?.files.length){e.stopPropagation();config.attach(e.dataTransfer.files);return true}
   return false
  }
 })
 let snapshot,materialized
 const view=new EditorView({
  parent,doc:config.text,
  extensions:[
   EditorView.lineWrapping,longLineBreaks,
   EditorView.contentAttributes.of({id:'input',role:'textbox','aria-label':'记账内容','aria-multiline':'true',spellcheck:'false',autocapitalize:'off',autocomplete:'off',autocorrect:'off'}),
   placeholder(config.hint),sizeFilter,handlers,
   history({minDepth:40,newGroupDelay:500}),
   keymap.of([...historyKeymap,...standardKeymap.filter(k=>k.key!=='Enter')]),
   EditorView.updateListener.of(u=>{if(u.docChanged)config.onChange(inspect(u.state.doc))})
  ]
 })
 // Let the browser finish the active IME composition before saving.
 const onEnd=()=>queueMicrotask(()=>{if(parent.isConnected)config.onSettled()})
 view.contentDOM.addEventListener('compositionend',onEnd)
 function read(){
  const doc=view.state.doc
  if(snapshot!==doc){materialized=doc.toString();snapshot=doc}
  return materialized
 }
 return {
  read,stats:()=>inspect(view.state.doc),focus:()=>view.focus(),
  get composing(){return view.compositionStarted},
  get selection(){return view.state.selection.main},
  get length(){return view.state.doc.length},
  set(text){
   view.dispatch({changes:{from:0,to:view.state.doc.length,insert:text},selection:{anchor:0},annotations:Transaction.addToHistory.of(false)})
  },
  place(anchor,head=anchor){
   view.dispatch({selection:{anchor,head},scrollIntoView:true})
   view.focus()
  },
  destroy(){view.contentDOM.removeEventListener('compositionend',onEnd);view.destroy()}
 }
}
