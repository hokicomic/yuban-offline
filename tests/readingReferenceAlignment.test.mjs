import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url),kuromoji=require('kuromoji');
const rubySource=readFileSync(new URL('../furigana.js',import.meta.url),'utf8');
const ruby=await import('data:text/javascript;base64,'+Buffer.from(rubySource).toString('base64'));
const dictionary=await new Promise((resolve,reject)=>kuromoji.builder({dicPath:fileURLToPath(new URL('../assets/kuromoji/dict/',import.meta.url))}).build((error,value)=>error?reject(error):resolve(value)));
const worker=readFileSync(new URL('../furigana-worker.js',import.meta.url),'utf8');
const enrich=vm.runInNewContext(worker+'\nenrichJapaneseReadingTokens',{importScripts(){},self:{},URL});
const tokenizer={tokenize:async text=>enrich(text,dictionary)};
for(const file of ['yuban-original.jsx','語伴20260713.1-codex.js']) {
 const source=readFileSync(new URL('../'+file,import.meta.url),'utf8');
 const marker=source.split('\n').find(line=>line.startsWith('const KNOWLEDGE_ORIGINAL_MARKER_RE ='));
 const sentence=source.slice(source.indexOf('const isAbbreviation ='),source.indexOf('const extractJsonObjectFromText ='));
 const helpers=source.slice(source.indexOf('const normalizeKnowledgeAlignmentText ='),source.indexOf('const MarkdownView ='));
 const api=vm.runInNewContext(marker+'\n'+sentence+helpers+'\n({getJapaneseDocumentFields,prepareSubtitleReadingProfile,createSubtitleReferenceResolver,buildKnowledgeOriginalSearchIndex,applySubtitleReferencePreference,normalizeSubtitleUnicode,groupSubtitlesByReferenceSentences,generateSmartSubtitles,compactSubtitleReferenceLines,buildSubtitlePracticeProjection,buildCompleteSubtitleReading,selectSubtitleDisplay,buildReferenceContextReviewEdits})',{buildFuriganaReadings:ruby.buildFuriganaReadings});
 const practice=vm.runInNewContext(source.slice(source.indexOf('const tokenizeSubtitlePractice ='),source.indexOf('const SubtitlePractice ='))+
  '\n({buildSubtitlePracticeDualTokens, updateSubtitlePracticeAnswer, isSubtitlePracticeAnswerCorrect})');
 const timelineCode=source.slice(source.indexOf('    const referenceTimedSubtitles = useMemo'),source.indexOf('    const previousPracticeSubtitlesRef'));
 const practiceTimeline=(cues,index,smart=cues,enabled=true,correction=true)=>vm.runInNewContext(timelineCode+'\nsubtitles',{
  useMemo:fn=>fn(),rawSubtitles:cues,practiceReferenceIndex:index,subtitleSegments:smart,useReferenceSentences:enabled,
  referenceSubtitleCorrectionEnabled:correction,embeddedKnowledgeLoading:false,embeddedKnowledgeError:'',
  groupSubtitlesByReferenceSentences:api.groupSubtitlesByReferenceSentences
 });
 const setup=async(ref,raw)=>{
  const document=ruby.parseRubyDocument('[原文]\n'+ref),index=api.buildKnowledgeOriginalSearchIndex(document.text),cue={text:raw,start:2,end:45};
  const profile=await api.prepareSubtitleReadingProfile(index,document,[cue],tokenizer);
  return {document,index,cue,profile,resolver:api.createSubtitleReferenceResolver({...index,readingProfile:profile})};
 };
 test('an optional textbook particle can be silent while a homophone remains reviewable: '+file,async()=>{
  const row='◆ ｜夏休《なつやす》みの｜間《あいだ》（は）、｜塾《じゅく》へ｜通《かよ》った。暑假期间我上了补习班。❶';
  const raw='夏休みの間熟え通った。',spoken='夏休みの間、塾へ通った。';
  const {index,resolver,document}=await setup(row,raw);
  const cue=Object.freeze({text:raw,start:77.62,end:81.042});
  for(const completeMode of [false,true]){
   const timeline=practiceTimeline([cue],index,[cue],completeMode);
   assert.equal(timeline[0],cue);
   const result=resolver.resolveInTimeline(timeline,0);
   assert.equal(result.raw,raw);
   assert.equal(result.referenceText,spoken);
   assert.equal(result.trusted,false);
   assert.equal(result.ranges[0].text,'夏休みの間（は）、塾へ通った');
   assert.equal(document.text.split('\n')[1].slice(result.ranges[0].start,result.ranges[0].end),result.ranges[0].text);
   assert.deepEqual(Array.from(result.reviewDifferences,({edit})=>[edit.from,edit.to]),[['熟え','塾へ']]);
   const reference=completeMode?resolver.completeReference(result):null;
   if(completeMode)assert.equal(reference.fullyCovered,true);
   const originals=new Set(result.reviewDifferences.map(item=>item.signature));
   for(const blankMode of [false,true]){
    const present=(originals)=>{
     const choices={originals,rawProjection:result};
     const projection=api.applySubtitleReferencePreference(result,null,originals);
     const reading=blankMode?null:api.buildCompleteSubtitleReading(projection,reference,choices);
     return api.selectSubtitleDisplay({cue,projection,reference,reading,completeMode,correctionEnabled:true,blankMode,choices});
    };
    const display=present();
    assert.equal(display.text,spoken);
    assert.equal(present(originals).text,raw);
    if(blankMode){
     const typed=practice.buildSubtitlePracticeDualTokens(display.text,'ja',[],display.correction).find(token=>token.originalText==='熟え');
     assert.equal(typed?.correctedText,'塾へ');
     for(const answer of ['熟え','塾へ'])
      assert.equal(practice.isSubtitlePracticeAnswerCorrect(typed,practice.updateSubtitlePracticeAnswer(typed,null,0,answer)),true);
    }
   }
  }
  for(const [reference,caption] of [
   [row.replace('◆ ',''),raw],
   [row.replace('（は）','（長い説明）'),raw],
   [row+'\n'+row,raw],
   [row.replace('夏休《なつやす》みの','３日間の'),raw],
   [row,'夏休みの間駅え通った。'],
  ]){
   const other=await setup(reference,caption);
   assert.equal(other.resolver.resolve(other.cue).referenceSpokenVariant,undefined);
  }
 });
 const exampleContext=[
  '夫婦の間がうまくいっていない','経営者と労働者の間を調定する','若い人の間で流行している'
 ];
 const exampleRows=[
  '◆ 夫婦の間がうまくいっていない。夫妻之间感情不好。 ❷',
  '◆ 経営者と労働者の間を調停する。在劳资双方间调停。 ❷',
  '◆ 若い人の間で流行している。在年轻人之间很流行。'
 ];
 const contextualSetup=(rows,captions=exampleContext)=>{
  const index=api.buildKnowledgeOriginalSearchIndex('[原文]\n'+rows.join('\n'));
  const cues=captions.map((text,i)=>Object.freeze({text,start:[32.5,37.62,42.2][i],end:[37.5,42.1,45][i]}));
  return {index,cues,resolver:api.createSubtitleReferenceResolver(index)};
 };
 test('two verified neighbours locate one textbook example and preserve the subtitle choice and timing: '+file,()=>{
  const {index,cues,resolver}=contextualSetup([exampleRows[0],'註：補充事項。',exampleRows[1],'❷','中譯：在劳资双方间调停。',exampleRows[2]]);
  const correction='経営者と労働者の間を調停する。';
  for(const enabled of [true,false]){
   const timeline=practiceTimeline(cues,index,cues,enabled);
   assert.deepEqual(timeline,cues);
   for(const options of [{},{sequential:true,sourceLine:1}]){
    const result=resolver.resolveInTimeline(timeline,1,options), cue=timeline[1];
    assert.equal(result.alignmentMethod,'context_between_cues');
    assert.equal(result.trusted,false);
    assert.equal(result.raw,exampleContext[1]);
    assert.equal(result.ranges[0].text,correction);
    assert.equal(result.ranges[0].start,2);
    assert.equal(resolver.resolveInTimeline(timeline,1,{allowContextCorrection:false}).alignmentMethod,undefined);
    assert.equal(resolver.completeReference(result).fullyCovered,true);
    const [difference]=result.reviewDifferences;
    assert.equal(difference.edit.from,'調定');
    assert.equal(difference.edit.to,'調停');
    for(const decision of ['pending','reference','subtitle']){
     const originals=new Set(decision==='subtitle'?[difference.signature]:[]);
     const accepted=new Set(decision==='reference'?[difference.signature]:[]);
     const choices={originals,accepted,rawProjection:result};
     const projection=api.applySubtitleReferencePreference(result,accepted,originals);
     const reference=enabled ? resolver.completeReference(projection) : null;
     for(const blankMode of [true,false]){
      const reading=blankMode ? null : api.buildCompleteSubtitleReading(projection,reference,choices);
      const display=api.selectSubtitleDisplay({cue,projection,reference,reading,completeMode:enabled,correctionEnabled:true,blankMode,choices});
      assert.equal(display.text,decision==='subtitle'?cue.text:correction);
      if(decision==='pending'){
       assert.ok(display.correction.edits.some(edit=>edit.from==='調定' && edit.to==='調停'));
       if(blankMode){
        const word=practice.buildSubtitlePracticeDualTokens(display.text,'ja',[],display.correction).find(token=>token.originalText==='調定');
        assert.equal(word?.correctedText,'調停');
        for(const answer of ['調定','調停'])
         assert.equal(practice.isSubtitlePracticeAnswerCorrect(word,practice.updateSubtitlePracticeAnswer(word,null,0,answer)),true);
       }
      }
     }
    }
    assert.deepEqual([cue.start,cue.end],[37.62,42.1]);
   }
  }
 });
 test('context alone never chooses between examples, moves an anchor or substitutes changed digits: '+file,()=>{
  const [left,middle,right]=exampleRows;
  for(const [rows,captions] of [
   [[left,middle,middle,right],exampleContext],
   [[left,middle,'◆ 交渉の代表者が集まりました。',right],exampleContext],
   [[left,middle,'◆ 調停合意。',right],exampleContext],
   [[left,middle,'調停合意。',right],exampleContext],
   [[left,middle,right,left],exampleContext],
   [[right,middle,left],exampleContext],
   [[left,middle,right],[exampleContext[0],exampleContext[1],'参考になる文がありません']],
   [[left,'◆ 経営者と労働者の間を調停する',right],exampleContext],
   [[left,middle.replace('経営者','53人の経営者'),right],[exampleContext[0],exampleContext[1].replace('経営者','52人の経営者'),exampleContext[2]]],
   [[left,middle,right],[exampleContext[0],'経営者と労働者は資格を取りました',exampleContext[2]]]
  ]){
   const {cues,resolver}=contextualSetup(rows,captions);
   assert.notEqual(resolver.resolveInTimeline(cues,1).alignmentMethod,'context_between_cues',rows.join('\n'));
  }
 });
 test('context comparison preserves Unicode, and uncertain same-script lines remain candidates: '+file,()=>{
  for(const [raw,reference] of [
   ['Au Cafe\u0301 du village, le rotier écrivait souvent','Au Cafe\u0301 du village, le potier écrivait souvent.'],
   ['يَقرأ الطالبُ الكتاب في المدرسة الجديدة','يَقرأ الطالبُ الكتاب في المدرسة البعيدة.'],
   ['เด็กกำลังอ่านหนังสือเล่มเก่าอยู่ในห้องเรียน','เด็กกำลังอ่านหนังสือเล่มเก้าอยู่ในห้องเรียน。']
  ]){
   const edits=api.buildReferenceContextReviewEdits(raw,reference);
   assert.ok(edits?.length,reference);
   for(const edit of edits)assert.equal(raw.slice(edit.start,edit.end),edit.from);
  }
  assert.equal(api.buildReferenceContextReviewEdits('يَقرأ الطالبُ ١٧ كتابا في المدرسة الجديدة','يَقرأ الطالبُ ١٨ كتابا في المدرسة البعيدة.'),null);
  const captions=['يَكتبُ المعلمُ الدرس اليوم','يَقرأ الطالبُ الكتاب في المدرسة الجديدة','ترجع الأسرة إلى المنزل مساء'];
  const rows=[captions[0]+'.','A printed translation.', 'يَقرأ الطالبُ الكتاب في المدرسة البعيدة.', 'Note: a comment.',captions[2]+'.'];
  const located=contextualSetup(rows,captions);
  const locatedResult=located.resolver.resolveInTimeline(located.cues,1);
  assert.equal(locatedResult.alignmentMethod,'context_between_cues');
  const formatted=api.applySubtitleReferencePreference(locatedResult);
  assert.equal(formatted.text,rows[2]);
  let replay=formatted.raw;
  for(const edit of [...formatted.edits].reverse())replay=replay.slice(0,edit.start)+edit.text+replay.slice(edit.end);
  assert.equal(replay,rows[2]);
  rows.splice(3,0,'الطلاب يعملون في الحديقة صباحا.');
  const {cues,resolver}=contextualSetup(rows,captions);
  assert.notEqual(resolver.resolveInTimeline(cues,1).alignmentMethod,'context_between_cues');
 });
 test('numbered textbook headings and bilingual examples align during playback, rerender and seek: '+file,async()=>{
  const ref=[
   'あ','001 あいかわらず……〔｜相変《あいか》わらず……〕','照常；仍旧；依然',
   '◆ ｜彼《かれ》の仕事は｜相変《あいか》わらず｜忙《いそが》しい。 他的工作依旧忙碌。',
   '◆ ｜松本《まつもと》くんは｜相変《あいか》わらず｜遅刻《ちこく》ばかりする。松本还是老样子，老是迟到。',
   '◆ ｜彼《かれ》は｜相変《あいか》わらず｜日本《にほん》に｜住《す》んでいる。 他依然住在日本。',
   '002 ……あいだ……〔……｜間《あいだ》……〕','在此期間。',
   '◆ ｜夫婦《ふうふ》の｜間《あいだ》がうまくいっていない。夫妻之间感情不好。 ❷',
   '◆ 経営者と労働者の間を調停する。 在劳资双方间调停。'
  ].join('\n');
  const document=ruby.parseRubyDocument('[原文]\n'+ref),index=api.buildKnowledgeOriginalSearchIndex(document.text);
  const captions=['あいかわらず','彼の仕事は相変わらず忙しい','松本くうはあいかわらず遅刻ばかりする',
   '彼はあいかわらず日本に住んでいる','あいだ','夫婦の間がうまくいっていない','経営者と労働者の間を調停する'];
  const cues=captions.map((text,i)=>Object.freeze({text,start:i*4,end:i*4+3}));
  const expected=[2,4,5,6,7,9,10];
  const lines=document.text.split('\n');
  const literal=api.createSubtitleReferenceResolver(index);
  for(const i of [0,1,2,3,4,5,6,5,3,0]){
   const profile=await api.prepareSubtitleReadingProfile(index,document,cues.slice(Math.max(0,i-1),i+2),tokenizer);
   for(const warm of [false,true]){
    const resolver=api.createSubtitleReferenceResolver({...index,readingProfile:profile});
    const previous={sourceLine:expected[i-1] ?? -1,sequential:i>0};
    if(warm && i>0)resolver.resolve(cues[i-1]);
    for(const options of [previous,{sourceLine:expected[i]},{}]){
     const result=resolver.resolveInTimeline(cues,i,options);
     assert.equal(result.aligned,true,JSON.stringify({cue:captions[i],options,result}));
     assert.equal(result.ranges[0].sourceLine,expected[i]);
     assert.doesNotMatch(result.ranges.map(r=>r.text).join(''),/◆|^\d{3}/u);
     const complete=resolver.completeReference(result);
     assert.equal(complete?.text,i===0 || i===4 ? captions[i] : lines[expected[i]].split('。')[0].replace(/^◆ /u,'')+'。');
     if(i===2 || i===3)assert.ok(result.reviewDifferences.length>0);
    }
   }
  }
  assert.equal(literal.resolveInTimeline(cues,5,{sourceLine:expected[4],sequential:true}).aligned,true);
  for(const enabled of [true,false])assert.deepEqual(practiceTimeline(cues,index,cues,enabled),cues);
 });
 test('marked examples outrank incidental substrings but equally complete examples remain ambiguous: '+file,()=>{
  const caption='夫婦の間がうまくいっていない',cue={text:caption,start:12,end:16};
  const example='◆ '+caption+'。夫妻之间感情不好。';
  const find=(tail)=>{
   const ref='「'+caption+'」という意味の例です。\n'+example+tail;
   return api.createSubtitleReferenceResolver(api.buildKnowledgeOriginalSearchIndex('[原文]\n'+ref)).resolveInTimeline([cue],0);
  };
  assert.equal(find('').ranges[0].sourceLine,2);
  assert.equal(find('\n'+example).reason,'ambiguous');
 });
 test('template headings preserve Unicode offsets, use section examples for repeats, and exclude ordinary numbered sentences: '+file,()=>{
  for(const [heading,caption,first,next] of [
   ['٠١ …الكتابُ…','الكتابُ','هذا كتاب قديم وجميل','هذه مكتبة قريبة جدا'],
   ['001 …Cafe\u0301 ouvert… [Café ouvert…]','Café ouvert','La terrasse donne sur une rue calme','Le café prépare des boissons chaudes'],
   ['001 …ภาษาไทย…','ภาษาไทย','ฉันชอบหนังสือเล่มใหม่','เด็กกำลังอ่านหนังสืออยู่']
  ]){
   const make=(line)=>api.createSubtitleReferenceResolver(api.buildKnowledgeOriginalSearchIndex('[原文]\n'+line));
   const cue={text:caption,start:9,end:12};
   const other={text:next,start:12,end:16};
   const aligned=make(heading+'\n◆ '+first+'。\n'+heading+'\n◆ '+next+'。');
   assert.equal(aligned.resolveInTimeline([cue],0).reason,'ambiguous');
   const result=aligned.resolveInTimeline([cue,other],0);
   assert.equal(result.alignmentMethod,'numbered_template');
   assert.equal(result.ranges[0].sourceLine,3);
   assert.equal(heading.slice(result.ranges[0].start,result.ranges[0].end),result.ranges[0].text);
   assert.ok(!/[….\[\]\p{Nd}]/u.test(aligned.completeReference(result).text));
   assert.notEqual(make('001 '+caption+'。').resolveInTimeline([cue],0).alignmentMethod,'numbered_template');
  }
 });
 test('common Japanese textbook wording does not exhaust the reading shortlist: '+file,async()=>{
  const note='◆ 例文ではあいかわらず同じ表現を何度も何度も詳しく学びます。 這是會略過的中譯解說。\n';
  const final='◆ ｜松本《まつもと》くんは｜相変《あいか》わらず｜遅刻《ちこく》ばかりする。 松本还是老样子，老是迟到。';
  const doc=ruby.parseRubyDocument('[原文]\n'+note.repeat(1600)+final);
  const index=api.buildKnowledgeOriginalSearchIndex(doc.text);
  const cue={text:'松本くうはあいかわらず遅刻ばかりする'};
  const profile=await api.prepareSubtitleReadingProfile(index,doc,[{text:'あいかわらず'},cue],tokenizer,1);
  assert.ok(profile,'a common headword must not disable all pronunciation evidence');
  const result=api.createSubtitleReferenceResolver({...index,readingProfile:profile}).resolveInTimeline([cue],0);
  assert.equal(result.ranges[0]?.sourceLine,1601,JSON.stringify(result));
  assert.equal(result.trusted,false);
 });
 test('bilingual textbook highlights the spoken Japanese example, preserving timing and reviewable differences: '+file,async()=>{
  const ref='001 あいかわらず……〔……相変わらず……〕\n照常；仍旧；依然\n◆ ｜彼《かれ》の仕事は相変わらず忙しい。 他的工作依旧忙碌。\n◆ ｜松本《まつもと》くんは｜相変《あいか》わらず｜遅刻《ちこく》ばかりする。松本还是老样子，老是迟到。\n◆ 彼は相変わらず日本に住んでいる。 他依然住在日本。';
  const {document,index,cue,profile,resolver}=await setup(ref,'松本くうはあいかわらず遅刻ばかりする');
  const raw=cue.text,line=document.text.split('\n')[4], fields=api.getJapaneseDocumentFields(document);
  assert.equal(fields[2].length,0,'the translation-only line has no Japanese reading field');
  assert.deepEqual(Array.from(fields[4],field=>line.slice(field.start,field.end)),['◆ 松本くんは相変わらず遅刻ばかりする。']);
  const projection=resolver.resolveInTimeline([cue],0);
  assert.equal(projection.aligned,true,JSON.stringify(projection));
  assert.equal(projection.trusted,false);
  assert.equal(projection.ranges[0].start,line.indexOf('松本'));
  assert.equal(projection.ranges[0].text,'松本くんは相変わらず遅刻ばかりする');
  const preferred=api.applySubtitleReferencePreference(projection);
  assert.equal(preferred.text,'松本くんは相変わらず遅刻ばかりする。');
  assert.equal(preferred.reviewDifferences.length,2);
  assert.equal(api.applySubtitleReferencePreference(projection,null,new Set(preferred.reviewDifferences.map(item=>item.signature))).text,raw);
  assert.equal(resolver.completeReference(projection).text,preferred.text);
  for(const enabled of [true,false])assert.equal(practiceTimeline([cue],index,[cue],enabled)[0],cue);
  assert.deepEqual([cue.start,cue.end,cue.text],[2,45,raw]);
  assert.equal(profile.referenceReadings.get(4).some(item=>item.start>line.indexOf('。')),false);
 });
 test('publisher readings and offline dictionary support both directions and mixed spelling per field: '+file,async()=>{
  for(const [reference,raw] of [
   ['◆ ｜初雪《はつゆき》がふりました。 初雪下了。','はつゆきがふりました'],
   ['◆ しんかんせんでとうきょうにいきます。乘新干线去东京。','新幹線で東京に行きます'],
   ['◆ ｜今日《こんにち》は はじめての｜訪問《ほうもん》です。今天是第一次拜访。','今日は初めてのほうもんです'],
   ['◆ ｜雪《ゆき》が降りました。下雪了。','ゆきがふりました'],
   ['◆ じかんがあります。还有时间。','時間があります'],
   ['◆ ｜図書館《としょかん》。图书馆。','としょかん'],
   ['◆ ｜犬《いぬ》。狗。','いぬ']
  ]){
   const {cue,resolver}=await setup(reference,raw),result=resolver.resolve(cue);
   assert.equal(result.aligned,true,JSON.stringify({reference,raw,result}));assert.equal(result.trusted,false);
   assert.equal(result.ranges.length,1);
   assert.ok(!/[◆。]/u.test(result.ranges[0].text));
   assert.equal(result.referenceText,reference.slice(2,reference.indexOf('。')+1).replace(/｜([^《]+)《[^》]+》/gu,'$1'));
  }
  const {document,index,cue}=await setup('｜挨拶《あいさつ》をします。 给人打招呼。','あいさつをします');
  const profile=await api.prepareSubtitleReadingProfile(index,document,[cue],null);
  assert.equal(api.createSubtitleReferenceResolver({...index,readingProfile:profile}).resolve(cue).aligned,true);
 });
 test('sparse bilingual textbooks find phonetic candidates across unspoken pages and keep repeats ambiguous: '+file,async()=>{
  const filler='这是一段只有中文的教材说明，并且不会出现在原音字幕里。'.repeat(4)+'\n';
  const target='◆ しんかんせんでとうきょうにいきます。 乘坐新干线去东京。';
  const cue={text:'新幹線で東京に行きます',start:73,end:79};
  for(const duplicate of [false,true]){
   const doc=ruby.parseRubyDocument('[原文]\n'+(duplicate?target+'\n':'')+filler.repeat(700)+target);
   const index=api.buildKnowledgeOriginalSearchIndex(doc.text);
   const profile=await api.prepareSubtitleReadingProfile(index,doc,[cue],tokenizer,1);
   const resolver=api.createSubtitleReferenceResolver({...index,readingProfile:profile});
   const result=resolver.resolve(cue);
   assert.equal(result.aligned,duplicate?undefined:true,JSON.stringify(result));
   if(duplicate)assert.equal(result.reason,'ambiguous');
   else {
    assert.equal(result.ranges[0].sourceLine,701);
    assert.equal(resolver.resolveInTimeline([cue],0,{sourceLine:1,sequential:true}).ranges[0].sourceLine,701);
   }
  }
 });
 test('reading evidence never turns translation, a changed number, or negation into a match: '+file,async()=>{
  for(const [reference,raw] of [
   ['◆ だいがくにいきます。 我去大学。','わたしはだいがくへいきます'],
   ['◆ だいがくに2かいいきます。 去大学两次。','大学に3回行きます'],
   ['◆ あしたは学校にいきません。明天不去学校。','明日は学校に行きます'],
   ['◆ しんかんせんでとうきょうにいきます。 乘新干线去东京。\n◆ まどのそとをみます。 看窗外。','新幹線で東京に行きます窓の外を見ます']
  ]){
   const {cue,resolver}=await setup(reference,raw);
   assert.notEqual(resolver.resolve(cue).aligned,true,reference);
  }
 });
 test('verified adjacent cues locate a short imperfect reading and keep the original playback bounds: '+file,async()=>{
  const ref='｜今《いま》は くつを はきます。\n\n｜昔《むかし》は わらじを はきました。\n\n｜今《いま》は　｜学校《がっこう》で　｜勉強《べんきょう》します。';
  const document=ruby.parseRubyDocument('[原文]\n'+ref),index=api.buildKnowledgeOriginalSearchIndex(document.text);
  const previous={text:'今は靴を吐きます',start:8.9,end:11.35};
  const cue={text:'昔は割地を吐きました',start:11.35,end:15.19};
  const next={text:'今は学校で勉強します',start:15.19,end:18.08};
  const conflictingNumber={...cue,text:'昔は６個のわらじを吐きました'};
  const profile=await api.prepareSubtitleReadingProfile(index,document,[previous,cue,next,conflictingNumber],tokenizer);
  const resolver=api.createSubtitleReferenceResolver({...index,readingProfile:profile});
  assert.equal(resolver.resolve(cue).aligned,undefined);
  assert.equal(resolver.resolveWithNeighbours(cue,previous,null).aligned,undefined,'the source continues beyond this candidate');
  const result=resolver.resolveWithNeighbours(cue,previous,next);
  assert.equal(result.aligned,true);
  assert.equal(result.trusted,false);
  assert.equal(result.ranges[0].text,'昔は わらじを はきました');
  assert.deepEqual(Array.from(result.reviewDifferences,item=>item.text),['割地 → わらじ','吐 → は']);
  assert.equal(api.applySubtitleReferencePreference(result).text,'昔は わらじを はきました。');
  assert.equal(resolver.resolveWithNeighbours(conflictingNumber,previous,next).aligned,undefined);
  assert.equal(practiceTimeline([previous,cue,next],index)[1],cue);
  const quantityDoc=ruby.parseRubyDocument('[原文]\n'+ref.replace('わらじ','｜三《さん》回わらじ'));
  const quantityIndex=api.buildKnowledgeOriginalSearchIndex(quantityDoc.text);
  const fourTimes={...cue,text:'昔は四回わらじを吐きました'};
  const quantityProfile=await api.prepareSubtitleReadingProfile(quantityIndex,quantityDoc,[previous,fourTimes,next],tokenizer);
  const quantityResolver=api.createSubtitleReferenceResolver({...quantityIndex,readingProfile:quantityProfile});
  assert.equal(quantityResolver.resolveWithNeighbours(fourTimes,previous,next).aligned,undefined,'the original quantity remains authoritative when readings spell it out');
 });
 test('captured Momotaro paragraph aligns across seven sentences without caption periods: '+file,async()=>{
  const ref='むかしむかし、ある｜村《むら》に、おじいさんとおばあさんがいました。\nある｜日《ひ》、おじいさんは｜山《やま》へ｜行《い》きました。\nおばあさんは｜川《かわ》へ｜洗濯《せんたく》に｜行《い》きました。\nおばあさんが｜川《かわ》で｜洗濯《せんたく》をしていました。\nすると、｜川《かわ》の｜上《うえ》のほうから、｜大《おお》きな｜桃《もも》が｜流《なが》れてきました。\n「まあ、｜大《おお》きい｜桃《もも》！」\nおばあさんは｜桃《もも》を｜家《いえ》へ｜持《も》って｜帰《かえ》りました。';
  const raw='昔々、ある村に、おじいさんとおばあさんがいました ある日、おじいさんは山へ行きました おばあさんは川へ選択に行きました おばあさんが川で選択をしていました すると、川の上の方から大きな桃が流れてきました まあ、大きい桃 おばあさんはももを家へ持って帰りました。';
  const {document,index,cue,resolver,profile}=await setup(ref,raw);
  assert.notEqual(api.createSubtitleReferenceResolver(index).resolve(cue).aligned,true,'literal-only matching cannot establish this paragraph');
  const result=resolver.resolve(cue);
  assert.equal(result.aligned,true,JSON.stringify(result));assert.equal(result.alignmentMethod,'reading_context');assert.equal(result.trusted,false);
  assert.equal(result.ranges.length,7);assert.equal(result.raw,raw);assert.equal(result.text,raw);
  for(const range of result.ranges)assert.equal(document.text.split('\n')[range.sourceLine].slice(range.start,range.end),range.text);
  assert.ok(result.reviewDifferences.some(item=>item.edit.from.includes('選択') && item.edit.to.includes('洗濯')));
  assert.ok(result.reviewDifferences.some(item=>item.edit.from.includes('昔々') && item.edit.to.includes('むかしむかし')));
  const provisional=api.applySubtitleReferencePreference(result);
  assert.match(provisional.text,/洗濯/);assert.equal(provisional.trusted,false);assert.ok(provisional.reviewDifferences.length);
  const accepted=api.applySubtitleReferencePreference(result,new Set(result.reviewDifferences.map(item=>item.signature)));
  assert.equal(accepted.referenceTextApplied,true);assert.match(accepted.text,/いました。 ある日/);
  const timed=practiceTimeline([cue],index);
  assert.equal(timed.length,1);assert.equal(timed[0],cue);
  assert.equal(timed[0].start,2);assert.equal(timed[0].end,45);
  assert.match(provisional.text,/帰りました。$/u);
  assert.equal(cue.text,raw);
 });
 test('captured rabbit paragraph locates small ASR errors but keeps them reviewable: '+file,async()=>{
  const ref='ある｜森《もり》に、ウサギとカメがいました。\nウサギは｜足《あし》がとても｜速《はや》いです。\nカメは｜足《あし》がとても｜遅《おそ》いです。\nある｜日《ひ》、ウサギがカメに｜言《い》いました。\n「カメさん、あなたは｜本当《ほんとう》に｜遅《おそ》いですね。」\nカメは｜少《すこ》し｜悲《かな》しくなりました。\nでも、カメは｜言《い》いました。「では、わたしと｜競争《きょうそう》しませんか。」';
  const raw='ある森にうさぎと亀がいました うさぎは足がとても早いです 亀は足がとても遅いです ある日うさぎが亀にいます 亀さんあなたは本当に遅いですね 亀は少し悲しくなりました でも亀は言いました では私と競争しませんか';
  const {cue,index,profile,resolver}=await setup(ref,raw),result=resolver.resolve(cue);
  assert.equal(result.aligned,true,JSON.stringify(result));assert.equal(result.trusted,false);
  assert.equal(result.alignmentMethod,'reading_context');
  const timed=practiceTimeline([cue],index);
  assert.equal(timed.length,1);assert.equal(timed[0],cue);
  assert.ok(result.reviewDifferences.some(item=>item.text.includes('言')));
  assert.ok(result.reviewDifferences.some(item=>item.text.includes('速')));
  assert.equal(cue.text,raw);
 });
 test('reference punctuation never splits a timed cue in any writing system: '+file,async()=>{
  for(const ref of ['Hello, world! This is another sentence.','مرحبا بالعالم؟ هذا اختبار آخر.','यह एक वाक्य है। यह दूसरा वाक्य है।','Café déjà vu! Encore une phrase.','第一句。第二句！']){
   const {cue,index,resolver}=await setup(ref,ref),result=resolver.resolve(cue);
   assert.equal(result.aligned,true,ref);
   const timed=practiceTimeline([cue],index);
   assert.equal(timed.length,1,ref);
   assert.equal(timed[0],cue);
   assert.equal(api.applySubtitleReferencePreference(result).text,ref);
  }
 });
 test('reference mode keeps the entire original cue and the true next start even when smart timing estimated a split: '+file,async()=>{
  const ref='｜雨《あめ》ですか？｜飴《あめ》ですか？\n\n｜箸《はし》を　ください。\n\n｜橋《はし》を　わたります。';
  const raw='雨ですか、雨ですか。橋をください';
  const {cue,index,resolver}=await setup(ref,raw);
  const first={...cue,start:1.9,end:6.7},next={text:'橋をわたります。',start:7.15,end:9};
  const cues=[first,next];
  const estimated=api.generateSmartSubtitles(cues,0,3,3,'ja','covered');
  assert.ok(estimated.some(item=>!cues.some(cue=>cue.start===item.start && cue.end===item.end)),'fixture actually reproduces estimated boundaries');
  const timed=practiceTimeline(cues,index,estimated);
  assert.deepEqual(timed,cues);
  assert.equal(timed[0],first);assert.equal(timed[1],next);
  assert.equal(practiceTimeline(cues,index,estimated,false),estimated);
  const jump=source.slice(source.indexOf('    const jumpToSubtitle ='),source.indexOf('    const resetShadowStateForSeek ='));
  const nextControl=source.slice(source.indexOf('    const handleNextPlaybackControl ='),source.indexOf('    const getMatchingSubtitleFiles ='));
  const played=[];
  const context={subtitles:timed,currentIndex:0,playbackMode:'sentence',reviewPlaybackRef:{current:{enabled:false}},
   playerRef:{current:{paused:false}},currentRepeatRef:{current:0},isWaitingShadowRef:{current:false},isGapPausing:{current:false},
   cancelWorkerTimer(){},setIsWaitingShadow(){},setShadowCountdown(){},
   setCurrentIndex:index=>{context.currentIndex=index;},getBufferedRange:item=>item,
   seekThenMaybePlay:(start,resume,callback,{bufferedEnd})=>played.push([start,bufferedEnd])};
  const controls=vm.runInNewContext(jump+nextControl+'\n({jumpToSubtitle,handleNextPlaybackControl})',context);
  controls.jumpToSubtitle(0);
  controls.handleNextPlaybackControl();
  assert.deepEqual(played,[[1.9,6.7],[7.15,9]]);
  const result=resolver.resolveWithNeighbours(first,null,next);
  assert.equal(result.aligned,true,JSON.stringify(result));
  assert.equal(api.applySubtitleReferencePreference(result).text,'雨ですか？飴ですか？ 箸を　ください。');
  assert.equal(result.reviewDifferences.length,2);
  assert.match(api.applySubtitleReferencePreference(result,null,new Set(result.reviewDifferences.map(item=>item.signature))).text,/雨ですか、雨ですか。橋をください/u);
 });
 test('reference grouping may combine neighboring timed fragments to finish one sentence: '+file,async()=>{
  const ref='むかしむかし、ある村に、おじいさんがいました。\nある日、おじいさんは山へ行きました。';
  const {index}=await setup(ref,ref);
  const first={text:'むかしむかし、ある村に、',start:2,end:4};
  const tail={text:'おじいさんがいました。',start:4.2,end:7};
  const next={text:'ある日、おじいさんは山へ行きました。',start:7.5,end:12};
  const cues=[first,tail,next];
  const timed=practiceTimeline(cues,index);
  assert.deepEqual(practiceTimeline(cues,index,cues,true,false),timed);
  assert.equal(timed.length,2);
  assert.equal(timed[0].start,first.start);assert.equal(timed[0].end,tail.end);
  assert.equal(timed[0].sourceCues[0],first);assert.equal(timed[0].sourceCues[1],tail);
  assert.equal(timed[1],next);
 });
 test('a corrected word near the opening does not truncate a whole-cue sentence: '+file,()=>{
  const first={text:'Ukrainian drones had early attacked a Russian cargo vessel in the Baltic Sea, which',start:20.78,end:26.48};
  const tail={text:'caught fire and drifted into Finnish waters.',start:26.48,end:29.71};
  const next={text:'Meanwhile, three Russian cruise missiles crossed into Polish territory and crashed.',start:29.71,end:35.17};
  const reference=first.text.replace('early','earlier').replace('Sea','sea')+' '+tail.text;
  const index=api.buildKnowledgeOriginalSearchIndex('[原文]\n'+reference+' '+next.text);
  const cues=[first,tail,next], snapshot=JSON.stringify(cues);
  const timed=practiceTimeline(cues,index);
  assert.deepEqual(practiceTimeline(cues,index,cues,true,false),timed);
  assert.equal(timed.length,2);
  assert.equal(timed[0].text,first.text+' '+tail.text);
  assert.equal(timed[0].start,20.78);assert.equal(timed[0].end,29.71);
  assert.equal(timed[1],next);
  const resolver=api.createSubtitleReferenceResolver(index);
  const projection=resolver.resolveWithNeighbours(timed[0],null,next);
  assert.equal(api.applySubtitleReferencePreference(projection).text,reference);
  assert.match(projection.ranges[0].text,/Finnish waters$/u);
  assert.equal(JSON.stringify(cues),snapshot);
  assert.equal(practiceTimeline([first,next],index)[0],first,'do not invent a missing tail');
  const ambiguous=api.buildKnowledgeOriginalSearchIndex('[原文]\n'+reference+' '+reference.replace('earlier','once'));
  assert.equal(practiceTimeline(cues,ambiguous)[0],first,'competing reference spans remain unmerged');
 });
 test('reference mode preserves a whole-cue smart merge when two opening tokens differ: '+file,()=>{
  const cues=[
   {start:171.18,end:177.9,text:'Lawyers for Parastu Amadi, an Iranian singer who in 2024 performed without wearing'},
   {start:177.9,end:183.75,text:'the mandatory hijab, said that she and members of her band and a producer have been'},
   {start:183.75,end:185.63,text:'flogged as punishment.'},
   {start:185.63,end:190,text:'The next story begins here.'}
  ];
  const merged=cues.slice(0,3).map(cue=>cue.text).join(' ');
  const reference=merged.replace('Parastu Amadi','Parastoo Ahmadi');
  const index=api.buildKnowledgeOriginalSearchIndex('[原文]\n'+reference+' '+cues[3].text);
  const smart=api.generateSmartSubtitles(cues,0,3,3,'en','covered');
  assert.equal(smart[0].text,merged);
  const timed=practiceTimeline(cues,index,smart);
  assert.deepEqual(practiceTimeline(cues,index,smart,true,false),timed);
  assert.equal(timed.length,2);
  assert.equal(timed[0].start,171.18);assert.equal(timed[0].end,185.63);
  assert.equal(timed[0].text,merged);assert.deepEqual(timed[0].sourceCues,cues.slice(0,3));
  assert.equal(timed[1],cues[3]);
  const result=api.createSubtitleReferenceResolver(index).resolveWithNeighbours(timed[0],null,timed[1]);
  assert.equal(api.applySubtitleReferencePreference(result).text,reference);
  for(const invalid of [{...smart[0],end:184},{...smart[0],text:merged.replace('without wearing','')}])
   assert.equal(practiceTimeline(cues,index,[invalid,smart[1]])[0],invalid,
       'when the new group cannot replace the entire original unit, keep the existing unit');
 });
 test('separately timed sentences stay separate across writing systems even if joined by smart mode: '+file,()=>{
  for(const [first,last,stop] of [
   ['ข้อความภาษาไทย','ข้อความต่อมา','!'],
   ['هل هذا اختبار','هذا نص عربي متصل','؟'],
   ['今と昔','今は洋服を着ます','。'],
   ['Cafe\u0301 ferme bientôt','Nous partons tôt','.']
  ]){
   const cues=[{start:2,end:4,text:first},{start:4,end:5,text:last}];
   const index=api.buildKnowledgeOriginalSearchIndex('[原文]\n'+first+stop+' '+last+stop);
   const segments=[{start:2,end:5,text:first+' '+last}];
   assert.deepEqual(practiceTimeline(cues,index,segments),cues);
  }
 });
 test('Yomujp heading and independently timed sentences survive an overlong smart merge: '+file,()=>{
  const reference=[
   '今と　昔','今は　洋服を　着ます。','昔は　着物を　着ました。','今は くつを はきます。',
   '昔は わらじを はきました。','今は　マンションに　住みます。','昔は　長屋に　住みました。',
   '今は　タクシーに　乗ります。','昔は　かごに　乗りました。'
  ].join('\n\n');
  const texts=['今と昔','今は洋服を着ます','昔は着物を着ました','今は靴を吐きます','昔は割地を吐きました',
   '今はマンションに住みます昔は長屋に住みました','今はタクシーに乗ります。','昔はカゴに乗りました。'];
  const times=[0,2.64,5.18,8.9,11.35,22.36,29,31.33,35.03];
  const cues=texts.map((text,i)=>({text,start:times[i],end:times[i+1]}));
  const index=api.buildKnowledgeOriginalSearchIndex('[原文]\n'+reference);
  for (const mode of ['covered','cue-merged']){
   const smart=api.generateSmartSubtitles(cues,.2,3,3,'ja',mode);
   assert.ok(smart.length<cues.length);
   const timed=practiceTimeline(cues,index,smart);
   assert.deepEqual(timed,cues);
   assert.deepEqual(practiceTimeline(cues,index,smart,true,false),cues);
   assert.equal(timed[5],cues[5],'two sentences in one original cue share its original playback range');
  }
 });
 test('the three original short dialogue cues find their own reference ranges and keep their timestamps: '+file,async()=>{
  const ref='｜雨《あめ》ですか？｜飴《あめ》ですか？\n\n｜箸《はし》を　ください。\n\n｜橋《はし》ですか？\n\nいいえ、｜箸《はし》です。｜箸《はし》を　ください。\n\nきれいな｜花《はな》ですね。';
  const cues=[
   {text:'雨ですか雨ですか',start:1.9,end:5.1},
   {text:'橋をください',start:5.4,end:6.7},
   {text:'橋ですか言いえ橋です橋をください',start:7.15,end:12.2},
   {text:'きれいな花ですね',start:12.8,end:15}
  ];
  const document=ruby.parseRubyDocument('[原文]\n'+ref),index=api.buildKnowledgeOriginalSearchIndex(document.text);
  const timed=practiceTimeline(cues,index);
  assert.deepEqual(timed,cues);
  const expected=['雨ですか？飴ですか？','箸を　ください。','橋ですか？ いいえ、箸です。箸を　ください。'];
  for(const [i,text] of expected.entries()){
   // The browser computes a profile for the current cue and its neighbors.
   const profile=await api.prepareSubtitleReadingProfile(index,document,timed.slice(Math.max(0,i-1),i+2),tokenizer);
   const resolver=api.createSubtitleReferenceResolver({...index,readingProfile:profile});
   if(i===1){
    assert.equal(resolver.resolve(timed[i],{sourceLine:3}).reason,'ambiguous','a line hint alone cannot choose a repeated homophone');
   }
   const result=resolver.resolveWithNeighbours(timed[i],timed[i-1],timed[i+1]);
   assert.equal(result.aligned,true,JSON.stringify(result));
   assert.equal(result.ranges[0].sourceLine,1+i*2);
   assert.ok(result.reviewDifferences.length>0);
   assert.equal(api.applySubtitleReferencePreference(result).text,text);
   const accepted=api.applySubtitleReferencePreference(result,new Set(result.reviewDifferences.map(item=>item.signature)));
   assert.equal(accepted.text,text);assert.equal(accepted.reviewDifferences.length,0);
   assert.equal(timed[i],cues[i]);
  }
 });
 test('short provider matches require a full boundary and do not rely on a Japanese-specific rule: '+file,()=>{
  const cue={text:'前面有何'},plain='前面有河。';
  const span=base=>({base,start:3,end:4,reading:'hé'});
  const run=(ref,offset=0)=>{
   const index=api.buildKnowledgeOriginalSearchIndex('[原文]\n'+ref);
   const profile={fold:value=>value,cueReadings:new Map([[cue.text,[span('何')]]]),
    referenceReadings:new Map([[1,[{...span('河'),start:3+offset,end:4+offset}]]])};
   return api.createSubtitleReferenceResolver({...index,readingProfile:profile}).resolve(cue);
  };
  assert.equal(api.applySubtitleReferencePreference(run(plain)).text,plain);
  assert.notEqual(run('大家說前面有河可以走。',3).aligned,true,'an internal phrase by itself is insufficient');
 });
 test('all five consecutive cues align with repeated homophones, spelling changes and alternate readings: '+file,async()=>{
  const blocks=[
   ['綺麗な花ですね綺麗な花ですか言いえ花です綺麗な花です','きれいな｜花《はな》ですね。\n\nきれいな｜鼻《はな》ですか？\n\nいいえ、｜花《はな》です。きれいな｜花《はな》です。'],
   ['旅を吐きます 旅ですか 言いえ旅です旅を吐きます','｜足袋《たび》を　はきます。\n\n｜旅《たび》ですか？\n\nいいえ、｜足袋《たび》です。｜足袋《たび》を　はきます。'],
   ['雨が降ります','｜雨《あめ》が｜降《お》ります。'],
   ['雨が降りますか 言いえ雨です雨が降ります','｜飴《あめ》が｜降《ふ》りますか？\n\nいいえ、｜雨《あめ》です。｜雨《あめ》が｜降《ふ》ります。'],
   ['日本語には同じ音の言葉がたくさんあります難しいですか面白いですか','｜日本語《にほんご》には、｜同《おな》じ｜音《おと》の｜言葉《ことば》が　たくさん　あります。\n\nむずかしいですか？　おもしろいですか？']
  ];
  const document=ruby.parseRubyDocument('[原文]\n'+blocks.map(([,ref])=>ref).join('\n\n'));
  const index=api.buildKnowledgeOriginalSearchIndex(document.text);
  const cues=blocks.map(([text],i)=>({text,start:i*5,end:i*5+4}));
  const timed=practiceTimeline(cues,index);
  assert.deepEqual(timed,cues);
  let sourceLine=-1;
  for(const [i,[raw,ref]] of blocks.entries()){
   const profile=await api.prepareSubtitleReadingProfile(index,document,timed.slice(Math.max(0,i-1),i+2),tokenizer);
   const resolver=api.createSubtitleReferenceResolver({...index,readingProfile:profile});
   if(i===2)assert.equal(resolver.resolve(timed[i]).reason,'ambiguous','repeated lines need a neighbor');
   if(i===3)assert.notEqual(api.createSubtitleReferenceResolver({...index,readingProfile:{...profile,cueReadingKeys:new Map()}}).resolve(timed[i]).aligned,true);
   const result=resolver.resolveWithNeighbours(timed[i],timed[i-1],timed[i+1],{sourceLine,sequential:sourceLine>=0});
   assert.equal(result.aligned,true,raw+' '+JSON.stringify(result));
   assert.equal(result.ranges[0].sourceLine,[1,7,13,15,19][i]);
   sourceLine=result.ranges.at(-1).sourceLine;
   assert.equal(result.raw,raw);
   assert.equal(api.applySubtitleReferencePreference(result).text,ruby.parseRubyDocument(ref).text.replace(/\n+/gu,' '));
   assert.equal(result.reviewDifferences.length>0,i!==2,'pronunciation alone must not confirm spelling changes');
  }
 });
 test('a cue stays aligned after its final source line becomes the document cursor: '+file,()=>{
  const ref='日本語の　あいさつと　教室の　ことば\n\n朝、起きました。\n\n「おはよう」\n\n朝ごはんを　食べます。\n\n「いただきます」';
  const index=api.buildKnowledgeOriginalSearchIndex(ref,{allowWholeDocumentFallback:true});
  const resolver=api.createSubtitleReferenceResolver(index);
  const cue={text:'おはよう朝ごはんを食べます。',start:7.37,end:12.56};
  assert.equal(resolver.resolve(cue,{sourceLine:6,sequential:true}).aligned,undefined,'a forward-only window excludes the start');
  const start=source.indexOf('    const currentTimedSubtitleProjection = useMemo');
  const end=source.indexOf('    const currentSubtitleProjection',start);
  const result=vm.runInNewContext(source.slice(start,end)+'\ncurrentTimedSubtitleProjection',{
   useMemo:fn=>fn(),referenceSubtitleActive:true,subtitleReferenceResolver:resolver,currentIndex:1,
   subtitles:[{text:'日本語の挨拶と教室の言葉朝起きました。'},cue,{text:'いただきます。'}],
   embeddedKnowledgeText:ref,embeddedKnowledgePlaybackProgressRef:{current:{documentText:ref,maxSourceLine:6,anchorState:'anchored',subtitleIndex:1}}
  });
  assert.equal(result.aligned,true);
  assert.deepEqual(Array.from(result.ranges,r=>r.sourceLine),[4,6]);
  assert.equal(api.applySubtitleReferencePreference(result).text,'「おはよう」 朝ごはんを　食べます。');
  assert.deepEqual([cue.start,cue.end],[7.37,12.56]);
 });
 test('subtitle wraps preserve word separators across scripts without forced breaks: '+file,()=>{
  for(const [from,to] of [['教室の　こと\nば\n\n朝、起きました。','教室の　ことば 朝、起きました。'],
   ['Latin with\nspaces.','Latin with spaces.'],['مرحبا\nبالعالم','مرحبا بالعالم'],['école\n日本語','école 日本語'],['𠮷\n川','𠮷川']]){
   assert.equal(api.compactSubtitleReferenceLines(from),to);
  }
 });
 test('unanchored image labels do not steal a spoken cue from the preceding paragraph: '+file,async()=>{
  const ref='関東地方では「｜柏餅《かしわもち》」、関西地方では「ちまき」を食べることが多いです。\n\n｜柏餅《かしわもち》は伝統のお菓子です。\n\n｜柏餅《かしわもち》\n\nちまき';
  const raw='関東地方ではかしわもち関西地方ではちまきを食べることが多いですかしわもちは';
  const {document,index,cue}=await setup(ref,raw);
  const labels={text:'かしわもちちまき'};
  const profile=await api.prepareSubtitleReadingProfile(index,document,[labels,cue],tokenizer);
  const resolver=api.createSubtitleReferenceResolver({...index,readingProfile:profile});
  assert.notEqual(resolver.resolveWithNeighbours(labels,null,cue).aligned,true);
  const result=resolver.resolveWithNeighbours(cue,labels,null);
  assert.equal(result.aligned,true);
  assert.equal(result.ranges[0].sourceLine,1);
  const heading=await setup('たい焼き','タイヤキ');
  assert.equal(heading.resolver.resolve(heading.cue).aligned,true,'a single spoken title remains eligible');
 });
 test('homophones locate for review but negation, dates and repeated locations stay protected: '+file,async()=>{
  const ref='おばあさんは川へ｜洗濯《せんたく》に行きました。';
  const raw='おばあさんは川へ選択に行きました';
  const {resolver,cue,profile,document}=await setup(ref,raw);const result=resolver.resolve(cue);
  assert.equal(result.aligned,true);assert.equal(result.trusted,false);assert.ok(result.reviewDifferences.length);
  const duplicated=api.buildKnowledgeOriginalSearchIndex(document.text+'\n'+document.text.split('\n').slice(1).join('\n'));
  const duplicateProfile=await api.prepareSubtitleReadingProfile(duplicated,ruby.parseRubyDocument('[原文]\n'+ref+'\n'+ref),[cue],tokenizer);
  assert.equal(api.createSubtitleReferenceResolver({...duplicated,readingProfile:duplicateProfile}).resolve(cue).reason,'ambiguous');
  for(const [reference,raw] of [['今日は26日に行きました。','今日は今日に行きました。'],['わたしは鬼の島へ行きません。','わたしは鬼の島へ行きます。']]){
   const value=await setup(reference,raw),found=value.resolver.resolve(value.cue);
   assert.notEqual(found.trusted,true,reference);assert.notEqual(found.alignmentMethod,'reading_context',reference);
  }
 });
}
