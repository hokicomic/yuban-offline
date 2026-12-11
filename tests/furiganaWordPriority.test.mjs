import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url);
const api=await import('data:text/javascript;base64,'+Buffer.from(readFileSync(new URL('../furigana.js',import.meta.url),'utf8')).toString('base64'));
const worker=vm.createContext({self:{},URL,importScripts(){}});
const {enrich,lookup}=vm.runInContext(readFileSync(new URL('../furigana-worker.js',import.meta.url),'utf8')+
 '\n({enrich:enrichJapaneseReadingTokens,lookup:lookupJapaneseReadings})',worker);
const dictionary=await new Promise((resolve,reject)=>require('kuromoji').builder({dicPath:fileURLToPath(new URL('../assets/kuromoji/dict/',import.meta.url))}).build((e,t)=>e?reject(e):resolve(t)));
const analyze=text=>{const tokens=enrich(text,dictionary);return {tokenize:()=>tokens};};
const readings=(text,raw='',overrides={})=>api.buildFuriganaReadings(text,api.parseRubyDocument(raw),analyze(text),overrides);
test('the offline trie returns exact dictionary readings including one-kanji entries',()=>{
 const values=Array.from(lookup('日',dictionary));
 assert.ok(values.includes('ニチ'));
 assert.ok(values.includes('ヒ'));
 assert.equal(new Set(values).size,values.length);
 assert.deepEqual(Array.from(lookup('日🐻',dictionary)),[]);
});
test('the separate kanji worker returns missing editor candidates without changing automatic readings',()=>{
 let result;
 const supplemental=vm.createContext({self:{postMessage:value=>{result=value;}}});
 supplemental.importScripts=path=>vm.runInContext(readFileSync(new URL('../'+path,import.meta.url),'utf8'),supplemental);
 vm.runInContext(readFileSync(new URL('../furigana-kanji-worker.js',import.meta.url),'utf8'),supplemental);
 assert.deepEqual(Array.from(lookup('数日',dictionary)),[]);
 assert.ok(!Array.from(lookup('日',dictionary)).includes('ジツ'));
 supplemental.self.onmessage({data:{id:7,characters:['数','日','🦊']}});
 assert.equal(result.id,7);
 assert.ok(result.readings[0].includes('スウ'));
 assert.ok(result.readings[1].includes('ジツ'));
 assert.equal(result.readings[2].length,0);
 assert.ok(!readings('これは1月の最初の数日のことです。').some(item=>['数','日','数日'].includes(item.base)));
});
test('今日 receives its full contextual dictionary reading instead of imported 今 and 日 ruby',()=>{
 const doc=api.parseRubyDocument('｜今《いま》もテントです。26｜日《にち》になりました。');
 assert.equal(api.originalReadingsForText('今日で3か月になりました。',doc).length,0);
 const result=api.buildFuriganaReadings('今日で3か月になりました。',doc,analyze('今日で3か月になりました。'));
 assert.equal(result.find(x=>x.base==='今日')?.reading,'きょう');assert.ok(!result.some(x=>x.base==='今'||x.base==='日'));
 assert.equal(api.buildFuriganaReadings('今日',doc,null).length,0,'do not briefly show borrowed characters while the dictionary loads');
});
test('whole entries for 一人 and 二人 come from the installed lexicon, not example substitutions',()=>{
 for(const [word,reading] of [['一人','ひとり'],['二人','ふたり']]){
  const result=readings(word+'で学校へ行きます。','｜一《いち》｜人《にん》です。');
  assert.equal(result.find(x=>x.base===word)?.reading,reading);
  assert.ok(!result.some(x=>x.base==='一'||x.base==='人'));
 }
});
test('aligned publisher ruby is preserved even when dictionary segmentation or reading differs',()=>{
 const doc=api.parseRubyDocument('｜今日《こんにち》の問題です。26｜日《にち》に会います。');
 const result=api.buildFuriganaReadings(doc.text,doc,analyze(doc.text));
 assert.equal(result.find(x=>x.base==='今日')?.reading,'こんにち');assert.equal(result.find(x=>x.base==='今日')?.origin,'aligned');
 assert.equal(result.find(x=>x.base==='日')?.reading,'にち');
});
test('same whole-word ruby wins before dictionary words, but cannot replace part of a longer word',()=>{
 const result=readings('学校へ行きます。','別の｜学校《がくこう》があります。');
 assert.equal(result.find(x=>x.base==='学校')?.reading,'がくこう');assert.equal(result.find(x=>x.base==='学校')?.origin,'same-word');
 const longer=readings('小学校へ行きます。','｜学校《がくこう》です。');
 assert.ok(!longer.some(x=>x.base==='学校'));assert.equal(longer.find(x=>x.base==='小学校')?.reading,'しょうがっこう');
});
test('polyphonic whole-word ruby elsewhere does not overrule this sentence’s morphological reading',()=>{
 assert.equal(readings('今日で3か月です。','｜今日《こんにち》の情勢を論じます。').find(x=>x.base==='今日')?.reading,'きょう');
 const ambiguous=readings('今日で3か月です。','｜今日《こんにち》の問題。｜今日《きょう》の予定。');
 assert.equal(ambiguous.find(x=>x.base==='今日')?.source,'dictionary');
});
test('dates and counters reuse complete source groups; missing whole readings stay unresolved',()=>{
 for(const [word,reading] of [['26日','にじゅうろくにち'],['二十日','はつか'],['一本','いっぽん'],['三本','さんぼん'],['三人','さんにん']]){
  const raw='別の記録では｜'+word+'《'+reading+'》でした。';
  const result=readings(word+'です。',raw);
  assert.equal(result.find(x=>x.base===word)?.reading,reading,word);
 }
 for(const word of ['26日','二十日','一本','三本','三人']){
  const result=readings(word+'です。','｜日《ひ》｜本《ほん》｜人《にん》です。');
  assert.ok(!result.some(x=>x.start<word.length),word+' must not fabricate a counter reading by concatenating individual entries or proper names');
 }
});
test('unresolved numeric counters can borrow publisher ruby through a unique local match',()=>{
 const text='群馬県前橋で先月17日、人が住んでいるところに熊が2頭 出ました。';
 const reference='群馬県前橋市で、11月17｜日《にち》、人が住んでいる所に熊が2｜頭《とう》出ました。';
 const actual=readings(text,reference).filter(item=>item.origin==='counter-context');
 assert.deepEqual(actual.map(item=>[item.base,item.reading]),[['日','にち'],['頭','とう']]);
 for(const item of actual)assert.equal(text.slice(item.start,item.end),item.base);
 const wide=readings(text.replace('17','１７').replace('2','２'),reference).filter(item=>item.origin==='counter-context');
 assert.deepEqual(wide.map(item=>item.reading),['にち','とう']);
 assert.ok(!readings(text,reference.replace('17｜日','117｜日').replace('2｜頭','3｜頭')).some(item=>item.origin==='counter-context'));
 assert.ok(!readings(text,reference+'\n'+reference.replace('《とう》','《がしら》')).some(item=>item.origin==='counter-context'));
 assert.ok(!readings('犬が2頭います。',reference).some(item=>item.origin==='counter-context'));
 assert.ok(!readings('犬が2頭。出ました。','熊が2｜頭《とう》。出ました。').some(item=>item.origin==='counter-context'));
});
test('a revealed blank can use a counter reading located in the full caption context',()=>{
 const text='熊が2頭出ました。',doc=api.parseRubyDocument('公園に熊が2｜頭《とう》出ました。');
 const counter=api.borrowNumericCounterRuby(text,doc,analyze(text).tokenize())[0];
 assert.equal(counter.base,'頭');
 const start=text.indexOf('頭');
 const visible=api.buildFuriganaReadings('頭',{text:'頭',libraryAnnotations:doc.annotations},{
  tokenize:()=>[],numericReferenceReadings:[{...counter,start:counter.start-start,end:counter.end-start}],
 });
 assert.deepEqual(visible.map(item=>[item.base,item.reading]),[['頭','とう']]);
});
test('source characters cannot overwrite a conflicting single-character dictionary reading',()=>{
 const result=readings('日が短いです。','26｜日《にち》に来ます。');
 assert.ok(!result.some(x=>x.base==='日'&&x.reading==='にち'));
});
test('same-source offsets and manual overrides remain scoped and Unicode-safe',()=>{
 const text='😀一人で学校へ行きます。',result=readings(text,'',{'2:一人':'ひとりずつ'});
 assert.equal(result.find(x=>x.base==='一人')?.source,'manual');
 for(const item of result)assert.equal(text.slice(item.start,item.end),item.base);
});

test('a personal-name reading cannot transfer into an ordinary numeric counter',()=>{
 const result=readings('一人で学校へ行きます。','｜一人《かずと》さんが来ました。');
 assert.equal(result.find(x=>x.base==='一人')?.reading,'ひとり');
});
test('ambiguous whole entries without a contextual selection do not borrow an unrelated date reading',()=>{
 const text='一日休みます。',document=api.parseRubyDocument('毎月｜一日《ついたち》です。');
 const tokens=[{surface_form:'一',word_position:1,reading:'イチ',pos_detail_1:'数'},{surface_form:'日',word_position:2,reading:'ニチ',pos_detail_2:'助数詞'},
  {surface_form:'一日',word_position:1,reading:'',wholeCandidate:true,dictionaryReadings:['イチニチ','ツイタチ']},
  {surface_form:'一日',word_position:1,reading:'',unresolvedCompound:true}];
 assert.equal(api.buildFuriganaReadings(text,document,{tokenize:()=>tokens}).length,0);
});

test('mixed NHK subtitle keeps positional ruby for both months and skips the retained 日 in 今日',()=>{
 const doc=api.parseRubyDocument('見出し\n\n今年8｜月《がつ》、ネパールと｜中国《ちゅうごく》の｜国境《こっきょう》の｜近《ちか》くで、｜大《おお》きい｜土石流《どせきりゅう》が｜起《お》こってから、26｜日《にち》で3か｜月《げつ》になりました。');
 const ref=doc.text.split('\n')[2],text=ref.replaceAll('、',' 、').replace('26日','今日');
 const ranges=[{sourceLine:2,start:0,end:ref.length,text:ref}];
 const projected=api.projectAlignedRuby(text,doc,ranges);
 const result=api.buildFuriganaReadings(text,{text,projectedAnnotations:projected,libraryAnnotations:doc.annotations},analyze(text));
 assert.deepEqual(Array.from(result.filter(x=>x.base==='月'),x=>[x.reading,x.origin]),[['がつ','aligned'],['げつ','aligned']]);
 for(const [base,reading] of [['近','ちか'],['大','おお'],['起','お']])assert.equal(result.find(x=>x.base===base)?.reading,reading);
 assert.equal(result.find(x=>x.base==='今日')?.reading,'きょう');
 assert.ok(!projected.some(x=>x.base==='日'));
 assert.equal(api.projectAlignedRuby(ref.replace('3か月','3ヶ月'),doc,ranges).filter(x=>x.base==='月').at(-1)?.reading,'げつ');
});

test('dictionary ruby trims matching outer kana while retaining the exact kanji position',()=>{
 const text='近くで大きい木が起きます。お茶を飲みます。';
 const result=readings(text);
 for(const [base,reading] of [['近','ちか'],['大','おお'],['起','お'],['飲','の']]){
  const item=result.find(x=>x.base===base);assert.equal(item?.reading,reading);
  assert.equal(text.slice(item.start,item.end),base);
 }
});

test('speech-to-text spacing inside inflections keeps the visible kana out of dictionary ruby',()=>{
 for(const space of ['', ' ', '　']){
  const text=`😀太陽が話${space}していました。木が大${space}きい。`;
  const annotations=readings(text);
  for(const [base,reading] of [['話','はな'],['大','おお']]){
   const item=annotations.find(item=>item.base===base);
   assert.equal(item?.reading,reading);
   assert.equal(item.start,text.indexOf(base));
   assert.equal(text.slice(item.start,item.end),base);
  }
 }
 assert.equal(readings('太陽の話を聞く。').find(item=>item.base==='話')?.reading,'はなし');
});

test('an aligned noun reading is not carried into a changed inflection',()=>{
 const doc=api.parseRubyDocument('太陽が｜話《はなし》をしていました。');
 const ranges=[{sourceLine:0,start:0,end:doc.text.length,text:doc.text}];
 assert.equal(api.projectAlignedRuby(doc.text,doc,ranges)[0]?.reading,'はなし');
 for(const text of ['太陽が話していました。','太陽が話 していました。']){
  const projected=api.projectAlignedRuby(text,doc,ranges);
  assert.equal(projected.length,0);
  const annotations=api.buildFuriganaReadings(text,{text,projectedAnnotations:projected,libraryAnnotations:doc.annotations},analyze(text));
  assert.equal(annotations.find(item=>item.base==='話')?.reading,'はな');
 }
 const publisher=api.parseRubyDocument('太陽が｜話《はな》していました。');
 const sourceRange=[{sourceLine:0,start:0,end:publisher.text.length,text:publisher.text}];
 assert.equal(api.projectAlignedRuby('太陽が話 していました。',publisher,sourceRange)[0]?.reading,'はな');
});

test('selected source range wins over another occurrence of the same text',()=>{
 const doc=api.parseRubyDocument('｜一日《いちにち》です。\n｜一日《ついたち》です。');
 const text='一日です。',ranges=[{sourceLine:1,start:0,end:text.length,text}];
 assert.equal(api.projectAlignedRuby(text,doc,ranges)[0]?.reading,'ついたち');
 assert.equal(api.projectAlignedRuby(text,doc,[{...ranges[0],sourceLine:9}]).length,0);
});
test('cache errors cannot prevent the browser from receiving the dictionary asset',async()=>{
 const script=readFileSync(new URL('../furigana-sw.js',import.meta.url),'utf8');
 for(const stage of ['open','put']){
  let onFetch,served,lifetime;
  const response={ok:true,clone:()=>({})};
  const fail=()=>Promise.reject(Error('Cache storage unavailable'));
  const cache={match:async()=>null,put:fail};
  const origin='https://example.test/yuban/';
  vm.runInNewContext(script,{
   self:{registration:{scope:origin},addEventListener:(name,handler)=>{if(name==='fetch')onFetch=handler;}},
   URL,
   caches:{open:stage==='open'?fail:async()=>cache},
   fetch:async()=>response,
  });
  onFetch({
   request:{url:origin+'assets/kuromoji/dict/base.dat.gz',method:'GET'},
   respondWith:value=>{served=value;},
   waitUntil:value=>{lifetime=value;},
  });
  assert.equal(await served,response);
  await lifetime;
 }
});
