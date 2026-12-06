import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const rubyApi=await import('data:text/javascript;base64,'+Buffer.from(readFileSync(new URL('../furigana.js',import.meta.url),'utf8')).toString('base64'));
for(const file of ['yuban-original.jsx','語伴20260713.1-codex.js']) {
    const source=readFileSync(new URL('../'+file,import.meta.url),'utf8');
    const marker=source.split('\n').find(line=>line.startsWith('const KNOWLEDGE_ORIGINAL_MARKER_RE ='));
    const sentenceHelpers=source.slice(source.indexOf('const isAbbreviation ='),source.indexOf('const extractJsonObjectFromText ='));
    const helpers=source.slice(source.indexOf('const normalizeKnowledgeAlignmentText ='),source.indexOf('const MarkdownView ='));
    const api=vm.runInNewContext(marker+'\n'+sentenceHelpers+helpers+'\n({groupSubtitlesByReferenceSentences,createSubtitleReferenceResolver,buildKnowledgeOriginalSearchIndex,applySubtitleReferencePreference,findKnowledgePreciseSubtitleRanges,normalizeSubtitleUnicode})');
    const engine=book=>api.createSubtitleReferenceResolver(api.buildKnowledgeOriginalSearchIndex('[原文]\n'+book));
    test('long unchanged Japanese context locates a short factual ASR substitution for confirmation: '+file,()=>{
        const reference='今年8月、ネパールと中国の国境の近くで、大きい土石流が起こってから、26日で3か月になりました。';
        const raw=reference.replace('26日','今日');
        const result=engine(reference).resolve({text:raw});
        assert.equal(result.aligned,true);assert.equal(result.reviewDifferences.length,1);
        assert.equal(result.reviewDifferences[0].edit.from,'今');assert.equal(result.reviewDifferences[0].edit.to,'26');
        assert.equal(result.trusted,false);assert.equal(result.raw,raw);
        assert.equal(engine(reference+'\n'+reference).resolve({text:raw}).reason,'ambiguous');
    });
    test('anchored date wording aligns at sentence start and inside a sentence without changing speech or timing: '+file,()=>{
        const earlier='11月30日この看板の電気が消えました。';
        const following='古くなったので新しくするためです。';
        const last='新しい看板は2027年の春にできて、また電気で光ります。';
        const cues=[
            {text:'おととい、この看板の電気が消えました。',start:20.04,end:23.60},
            {text:'古くなったので、新しくするためです。',start:24.92,end:27.98},
            {text:'新しい看板は来年の春にできてまた電気で光ります',start:47.40,end:53.48}
        ];
        const resolver=engine(earlier+following+'\n'+last);
        for(const [i,source] of [[0,earlier],[2,last]]){
            const match=resolver.resolveInTimeline(cues,i);
            assert.equal(match.aligned,true);
            assert.equal(match.trusted,false);
            assert.equal(match.ranges.length,1);
            assert.equal(match.ranges[0].text,source.slice(0,-1));
            const [choice]=match.reviewDifferences;
            assert.equal(choice.requiresConfirmation,true);
            const preview=api.applySubtitleReferencePreference(match);
            assert.equal(preview.text,cues[i].text);
            assert.equal(preview.pendingReviewCount,1);
            assert.equal(preview.provisionalReviewCount,0);
            assert.equal(api.applySubtitleReferencePreference(match,new Set([choice.signature])).text,source);
            const original=api.applySubtitleReferencePreference(match,null,new Set([choice.signature]));
            assert.equal(original.text,cues[i].text);
            assert.equal(original.pendingReviewCount,0);
        }
        assert.equal(resolver.resolveInTimeline(cues,1).text,following);
        assert.deepEqual(cues.map(({start,end})=>[start,end]),[[20.04,23.60],[24.92,27.98],[47.40,53.48]]);
        assert.equal(engine(last+'\n'+last).resolve(cues[2]).reason,'ambiguous');
        const distinct=last.replace('2027','2028');
        assert.equal(engine(last).resolve({text:distinct}).aligned,undefined);
        const long=last.replace('の春に','の春の終わりに予定どおり');
        assert.equal(engine(long).resolve({text:long.replace('2027','2028')}).aligned,undefined);
    });
    test('anchored quantities can be reviewed with RTL text and combining marks: '+file,()=>{
        const raw='العام القادم سَيَبدأ العمل على تجديد المبنى الرئيسي.';
        const ref='٢٠٢٧ سَيَبدأ العمل على تجديد المبنى الرئيسي.';
        const result=engine(ref).resolve({text:raw});
        assert.equal(result.aligned,true);
        assert.equal(result.reviewDifferences[0].edit.from,'العام القادم');
        assert.equal(result.reviewDifferences[0].edit.to,'٢٠٢٧');
        assert.equal(api.applySubtitleReferencePreference(result).text,raw);
    });
    test('numeric spelling folds equal values and keeps units, conflicting values and nonnumeric words distinct: '+file,()=>{
        const key=api.normalizeSubtitleUnicode;
        const equivalents=[
            ['もう一度聞いてください','もう１度　聞いてください'],
            ['十二本買いました','１２本買いました'],
            ['ミーティングは二千二十六年です','ミーティングは２０２６年です'],
            ['一万二千三百四十五人が参加','12345人が参加'],
            ['第二百零五回','第205回'],
            ['قابلت ١٢ شخصًا','قابلت 12 شخصًا'],
            ['यह १२ वर्ष पुराना है।','यह 12 वर्ष पुराना है।']
        ];
        for(const [spoken,printed] of equivalents){
            assert.equal(key(spoken).key,key(printed).key,spoken);
            const result=engine(printed).resolve({text:spoken});
            assert.equal(result.aligned,true,JSON.stringify(result));
            assert.equal(result.trusted,true);
            assert.equal(result.text,printed);
        }
        for(const [a,b] of [['一度','2度'],['十二本','21本'],['二度','2回'],['二百五本','205本'],['二百五本','250本'],
            ['一緒に出発','1緒に出発'],['千葉に行きます','1000葉に行きます'],['−一度','1度'],['1.5度','15度'],['1:05','105'],['رقم ١٢','رقم ٢١']]){
            assert.notEqual(key(a).key,key(b).key,a+' '+b);
        }
        for(const ref of ['−一度聞いてください','12度聞いてください','3.2度聞いてください']){
            const raw=ref.startsWith('−')?'1度聞いてください':'2度聞いてください';
            assert.notEqual(engine(ref).resolve({text:raw}).trusted,true,ref+' must not match a numeric suffix');
        }
    });
    test('a verified preceding range consumes the greeting and the next timed cue matches only the remainder: '+file,()=>{
        const ref='「みなさん、聞いてください」\n\n先生が　言いました。\n\n「みなさん、もう１度　聞いてください」\n\n日本語の　授業が　終わりました。';
        const resolver=engine(ref);
        const previous={text:'みなさん聞いてください 先生が言いましたみなさん',start:58.17,end:65.90};
        const cue={text:'もう一度聞いてください',start:65.90,end:69.43};
        const next={text:'日本語の授業が終わりました',start:69.43,end:75.16};
        const prior=resolver.resolve(previous);
        assert.equal(prior.ranges.at(-1).text,'みなさん');
        const result=resolver.resolveWithNeighbours(cue,previous,next,{sourceLine:prior.ranges.at(-1).sourceLine,sequential:true});
        assert.equal(result.alignmentMethod,'unicode_exact');
        assert.equal(result.ranges.length,1);
        assert.equal(result.ranges[0].start,prior.ranges.at(-1).end+1,'starts after the already mapped words and comma');
        assert.equal(result.ranges[0].text,'もう１度　聞いてください');
        assert.equal(api.applySubtitleReferencePreference(result).text,'もう１度　聞いてください」');
        assert.deepEqual([previous.end,cue.start,cue.end,next.start],[65.90,65.90,69.43,69.43]);
        const wrong=resolver.resolveWithNeighbours({...cue,text:'もう二度聞いてください'},previous,next);
        assert.notEqual(wrong.trusted,true);
    });
    test('actual NHK subtitle has both a date error and a kana counter difference: '+file,()=>{
        const ref='今年8月、ネパールと中国の国境の近くで、大きい土石流が起こってから、26日で3か月になりました。';
        const raw='今年8月 、ネパールと中国の国境の近くで 、大きい土石流が起こってから 、今日で3ヶ月になりました 。';
        const resolver=engine(ref),cue={text:raw},result=resolver.resolveWithNeighbours(cue,null,{text:'ネパールと中国で今までに1500人以上が亡くなりました。'});
        assert.equal(result.aligned,true,JSON.stringify(result));assert.equal(result.reviewDifferences.length,2);
        let corrected=raw;for(const item of [...result.reviewDifferences].sort((a,b)=>b.edit.start-a.edit.start))corrected=corrected.slice(0,item.edit.start)+item.edit.text+corrected.slice(item.edit.end);
        assert.equal(api.normalizeSubtitleUnicode(corrected).key,api.normalizeSubtitleUnicode(ref).key);
    });
    test('a reviewable difference inside three LRC cues does not block complete sentence playback: '+file,()=>{
        const ref='今年8月、ネパールと中国の国境の近くで、大きい土石流が起こってから、26日で3か月になりました。';
        const next='ネパールと中国で、今までに1500人以上が亡くなりました。';
        const cues=[
            {text:'今年8月、',start:.93,end:3.24},
            {text:'ネパールと中国の国境の近くで、大きい土石流が起こってから、今日で3ヶ月にな',start:3.24,end:11.09},
            {text:'りました。',start:11.09,end:13.03},
            {text:next,start:13.03,end:20.98}
        ];
        const index=api.buildKnowledgeOriginalSearchIndex('[原文]\n'+ref+'\n'+next);
        const group=input=>api.groupSubtitlesByReferenceSentences(input,index);
        const grouped=group(cues);
        assert.equal(grouped.length,2);
        assert.equal(grouped[0].start,.93);assert.equal(grouped[0].end,13.03);
        for(let i=0;i<3;i++)assert.equal(grouped[0].sourceCues[i],cues[i]);
        assert.equal(grouped[1],cues[3]);
        assert.match(grouped[0].text,/^今年8月、.*今日で3ヶ月になりました。$/u);
        const result=api.createSubtitleReferenceResolver(index).resolveInTimeline(grouped,0);
        assert.equal(result.ranges[0].text,ref);
        assert.equal(result.reviewDifferences.length,2);
        const date=result.reviewDifferences.find(item=>item.requiresConfirmation);
        const preview=api.applySubtitleReferencePreference(result);
        assert.equal(preview.pendingReviewCount,2);
        assert.match(preview.text,/今日で3か月になりました。$/u);
        assert.match(api.applySubtitleReferencePreference(result,new Set([date.signature])).text,/26日で3か月になりました。$/u);
        assert.equal(group([cues[0],cues[1],cues[3]]).length,3,'do not invent the last cue');
        assert.equal(group([cues[0],{...cues[1],start:5},cues[2],cues[3]]).length,4,'keep a timing gap outside the sentence');
        assert.equal(group([cues[0],{...cues[1],text:cues[1].text.replace('今日','25日')},cues[2],cues[3]]).length,4,'do not merge conflicting dates');
    });
    test('an opening cue can match separated headings through the real article opening: '+file,()=>{
        const parent='World Desk',title='Politics',body='Spain’s Socialist Party lost a general election, bringing an end to eight years in power.';
        const open={text:parent+', '+title,start:2.18,end:4.98};
        const first={text:body,start:6.56,end:12.58};
        const ref=[parent,'Books','','An earlier section','An earlier unrelated sentence.', '',parent,title,'Business','Cartoon','',title,'Dec 3rd 2026',body].join('\n');
        const index=api.buildKnowledgeOriginalSearchIndex('[原文]\n'+ref);
        const resolver=api.createSubtitleReferenceResolver(index);
        for(const cues of [[open,first],api.groupSubtitlesByReferenceSentences([open,first],index)]){
            const result=resolver.resolveInTimeline(cues,0);
            assert.equal(result.alignmentMethod,'opening_heading');
            assert.equal(result.ranges.map(r=>r.sourceLine).join(','),'7,12');
            assert.equal(api.applySubtitleReferencePreference(result).text,open.text);
            assert.deepEqual([cues[0].start,cues[0].end],[2.18,4.98]);
        }
        assert.notEqual(resolver.resolveInTimeline([open,{...first,text:'An unrelated cue starts here.'}],0).alignmentMethod,'opening_heading');
        assert.notEqual(engine(ref+'\n'+body).resolveInTimeline([open,first],0).alignmentMethod,'opening_heading','a repeated opening cannot certify a title');
        const japanese=engine('第一部\n案内\nニュース\n２０２６年１２月\n新しい看板は電気で光ります。');
        const ja=japanese.resolveInTimeline([{...open,text:'第一部、ニュース'},{...first,text:'新しい看板は電気で光ります。'}],0);
        assert.equal(ja.alignmentMethod,'opening_heading');
        assert.equal(ja.ranges.map(r=>r.text).join(','),'第一部,ニュース');
    });
    test('apostrophe placement can locate full English possessives while preserving the spoken number: '+file,()=>{
        const a="The Emirati's withdrawal is a blow to America's half-hearted efforts to reach a";
        const b='peace deal.';
        const source='The Emiratis’ withdrawal is a blow to America’s half-hearted efforts to reach a peace deal.';
        const previous='The UAE has been accused of supporting the group, which the UAE denies.';
        const next='Thousands of people fled their homes as rebels advanced on strategic cities.';
        const index=api.buildKnowledgeOriginalSearchIndex('[原文]\n'+previous+' '+source+'\n'+next);
        const cues=[{text:a,start:323.72,end:328.40},{text:b,start:328.40,end:328.98}];
        const smart={text:a+' '+b,start:323.72,end:328.98};
        const resolver=api.createSubtitleReferenceResolver(index);
        for(const timeline of [[smart],api.groupSubtitlesByReferenceSentences(cues,index,[smart])]){
            assert.equal(timeline.length,1);
            const match=resolver.resolveInTimeline(timeline,0);
            assert.equal(match.ranges[0].text,source.slice(0,-1));
            const [review]=match.reviewDifferences;
            assert.equal(review.edit.to,'Emiratis’');
            assert.equal(review.requiresConfirmation,true);
            assert.equal(api.applySubtitleReferencePreference(match).text,smart.text);
            assert.match(api.applySubtitleReferencePreference(match,new Set([review.signature])).text,/^The Emiratis’ withdrawal/u);
            assert.deepEqual([timeline[0].start,timeline[0].end],[323.72,328.98]);
        }
        const reversed=engine(smart.text).resolve({text:source});
        assert.equal(reversed.reviewDifferences[0].edit.to,"Emirati's");
        assert.equal(reversed.reviewDifferences[0].requiresConfirmation,true);
    });
    test('complete-sentence mode keeps an existing aligned merge when the source range includes the terminal: '+file,()=>{
        const parts=[
            'Alberto Nunes Frejó, the likely incoming Prime Minister, said his priority will be',
            'resolving the migrant crisis in Ceuta, a Spanish territory abutting Morocco in',
            'North Africa.'
        ];
        const ref=parts.join(' ').replace('Nunes Frejó','Núñez Feijóo').replace('Prime Minister','prime minister').replace('North Africa','north Africa');
        const next='Up to 100,000 migrants poured into the exclave in July and thousands still remain.';
        const cues=parts.map((text,i)=>({text,start:[32.84,38.62,43.56][i],end:[38.62,43.56,44.24][i]}));
        const nextCue={text:next,start:44.24,end:50.9};
        const smart={text:parts.join(' '),start:32.84,end:44.24};
        const index=api.buildKnowledgeOriginalSearchIndex('[原文]\nThe party won the most seats. '+ref+' '+next);
        const resolver=api.createSubtitleReferenceResolver(index);
        const off=resolver.resolveInTimeline([smart,nextCue],0);
        assert.equal(off.ranges[0].text,ref,'aligned range includes the sentence terminal');
        const grouped=api.groupSubtitlesByReferenceSentences([...cues,nextCue],index,[smart,nextCue]);
        assert.equal(grouped.length,2);
        assert.equal(grouped[0].start,smart.start);
        assert.equal(grouped[0].end,smart.end);
        assert.equal(grouped[0].text,smart.text);
        assert.equal(grouped[1],nextCue);
        const on=resolver.resolveInTimeline(grouped,0);
        assert.equal(on.reviewDifferences.length,off.reviewDifferences.length);
        assert.equal(api.applySubtitleReferencePreference(on).text,api.applySubtitleReferencePreference(off).text);
    });
    test('reviewed grouping keeps whitespace and combining marks in RTL sentences: '+file,()=>{
        const first='هذه جملة طويلة من الكتاب لنختبر',tail='مطابقة النص بشكل صحيح مع باقي المحتوى؟';
        const index=api.buildKnowledgeOriginalSearchIndex('[原文]\n'+first+' '+tail);
        const raw=tail.replace('مطابقة','مُطابقة');
        const cues=[{text:first,start:0,end:4},{text:raw,start:4,end:10}];
        const grouped=api.groupSubtitlesByReferenceSentences(cues,index);
        assert.equal(grouped.length,1);
        assert.equal(grouped[0].text,first+' '+raw);
        assert.equal(grouped[0].end,10);
    });
    test('mixed correction choices retain positional NHK month ruby through the subtitle resolver: '+file,()=>{
        const doc=rubyApi.parseRubyDocument('[原文]\n今年8｜月《がつ》、ネパールと中国の国境の近くで、大きい土石流が起こってから、26｜日《にち》で3か｜月《げつ》になりました。');
        const resolver=api.createSubtitleReferenceResolver(api.buildKnowledgeOriginalSearchIndex(doc.text));
        const raw=doc.text.split('\n')[1].replaceAll('、',' 、').replace('26日','今日').replace('3か月','3ヶ月');
        const aligned=resolver.resolveWithNeighbours({text:raw},null,null);
        const date=aligned.reviewDifferences.find(item=>item.edit.to.includes('26'));
        assert.ok(date);
        const display=api.applySubtitleReferencePreference(aligned,null,new Set([date.signature]));
        assert.match(display.text,/今日で3か月/);
        const result=rubyApi.projectAlignedRuby(display.text,doc,display.ranges);
        assert.deepEqual(result.map(item=>[item.base,item.reading]),[['月','がつ'],['月','げつ']]);
    });
    test('Japanese user heading and long sentence ignore Markdown and typographic spacing: '+file,()=>{
        const title='第一回 小説家は寛容な人種なのか';
        const raw='* 第一回 *小説家は寛容な人種なのか?';
        const book='目次\n'+title+'\n第二回 小説家になった頃';
        const cue={text:raw,start:15,end:20};
        const result=api.applySubtitleReferencePreference(engine(book).resolve(cue));
        assert.equal(result.aligned,true,JSON.stringify(result));assert.equal(result.text,title);
        assert.equal(result.raw,raw);assert.equal(result.referenceTextApplied,true);
        assert.equal(cue.text,raw);assert.equal(cue.start,15);assert.equal(cue.end,20);
        assert.equal(result.ranges[0].sourceLine,2);assert.equal(result.ranges[0].start,0);
        assert.equal(result.ranges[0].text,title);
        const ref='小説について語ります、というと最初から話の間口が広くなりすぎてしまいそうなので、まずとりあえず小説家というものについて語ります。';
        const subtitle='小説について語ります 、というと最初から話の間口が広くなりすぎてしまいそうなので 、まずとりあえず小説家というものについて語ります 。';
        const full=engine(ref+'その方が具体的だし、目にも見えるし、比較的話が進めやすいのではないかと思います。').resolve({text:subtitle});
        assert.equal(full.aligned,true);assert.equal(full.text,ref);assert.equal(full.ranges[0].text,ref.slice(0,-1));
        const ranges=api.findKnowledgePreciseSubtitleRanges(ref,subtitle);
        assert.equal(ranges.length,1);assert.equal(ref.slice(ranges[0].start,ranges[0].end),ref.slice(0,-1));
    });
    test('Unicode offsets retain combining marks, RTL, unspaced scripts, widths and mixed-language text: '+file,()=>{
        const fixtures=[
            ['「これは日本語の引用文です。」','*これは日本語の引用文です*'],
            ['한글 문장을 정확하게 비교합니다.','**한글 문장을 정확하게 비교합니다**'],
            ['السَّلَامُ عَلَيْكُمْ جميعاً.','*السَّلَامُ عَلَيْكُمْ جميعاً*'],
            ['यह एक सरल परीक्षण वाक्य है।','**यह एक सरल परीक्षण वाक्य है**'],
            ['นี่คือข้อความสำหรับทดสอบภาษาไทย','*นี่คือข้อความสำหรับทดสอบภาษาไทย*'],
            ['Это точное предложение для проверки.','**Это точное предложение для проверки**'],
            ['AIモデルを２０２６年に検証します。','*AIモデルを2026年に検証します*'],
            ['日本語とcaféを比較します。','日本語とcafe\u0301を比較します'],
            ['😀序文\n第一回 **小説家**は寛容な人種なのか','*第一回*小説家は寛容な人種なのか']
        ];
        for(const [ref,raw] of fixtures){
            const result=engine(ref).resolve({text:raw});
            assert.equal(result.aligned,true,ref+' '+JSON.stringify(result));
            for(const range of result.ranges)assert.equal(ref.split('\n')[range.sourceLine-1].slice(range.start,range.end),range.text);
            let reconstructed=raw;
            for(const edit of [...result.edits].sort((a,b)=>b.start-a.start))reconstructed=reconstructed.slice(0,edit.start)+edit.text+reconstructed.slice(edit.end);
            assert.equal(reconstructed,result.text);
            assert.equal(result.text.includes('*'),false);
        }
        assert.notEqual(api.normalizeSubtitleUnicode('السَّلَامُ').key,api.normalizeSubtitleUnicode('السلام').key,'do not erase meaningful combining marks');
        assert.notEqual(api.normalizeSubtitleUnicode('한글 문장').key,api.normalizeSubtitleUnicode('한글문장').key,'retain word boundaries where meaningful');
    });
    test('multilingual complete-sentence grouping keeps exact contiguous audio and refuses missing speech: '+file,()=>{
        const first='小説について語ります、というと話が広くなりすぎるので、';
        const tail='まず小説家について語ります。';
        const next='その方が具体的だと思います。';
        const cues=[{text:first,start:10,end:15},{text:'*'+tail+'*',start:15,end:20},{text:next,start:20,end:25}];
        const index=api.buildKnowledgeOriginalSearchIndex('[原文]\n'+first+tail+next);
        const grouped=api.groupSubtitlesByReferenceSentences(cues,index);
        assert.equal(grouped.length,2);assert.equal(grouped[0].start,10);assert.equal(grouped[0].end,20);
        assert.equal(grouped[0].sourceCues[0],cues[0]);assert.equal(cues.length,3);
        assert.equal(engine(first+tail).resolve(grouped[0]).text,first+tail);
        assert.equal(api.groupSubtitlesByReferenceSentences([{...cues[0]},{...cues[1],start:18}],index).length,2,'a gap cannot be covered by invented audio');
        assert.equal(api.groupSubtitlesByReferenceSentences([{text:first.replace('話が',''),start:10,end:15},cues[1]],index).length,2,'missing content stays separate');
    });
    test('mixed English and Japanese cues keep both sentence strategies and their own timestamps: '+file,()=>{
        const first='Sleeves on, Vera nods at her reflection and marches to the kitchen';
        const tail='where she gulps down a pint of room-temperature water.';
        const jaFirst='ここから詳しく説明しますが、',jaLast='最初にこの文章を読んでください。';
        const cues=[{text:first.slice(8),start:0,end:3},{text:tail,start:3,end:6},{text:jaFirst,start:6,end:8},{text:jaLast,start:8,end:12}];
        const index=api.buildKnowledgeOriginalSearchIndex('[原文]\n'+first+' '+tail+' '+jaFirst+jaLast);
        const grouped=api.groupSubtitlesByReferenceSentences(cues,index);
        assert.equal(grouped.length,2);
        assert.equal(grouped[0].referenceSentencePrefix,'Sleeves ');
        assert.equal(grouped[0].sourceCues[0],cues[0]);
        assert.equal(grouped[0].end,6);
        assert.equal(grouped[1].sourceCues[0],cues[2]);
        assert.equal(grouped[1].end,12);
    });
    test('Unicode grouping and correction share Arabic and Indic sentence boundaries: '+file,()=>{
        const samples=[
            ['هذه جملة طويلة من الكتاب لنختبر', 'مطابقة النص بشكل صحيح؟','مطابقة','مطابقه','ثم نقرأ الجملة التالية.'],
            ['यह पुस्तक का एक लंबा वाक्य है', 'जिससे हम परिणाम की जाँच करेंगे।','परिणाम','परिनाम','इसके बाद अगला वाक्य है।'],
            ['이것은 책에서 가져온 긴 문장이라서', '정확한 결과를 비교할 수 있습니다.','결과를','결과롤','다음 문장을 읽습니다.']
        ];
        for(const [first,tail,word,asr,next] of samples){
            const reference=first+' '+tail;
            const raw=reference.replace(word,asr);
            const source=reference+' '+next;
            const result=engine(source).resolve({text:raw});
            assert.equal(result.aligned,true,JSON.stringify(result));
            assert.equal(result.trusted,false);
            assert.ok(result.reviewDifferences.length);
            assert.equal(api.applySubtitleReferencePreference(result).text,reference);
            const index=api.buildKnowledgeOriginalSearchIndex('[原文]\n'+source);
            const grouped=api.groupSubtitlesByReferenceSentences([{text:first,start:1,end:4},{text:tail,start:4,end:8}],index);
            assert.equal(grouped.length,1,source);
            assert.equal(grouped[0].end,8);
        }
    });
    test('cross-script reference lookup keeps content boundaries and numeric punctuation: '+file,()=>{
        const ref='日本語の説明。 OpenAI Whisper is used here. 続きです。';
        const found=engine(ref).resolve({text:'OpenAI Whisper is used here.'});
        assert.equal(found.aligned,true);
        assert.equal(found.ranges[0].text,'OpenAI Whisper is used here');
        assert.notEqual(engine('La réponse commence par incompréhensible.').resolve({text:'compréhensible'}).aligned,true);
        assert.notEqual(api.normalizeSubtitleUnicode('السعر ٣٫١٤').key,api.normalizeSubtitleUnicode('السعر ٣١٤').key);
        assert.notEqual(api.normalizeSubtitleUnicode('عدد ١٬٠٠٠').key,api.normalizeSubtitleUnicode('عدد ١٠٠٠').key);
    });
    test('repeated Unicode positions need real neighbour evidence and invalid semantics never auto-match: '+file,()=>{
        const title='第一回 小説家は寛容な人種なのか';
        const next='ここから小説について語ります。';
        const middle='別の段落が続きます。';
        const book=title+'\n'+middle+'\n'+title+'\n'+next;
        const resolver=engine(book),cue={text:'*第一回* 小説家は寛容な人種なのか?'};
        const ambiguous=resolver.resolve(cue);
        assert.equal(ambiguous.reason,'ambiguous');assert.equal(ambiguous.candidateCount,2);
        assert.equal(ambiguous.candidates[0].ranges[0].sourceLine,1);assert.equal(ambiguous.candidates[1].ranges[0].sourceLine,3);
        const located=resolver.resolveWithNeighbours(cue,null,{text:next});
        assert.equal(located.aligned,true);assert.equal(located.ranges[0].sourceLine,3);
        const following=resolver.resolveWithNeighbours({text:next},cue,null);
        assert.equal(following.aligned,true);assert.equal(following.ranges[0].sourceLine,4);
        assert.notEqual(engine('日本語の数値は3.14です。').resolve({text:'日本語の数値は314です。'}).trusted,true);
        assert.notEqual(engine('日本語の数値は-3です。').resolve({text:'日本語の数値は3です。'}).trusted,true);
        assert.notEqual(engine('これは正しくありません。').resolve({text:'これは正しいです。'}).trusted,true);
        assert.notEqual(engine('日本語とcaféを比較します。').resolve({text:'日本語とcafeを比較します。'}).trusted,true);
        const partial=engine('前の言葉。小説について語ります。その方が具体的です。').resolve({text:'小説について'});
        assert.equal(partial.aligned,true);assert.equal(partial.text,'小説について');
    });
}
