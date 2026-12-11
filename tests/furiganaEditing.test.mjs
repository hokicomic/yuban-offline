import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const compiled=await build({entryPoints:[fileURLToPath(new URL('../FuriganaView.jsx',import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node',packages:'external'});
function harness({hidden=false,storage=new Map(),blockLocalStorage=false,indexedDB,notificationFails=false,text='日本人',originalReading='にっぽんじん',primaryFails=false}={}){
 const slots=[],effects=[],bus=new EventTarget();bus.innerWidth=390;
 if(notificationFails)bus.dispatchEvent=()=>{throw Error("Notification failed");};
 let cursor=0,dirty=false;
 const memo=(fn,deps)=>{const i=cursor++,old=slots[i];if(!old || deps.some((v,j)=>!Object.is(v,old.deps[j]))){slots[i]={value:fn(),deps};}return slots[i].value;};
 const react={Fragment:Symbol('fragment'),createElement:(type,props,...children)=>({type,props:{...props,children:children.flat(Infinity)}}),
  useRef:value=>memo(()=>({current:value}),[]),useMemo:memo,
  useState:initial=>{const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],value=>{const next=typeof value==='function'?value(slots[i]):value;if(!Object.is(next,slots[i])){slots[i]=next;dirty=true;}}]},
  useEffect:(fn,deps)=>memo(()=>{effects.push(fn)},deps)};
 const module={exports:{}};
 class DictionaryWorker {
  constructor(url){this.supplemental=url.includes('furigana-kanji-worker.js');}
  terminate(){}
  postMessage({id,text,lookup,characters}){
   if(this.supplemental){
    const variants={数:['スウ','カズ'],日:['ジツ','ニチ']};
    queueMicrotask(()=>this.onmessage({data:{id,readings:characters.map(character=>variants[character] || [])}}));
    return;
   }
   if(primaryFails){
    queueMicrotask(()=>this.onmessage({data:{id,error:'離線字典載入逾時，可稍後再試'}}));
    return;
   }
   const readings={
    日本人:['ニホンジン','にほんじん','ニッポンジン','*'],
    数:['スウ','カズ'],
    日:['ヒ','ニチ'],
   }[text] || [];
   queueMicrotask(()=>this.onmessage({data:lookup?{id,readings}:{id,tokens:[]}}));
  }
 }
 new Function('require','module','exports','localStorage','window','Worker','location','document','indexedDB',compiled.outputFiles[0].text)(
  name=>name==='react'?react:require(name),module,module.exports,{getItem:key=>storage.get(key),setItem:(key,value)=>{if(blockLocalStorage)throw new DOMException('Storage full','QuotaExceededError');storage.set(key,value);}},bus,
  DictionaryWorker,{protocol:'file:'},{baseURI:'file:///yuban/index.html'},indexedDB);
 const annotations=originalReading?[{start:0,end:text.length,base:text,reading:originalReading,source:'original'}]:[];
 const props={text,hidden,settings:{enabled:true,document:{text,annotations}}};
 let tree;
 const render=()=>{for(let n=0;n<8;n++){cursor=0;dirty=false;tree=module.exports.FuriganaView(props);for(const fn of effects.splice(0))fn();if(!dirty)break;}return tree;};
 const nodes=(node=tree)=>node&&typeof node==='object'?[node,...(node.props?.children||[]).flatMap(child=>nodes(child))]:[];
 const find=predicate=>nodes().find(predicate);
 const click=node=>{node.props.onClick({stopPropagation(){}});render();};
 const input=()=>find(n=>n.type==='input');
 const key=(value,{composing=false,tagName='INPUT'}={})=>{const editor=find(n=>n.props?.['data-furigana-editor']!==undefined);editor.props.onKeyDown({key:value,nativeEvent:{isComposing:composing},target:{value:input()?.props.value,tagName},stopPropagation(){},preventDefault(){}});render();};
 render();
 return {find,click,input,key,storage,render,tree:()=>tree,change:value=>{input().props.onChange({target:{value}});render()},open:()=>click(find(n=>n.props?.['data-furigana-reading']!==undefined))};
}
test('clicking a reading creates its editor within rt; Enter saves without an icon or trailing editor',()=>{
 const h=harness();h.open();assert.ok(h.input());assert.ok(h.find(n=>n.type==='rt').props.children.some(n=>n.props?.['data-furigana-editor']!==undefined));
 h.change('にほんじん');h.key('Enter');assert.equal(h.input(),undefined);assert.match([...h.storage.values()][0],/にほんじん/);
});
test('IME confirmation does not prematurely save, and Escape never commits via a later blur',()=>{
 const h=harness();h.open();h.change('にほんじん');h.input().props.onCompositionStart();h.key('Enter',{composing:true});assert.ok(h.input());assert.equal(h.storage.size,0);
 h.input().props.onCompositionEnd();const oldInput=h.input();h.key('Escape');oldInput.props.onBlur({currentTarget:{value:'にほんじん',parentElement:{contains:()=>false}},relatedTarget:null});assert.equal(h.storage.size,0);
});
test('invalid reading stays editable; valid blur saves; toolbar Enter does not submit the wrong action',()=>{
 const h=harness();h.open();h.change('abc');h.key('Enter');assert.ok(h.input());assert.equal(h.storage.size,0);
 h.change('にほんじん');h.key('Enter',{tagName:'BUTTON'});assert.ok(h.input());assert.equal(h.storage.size,0);
 h.input().props.onBlur({currentTarget:{value:'にほんじん',parentElement:{contains:()=>false}},relatedTarget:null});h.render();assert.equal(h.input(),undefined);assert.match([...h.storage.values()][0],/にほんじん/);
});
test('blank readings remain hidden until clicked and can be edited at the same hint position',()=>{
 const h=harness({hidden:true});assert.equal(h.find(n=>n.props?.['data-furigana-reading']!==undefined),undefined);h.click(h.find(n=>n.props?.['data-furigana-reveal']!==undefined));h.open();assert.ok(h.input());h.change('ニホンジン');h.key('Enter');assert.match([...h.storage.values()][0],/にほんじん/);
});
test('dictionary candidates can be selected and manual input stays available',async()=>{
 const h=harness();h.open();assert.ok(h.input());
 assert.ok(h.find(n=>n.props.children.includes('查詢讀音中…')));
 await new Promise(resolve=>setImmediate(resolve));h.render();
 assert.ok(h.input());
 assert.ok(h.find(n=>n.props['aria-label']==='採用讀音 にっぽんじん'));
 const candidate=h.find(n=>n.props['aria-label']==='採用讀音 にほんじん');
 assert.ok(candidate);h.click(candidate);
 assert.equal(h.input(),undefined);assert.match([...h.storage.values()][0],/にほんじん/);
 h.open();h.change('にほんのひと');h.key('Enter');
 assert.match([...h.storage.values()][0],/にほんのひと/);
});
test('unknown compounds let learners choose each kanji reading and save the combination without typing',async()=>{
 const options={text:'数日',originalReading:''};
 const h=harness(options);
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 await flush();h.render();
 h.open();await flush();h.render();
 assert.equal(h.input().props.value,'');
 const pick=(label)=>h.click(h.find(n=>n.props['aria-label']===label));
 pick('第 2 字 日 選 じつ');
 assert.equal(h.input().props.value,'');
 assert.equal(h.storage.size,0);
 pick('第 1 字 数 選 すう');
 assert.equal(h.input().props.value,'すうじつ');
 pick('第 2 字 日 選 にち');
 assert.equal(h.input().props.value,'すうにち');
 pick('第 2 字 日 選 じつ');
 h.click(h.find(n=>n.type==='button' && n.props.children.includes('保存')));
 assert.equal(h.input(),undefined);
 assert.equal(h.find(n=>n.props['data-furigana-reading']!==undefined).props.children[0],'すうじつ');
 const reopened=harness({...options,storage:h.storage});
 await flush();reopened.render();
 assert.equal(reopened.find(n=>n.props['data-furigana-reading']!==undefined).props.children[0],'すうじつ');
});
test('primary dictionary failure leaves the reading controls visible after cancel and still offers kanji choices',async()=>{
 const h=harness({text:'数日',originalReading:'',primaryFails:true});
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 const timeout=()=>h.find(n=>n.props?.children.includes('離線字典載入逾時，可稍後再試'));
 await flush();h.render();
 assert.ok(timeout());
 h.open();await flush();h.render();
 assert.ok(h.find(n=>n.props['aria-label']==='第 2 字 日 選 じつ'));
 h.key('Escape');
 assert.ok(timeout());
 assert.equal(h.find(n=>n.props['aria-label']==='更正数日讀音').props.children[0],'補讀音');
 assert.equal(h.storage.size,0);
 h.open();await flush();h.render();
 h.input().props.onBlur({currentTarget:{value:'',parentElement:{contains:()=>false}},relatedTarget:null});
 h.render();
 assert.ok(timeout());
 assert.equal(h.storage.size,0);
});
test('one-click readings survive a full localStorage and are restored from IndexedDB after reopening',async()=>{
 const records=new Map(),indexedDB={open(){
  const request={};
  queueMicrotask(()=>{
   request.result={close(){},transaction(){
    const tx={objectStore:()=>({
     get(key){const read={};queueMicrotask(()=>{read.result=records.get(key);read.onsuccess();tx.oncomplete();});return read;},
     put(value,key){records.set(key,structuredClone(value));},
    })};
    return tx;
   }};
   request.onsuccess();
  });
  return request;
 }};
 const h=harness({blockLocalStorage:true,indexedDB});h.open();
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 await flush();h.render();
 h.click(h.find(n=>n.props['aria-label']==='採用讀音 にほんじん'));
 assert.equal(h.input(),undefined);
 assert.ok(h.find(n=>n.props['data-furigana-source']==='manual'));
 await flush();h.render();
 assert.match(JSON.stringify([...records.values()]),/にほんじん/);
 h.open();await flush();h.render();h.click(h.find(n=>n.props['aria-label']==='採用讀音 にっぽんじん'));
 assert.equal(h.input(),undefined);
 await flush();
 assert.match(JSON.stringify([...records.values()]),/にっぽんじん/);
 const reopened=harness({blockLocalStorage:true,indexedDB});await flush();reopened.render();
 assert.equal(reopened.find(n=>n.props['data-furigana-reading']!==undefined).props.children[0],'にっぽんじん');
});
test('dispatch failures cannot prevent applying a reading and blocked storage reports the session-only result',()=>{
 const h=harness({notificationFails:true});h.open();h.change('にほんじん');h.key('Enter');
 assert.equal(h.input(),undefined);assert.match([...h.storage.values()][0],/にほんじん/);
 const blocked=harness({blockLocalStorage:true});blocked.open();blocked.change('にほんじん');blocked.key('Enter');
 assert.equal(blocked.input(),undefined);
 assert.ok(blocked.find(n=>n.props?.children.includes('讀音已套用至本次工作階段，瀏覽器無法永久保存。')));
});
test('copy omits annotation and hint nodes while preserving base text and line breaks',()=>{
 const module={exports:{}};
 new Function('require','module','exports',compiled.outputFiles[0].text)(require,module,module.exports);
 const {copySelectionWithoutRuby}=module.exports;
 const text=value=>({nodeType:3,nodeValue:value});
 const element=(nodeName,...childNodes)=>{
  const node={nodeName,childNodes};
  childNodes.forEach(child=>{
   child.remove=()=>child.replaceWith();
   child.replaceWith=(...replacement)=>childNodes.splice(childNodes.indexOf(child),1,...replacement);
  });
  return node;
 };
 const ruby=element('RUBY',element('STRONG',text('今日')),element('RT',text('きょう')));
 const hint=element('SPAN',text('讀音'));
 const fragment=element('#document-fragment',element('DIV',ruby,text('は、晴れ。')),element('DIV',hint,text('明日も晴れ。')));
 fragment.querySelectorAll=selector=>selector==='ruby'?[ruby]:[ruby.childNodes[1],hint];
 const serialize=node=>node.nodeType===3?node.nodeValue:
  (node===fragment?'':'<'+node.nodeName.toLowerCase()+'>')+node.childNodes.map(serialize).join('')+
  (node===fragment?'':'</'+node.nodeName.toLowerCase()+'>');
 const data=new Map();
 let prevented=false,copy;
 const ownerDocument={
  getSelection:()=>({rangeCount:1,getRangeAt:()=>({cloneContents:()=>fragment})}),
  createElement:()=>({content:{append:value=>{copy=value;}},get innerHTML(){return serialize(copy);}})
 };
 copySelectionWithoutRuby({currentTarget:{ownerDocument,contains:()=>true},
  clipboardData:{setData:(type,value)=>data.set(type,value)},preventDefault(){prevented=true;}});
 assert.equal(prevented,true);
 assert.equal(data.get('text/plain'),'今日は、晴れ。\n明日も晴れ。');
 assert.equal(data.get('text/html'),'<div><strong>今日</strong>は、晴れ。</div><div>明日も晴れ。</div>');
});
