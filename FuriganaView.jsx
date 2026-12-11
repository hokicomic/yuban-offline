import React, {useState,useEffect,useRef,useMemo} from 'react';
import {buildFuriganaReadings,borrowNumericCounterRuby,originalReadingsForText,projectAlignedRuby,loadJapaneseTokenizer,lookupJapaneseEditorCandidates,rubyReadingValid,toHiragana} from './furigana.js';
const rubyKey=text=>{let hash=2166136261;for(const ch of text)hash=Math.imul(hash^ch.codePointAt(0),16777619);return (hash>>>0).toString(16)+':'+text.length;};

// Copy selected base text and preserve line breaks and inline formatting.
// Work on a detached copy so the visible annotations and selection stay put.
export const copySelectionWithoutRuby = event => {
 const root=event.currentTarget,doc=root.ownerDocument;
 if(event.defaultPrevented || !event.clipboardData || event.target?.closest?.('input,textarea,[contenteditable="true"]'))return;
 const selection=doc.getSelection?.();
 if(!selection?.rangeCount || selection.isCollapsed)return;
 const range=selection.getRangeAt(0);
 if(!root.contains(range.commonAncestorContainer))return;
 const fragment=range.cloneContents();
 const annotations=fragment.querySelectorAll('rt,rp,rtc,[data-furigana-copy-ignore]');
 if(!annotations.length)return;
 annotations.forEach(node=>node.remove());
 fragment.querySelectorAll('ruby').forEach(node=>node.replaceWith(...node.childNodes));
 const blocks=/^(?:DIV|P|SECTION|LI|TR|H[1-6]|BLOCKQUOTE|PRE)$/u;
 let plain='',lineBreak=false;
 const read=node=>{
  if(node.nodeType===3 && node.nodeValue){
   if(lineBreak && plain && !plain.endsWith('\n'))plain+='\n';
   plain+=node.nodeValue;
   lineBreak=false;
   return;
  }
  if(node.nodeName==='BR'){plain+='\n';lineBreak=false;return;}
  if(blocks.test(node.nodeName))lineBreak=true;
  node.childNodes.forEach(read);
  if(blocks.test(node.nodeName))lineBreak=true;
 };
 read(fragment);
 const template=doc.createElement('template');
 template.content.append(fragment);
 event.clipboardData.setData('text/plain',plain);
 event.clipboardData.setData('text/html',template.innerHTML);
 event.preventDefault();
};

const emptyRubyDocument={text:'',annotations:[]};
const rubySessionOverrides=new Map();
const rubyPendingWrites=new Map();
const rubyStorageEvent='yuban-furigana-changed';

const readLocalRubyOverrides=key=>{
 try{return JSON.parse(localStorage.getItem(key) || '{}') || {};}
 catch(_){return {};}
};

const accessRubyBackup=(key,update)=>new Promise((resolve,reject)=>{
 const request=indexedDB.open('yuban-furigana-overrides',1);
 request.onupgradeneeded=()=>request.result.createObjectStore('overrides');
 request.onerror=()=>reject(request.error);
 request.onblocked=()=>reject(Error('Furigana storage unavailable'));
 request.onsuccess=()=>{
  const db=request.result;
  let tx;
  try {tx=db.transaction('overrides',update?'readwrite':'readonly');}
  catch(error){db.close();reject(error);return;}
  const store=tx.objectStore('overrides'),read=store.get(key);
  let result;
  read.onsuccess=()=>{
   result=update?update(read.result):read.result;
   if(update)store.put(result,key);
  };
  tx.oncomplete=()=>{db.close();resolve(result);};
  tx.onabort=()=>{db.close();reject(tx.error);};
 };
});

const updateRubyOverride=(overrides,key,value)=>{
 const next={...overrides};
 if(value)next[key]=value;
 else delete next[key];
 return next;
};
const notifyRubyOverride=key=>{
 try {window.dispatchEvent(new CustomEvent(rubyStorageEvent,{detail:key}));}
 catch(_){/* Storage and the active view do not depend on notification. */}
};
const persistRubyOverride=(key,position,value)=>{
 const writeLocal=()=>{
  const next=updateRubyOverride(readLocalRubyOverrides(key),position,value);
  localStorage.setItem(key,JSON.stringify(next));
  return next;
 };
 if(typeof indexedDB==='undefined')return writeLocal();
 const previous=rubyPendingWrites.get(key);
 const task=(previous || Promise.resolve()).catch(()=>{}).then(async()=>{
  let backup;
  try {backup=await accessRubyBackup(key);}
  catch(_){return writeLocal();}
  if(backup===undefined){
   try{return writeLocal();}
   catch(_){/* Fall back to IndexedDB when this origin cannot write localStorage. */}
  }
  return accessRubyBackup(key,persisted=>updateRubyOverride(persisted ?? readLocalRubyOverrides(key),position,value));
 });
 rubyPendingWrites.set(key,task);
 const finish=()=>{if(rubyPendingWrites.get(key)===task)rubyPendingWrites.delete(key);};
 task.then(finish,finish);
 return task;
};

export const FuriganaView = ({text,settings,hidden=false,contextText=null,contextOffset=0, referenceRanges=null,renderText=(value)=>value}) => {
 const source=String(text || ''),originalDocument=settings?.document || emptyRubyDocument;
 const documentData=useMemo(()=>{
  if(!referenceRanges?.length && contextText===null)return originalDocument;
  const context=contextText ?? source,start=contextText===null?0:contextOffset;
  const annotations=referenceRanges?.length?projectAlignedRuby(context,originalDocument,referenceRanges):originalReadingsForText(context,originalDocument);
  return {text:source,libraryAnnotations:originalDocument.annotations,projectedAnnotations:annotations
    .filter(item=>item.start>=start && item.end<=start+source.length)
    .map(item=>({...item,start:item.start-start,end:item.end-start}))};
 },[originalDocument,source,contextText,contextOffset,referenceRanges]);
 const enabled=Boolean(settings?.enabled),host=useRef(null),editingRef=useRef(null),composingEdit=useRef(false);
 const [revealed,setRevealed]=useState(false),[visible,setVisible]=useState(false),[analysis,setAnalysis]=useState(null),[analysisFailure,setAnalysisFailure]=useState(null),[error,setError]=useState(''),[revision,setRevision]=useState(0),[saveNotice,setSaveNotice]=useState(null),[editing,setEditing]=useState(null),[editValue,setEditValue]=useState(''),[editorSide,setEditorSide]=useState('left');
 const context=contextText ?? source,documentAt=originalDocument.text.indexOf(context);
 const documentOffset=context && documentAt>=0 && originalDocument.text.indexOf(context,documentAt+1)<0?documentAt+contextOffset:null;
 const storageKey='yuban-furigana:'+rubyKey(originalDocument.text)+':'+(documentOffset!==null?'document':rubyKey(context)+':'+contextOffset+':'+rubyKey(source));
 const revealKey=storageKey+':'+documentOffset+':'+contextOffset+':'+source;
 const active=hidden?revealed===revealKey:enabled;
 useEffect(()=>{setRevealed(false);setError('');setEditing(null);editingRef.current=null;composingEdit.current=false;},[source,storageKey,hidden,documentOffset,contextOffset]);
 useEffect(()=>{
  if(!active)return;
  if(typeof IntersectionObserver==='undefined'){setVisible(true);return;}
  const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){setVisible(true);observer.disconnect();}},{rootMargin:'120px'});
  if(host.current)observer.observe(host.current);return ()=>observer.disconnect();
 },[active,source]);
 const originals=useMemo(()=>originalReadingsForText(source,documentData),[source,documentData]);
 const needsDictionary=Array.from(source.matchAll(/\p{Script=Han}/gu)).some(match=>!originals.some(item=>match.index>=item.start && match.index<item.end));
 const tokens=analysis?.context===context?analysis.tokens:null;
 const analysisError=analysisFailure?.context===context?analysisFailure.message:'';
 useEffect(()=>{
  if(!active || !visible || !needsDictionary || tokens)return;
  let cancelled=false;
  loadJapaneseTokenizer().then(dictionary=>dictionary.tokenize(context)).then(result=>{
   if(cancelled)return;
   setAnalysis({context,tokens:result});
   setAnalysisFailure(null);
  }).catch(reason=>{if(!cancelled)setAnalysisFailure({context,message:reason.message});});
  return ()=>{cancelled=true;};
 },[active,visible,needsDictionary,context,tokens]);
 const tokenizer=useMemo(()=>{
  if(!tokens)return null;
  const start=contextText===null?0:contextOffset,end=start+source.length;
  const projected=tokens.flatMap(token=>{
   const at=token.word_position-1,last=at+token.surface_form.length;
   if(token.unresolvedCompound && at<end && last>start){
    const clippedStart=Math.max(start,at),clippedEnd=Math.min(end,last);
    return [{...token,surface_form:source.slice(clippedStart-start,clippedEnd-start),word_position:clippedStart-start+1}];
   }
   return at>=start && last<=end?[{...token,word_position:at-start+1}]:[];
  });
  const numericReferenceReadings=borrowNumericCounterRuby(context,originalDocument,tokens)
   .filter(item=>item.start>=start && item.end<=end)
   .map(item=>({...item,start:item.start-start,end:item.end-start}));
  return {tokenize:()=>projected,numericReferenceReadings};
 },[tokens,context,contextText,contextOffset,source,originalDocument]);
 useEffect(()=>{
  const changed=event=>{if(event.detail===storageKey)setRevision(n=>n+1);};window.addEventListener(rubyStorageEvent,changed);return ()=>window.removeEventListener(rubyStorageEvent,changed);
 },[storageKey]);
 useEffect(()=>{
  if(!active || typeof indexedDB==='undefined' || rubySessionOverrides.has(storageKey))return;
  let cancelled=false;
  accessRubyBackup(storageKey).then(value=>{
   if(!cancelled && value!==undefined && !rubySessionOverrides.has(storageKey)){
    rubySessionOverrides.set(storageKey,value);
    setRevision(n=>n+1);
   }
  }).catch(()=>{});
  return ()=>{cancelled=true;};
 },[active,storageKey]);
 const overrides=useMemo(()=>rubySessionOverrides.get(storageKey) ?? readLocalRubyOverrides(storageKey),[storageKey,revision]);
 const localOverrides=useMemo(()=>documentOffset===null?overrides:Object.fromEntries(Object.entries(overrides).map(([key,value])=>{const colon=key.indexOf(':');return [(Number(key.slice(0,colon))-documentOffset)+key.slice(colon),value];})),[overrides,documentOffset]);
 const readings=useMemo(()=>buildFuriganaReadings(source,documentData,tokenizer,localOverrides),[source,documentData,tokenizer,localOverrides]);
 const [dictionaryCandidates,setDictionaryCandidates]=useState(null);
 const [characterChoices,setCharacterChoices]=useState([]);
 const [lookupVersion,setLookupVersion]=useState(0);
 useEffect(()=>{
  if(!editing)return;
  let cancelled=false;
  lookupJapaneseEditorCandidates(editing.base).then(result=>{
   if(!cancelled)setDictionaryCandidates({item:editing,...result});
  }).catch(()=>{if(!cancelled)setDictionaryCandidates({item:editing,readings:[],parts:[],unavailable:true});});
  return ()=>{cancelled=true;};
 },[editing,lookupVersion]);
 const edit=item=>{
  setDictionaryCandidates(null);
  setCharacterChoices([]);
  editingRef.current=item;
  composingEdit.current=false;
  setEditing(item);
  setEditValue(item.reading || '');
 };
 const chooseCharacter=(index,reading)=>{
  const next=Array.from(dictionaryCandidates.parts,(_,at)=>at===index?reading:characterChoices[at] || '');
  setCharacterChoices(next);
  if(next.every(Boolean))setEditValue(next.join(''));
 };
 const cancelEdit=()=>{editingRef.current=null;setEditing(null);setError('');};
 const saveEdit=(value=editValue)=>{
  const item=editingRef.current;if(!item)return;
  if(value.trim() && !rubyReadingValid(value)){setError('請輸入平假名或片假名讀音');return;}
  const position=(item.start+(documentOffset ?? 0))+':'+item.base;
  const reading=toHiragana(value.trim());
  const next=updateRubyOverride(rubySessionOverrides.get(storageKey) ?? overrides,position,reading);
  rubySessionOverrides.set(storageKey,next);
  editingRef.current=null;
  setEditing(null);
  setError('');
  setSaveNotice(null);
  setRevision(n=>n+1);
  const warn=()=>{
   if(rubySessionOverrides.get(storageKey)===next)setSaveNotice({key:storageKey,text:'讀音已套用至本次工作階段，瀏覽器無法永久保存。'});
  };
  try {
   Promise.resolve(persistRubyOverride(storageKey,position,reading)).then(persisted=>{
    if(rubySessionOverrides.get(storageKey)!==next)return;
    rubySessionOverrides.set(storageKey,persisted);
    notifyRubyOverride(storageKey);
   },warn);
  } catch(_){warn();}
  // A notification failure must not affect the edited view or persistence.
  notifyRubyOverride(storageKey);
 };
 if(!/\p{Script=Han}/u.test(source))return hidden?null:renderText(source,0);
 if(!active)return hidden?<button type="button" data-furigana-reveal data-furigana-copy-ignore onPointerDown={event=>event.preventDefault()} onClick={event=>{event.stopPropagation();setRevealed(revealKey);}} aria-label="點擊顯示本格讀音" className="text-slate-500" style={{fontSize:'0.45em',lineHeight:1}}>讀音</button>:source;
 const unknown=[...source.matchAll(/[\p{Script=Han}々]+/gu)].filter(match=>!readings.some(item=>match.index<item.end && match.index+match[0].length>item.start));
 const unknownItems=(!needsDictionary || tokenizer || analysisError)?unknown.map(match=>({start:match.index,end:match.index+match[0].length,base:match[0],reading:'',source:'manual'})):[];
 const readingControl=item=>editing?.start===item.start?<span data-furigana-editor style={{position:'relative',display:'inline-block',fontSize:'inherit',lineHeight:1.15}} onClick={event=>event.stopPropagation()} onKeyDown={event=>{
  event.stopPropagation();if(composingEdit.current || event.nativeEvent.isComposing || event.keyCode===229)return;
  if(event.key==='Escape'){event.preventDefault();cancelEdit();}
  if(event.key==='Enter' && event.target.tagName==='INPUT'){event.preventDefault();saveEdit(event.target.value);}
 }}>
  <input aria-label={`更正${item.base}讀音`} data-furigana-edit-input autoFocus value={editValue} onFocus={event=>{event.currentTarget.select();setEditorSide(window.innerWidth-event.currentTarget.getBoundingClientRect().left<180?'right':'left');}}
   onChange={event=>{setCharacterChoices([]);setEditValue(event.target.value);}} onCompositionStart={()=>{composingEdit.current=true;}} onCompositionEnd={()=>{composingEdit.current=false;}}
   onBlur={event=>{
    if(editingRef.current!==editing || composingEdit.current || event.currentTarget.parentElement?.contains(event.relatedTarget))return;
    if(event.currentTarget.value===(editingRef.current?.reading || ''))cancelEdit();
    else saveEdit(event.currentTarget.value);
   }}
   style={{font:'inherit',lineHeight:1.15,width:`${Math.max(3,Array.from(editValue).length+1)}em`,maxWidth:'70vw',padding:'0 0.15em',border:'1px solid #60a5fa',borderRadius:3,background:'#eff6ff',color:'#0f172a'}}/>
  <span role="group" aria-label="讀音編輯操作" style={{position:'absolute',top:'100%',left:editorSide==='left'?0:undefined,right:editorSide==='right'?0:undefined,display:'flex',flexWrap:'wrap',gap:6,width:'max-content',maxWidth:'min(20rem, calc(100vw - 24px))',padding:4,whiteSpace:'nowrap',fontSize:12,lineHeight:1.3,background:'white',border:'1px solid #93c5fd',borderRadius:4,zIndex:90,boxShadow:'0 2px 5px #0002'}} onPointerDown={event=>event.preventDefault()}>
   <span role="group" aria-label="離線字典候選" style={{display:'flex',flexWrap:'wrap',gap:6,whiteSpace:'normal',maxHeight:'30vh',overflowY:'auto',flexBasis:'100%'}}>
    {dictionaryCandidates?.item!==editing ? <span role="status">查詢讀音中…</span> :
     dictionaryCandidates.readings.length ? dictionaryCandidates.readings.map(reading=><button type="button" key={reading} lang="ja"
      aria-label={`採用讀音 ${reading}`} style={{border:'1px solid #93c5fd',borderRadius:3,padding:'0.15em 0.5em',background:'#eff6ff'}}
      onClick={()=>saveEdit(reading)}>{reading}</button>) :
     dictionaryCandidates.parts.some(part=>part.readings.length) ? <>
      <span role="status" style={{flexBasis:'100%'}}>{dictionaryCandidates.unavailable?'可先逐字選讀音後保存。':'整詞未收錄。可逐字選讀音後保存。'}</span>
      {dictionaryCandidates.parts.map(({base,readings},index)=><span key={index} role="group"
       aria-label={`第 ${index+1} 字 ${base} 的讀音`} style={{display:'flex',flexWrap:'wrap',alignItems:'center',gap:4,flexBasis:'100%'}}>
       <b lang="ja">{base}</b>
       {readings.length?readings.map(reading=><button type="button" key={reading} lang="ja"
        aria-label={`第 ${index+1} 字 ${base} 選 ${reading}`} aria-pressed={characterChoices[index]===reading}
        style={{border:'1px solid #93c5fd',borderRadius:3,padding:'0.15em 0.5em',background:characterChoices[index]===reading?'#bfdbfe':'#eff6ff'}}
        onClick={()=>chooseCharacter(index,reading)}>{reading}</button>):<span>此字無候選，可自行輸入整詞</span>}
      </span>)}
     </> : dictionaryCandidates.unavailable ? <>
      <span role="status">離線字典暫時無法使用，可自行輸入</span>
      <button type="button" onClick={()=>{setDictionaryCandidates(null);setLookupVersion(n=>n+1);}}>重新查詢</button>
     </> : <span role="status">字典未收錄，可自行輸入</span>}
   </span>
   <button type="button" onClick={()=>saveEdit()}>保存</button><button type="button" onClick={()=>saveEdit('')}>恢復來源</button><button type="button" onClick={cancelEdit}>取消</button>
   {error && <span role="status" style={{whiteSpace:'normal',minWidth:80,maxWidth:160}}>{error}</span>}
  </span>
 </span>:<button type="button" data-furigana-reading aria-label={`更正${item.base}讀音`} title={`讀音來源：${item.source==='original'?(item.origin==='same-word'?'原文同詞（其他位置）':item.origin==='counter-context'?'原文相同數量與上下文':'原文對應位置'):item.source==='manual'?'手動更正':'離線字典推測'}；點擊原位編輯`}
  onClick={event=>{event.stopPropagation();edit(item);}} style={{font:'inherit',color:'inherit',lineHeight:'inherit',padding:0,border:0,background:'transparent',cursor:'text'}}>{item.reading || '補讀音'}</button>;
 const nodes=[];let cursor=0;
 for(const item of [...readings,...unknownItems].sort((a,b)=>a.start-b.start)){
  if(item.start>cursor)nodes.push(renderText(source.slice(cursor,item.start),cursor));
  nodes.push(<ruby key={item.start} data-furigana-source={item.source} style={{rubyPosition:'over',rubyAlign:'center'}}><span style={{display:'ruby-base'}}>{renderText(item.base,item.start)}</span><rt style={{textAlign:'center',fontSize:'0.5em',fontWeight:400,lineHeight:1.15}}>{readingControl(item)}</rt></ruby>);cursor=item.end;
 }
 if(cursor<source.length)nodes.push(renderText(source.slice(cursor),cursor));
 return <span ref={host} data-furigana-view data-furigana-copy-ignore={hidden || undefined} style={{lineHeight:1.9}}>
  {hidden?<span style={{fontSize:'0.55em',fontWeight:400}}>{readings.length?readings.map(item=><React.Fragment key={item.start}>{readingControl(item)}{' '}</React.Fragment>):unknownItems.length?readingControl(unknownItems[0]):tokenizer?'讀音未收錄':'讀音載入中…'}</span>:nodes}
  {analysisError && !editing && <span role="status" style={{fontSize:'0.5em'}}>{analysisError}</span>}
  {saveNotice?.key===storageKey && <span role="status" style={{fontSize:'0.5em'}}>{saveNotice.text}</span>}
  {hidden && <button type="button" aria-label="隱藏本格讀音" onClick={event=>{event.stopPropagation();cancelEdit();setRevealed(false);}} style={{fontSize:'0.4em'}}>隱藏</button>}
 </span>;
};
