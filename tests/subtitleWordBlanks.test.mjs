import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { build } from 'esbuild';
const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../', import.meta.url));
const flatten = node => Array.isArray(node) ? node.flatMap(flatten)
    : node && typeof node === 'object' ? [node, ...flatten(node.props?.children)] : [];
for (const file of ['yuban-original.jsx', '語伴20260713.1-codex.js']) {
    const source = fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    const code = source.slice(source.indexOf('const tokenizeSubtitlePractice ='), source.indexOf('const SubtitlePractice ='));
    const api = vm.runInNewContext(code + '\n({buildSubtitlePracticeNameContext,buildSubtitlePracticeNameHints,tokenizeSubtitlePractice, updateSubtitlePracticeAnswer, isSubtitlePracticeAnswerCorrect, isSubtitlePracticeTextHit, getSubtitlePracticeProgress, findSubtitlePracticeBlank, focusSubtitlePracticeBlank, installSubtitlePracticeFocus, getSubtitlePracticeLetterHints, syncSubtitlePracticeLetterOverlay, getSubtitlePracticeLetterAlignment, copySubtitlePracticeField,copySubtitlePracticeText,buildSubtitlePracticeDualTokens,buildSubtitlePracticeDeletionDisplay,getSubtitlePracticeDualAlignment})');
    const tokens = text => api.tokenizeSubtitlePractice(text, 'en-US');
    const join = items => items.map(item => item.kind === 'literal' ? item.text : item.parts.map(part => part.text).join('')).join('');
    test('blanks preserve punctuation, whitespace, contractions and multilingual text: ' + file, () => {
        for (const text of ['“Don’t stop,” she said.\nIt’s 2026!', '你好，世界！日本語です。', 'café — déjà vu? 3.14']) {
            const parts = tokens(text);
            assert.equal(join(parts), text);
            for (const word of parts.filter(item => item.kind === 'word')) {
                for (const part of word.parts.filter(item => item.kind === 'letters')) assert.match(part.text, /^[\p{L}\p{M}\p{N}]+$/u);
            }
        }
        const fallback = vm.runInNewContext(code + '\ntokenizeSubtitlePractice', { Intl: {} });
        assert.equal(join(fallback("Don't stop!\n再見。")), "Don't stop!\n再見。");
    });
    test('English accepts unaccented Latin input while other learning languages stay strict: ' + file, () => {
        for(const [word,typed] of [['café','cafe'],['naïve','naive'],['résumé','resume'],['cafe\u0301','cafe']]) {
            for(const language of ['en','en-US','en-GB','fr-FR','es','de','']) {
                const token=api.tokenizeSubtitlePractice(word,language)[0];
                const answer=api.updateSubtitlePracticeAnswer(token,null,0,typed);
                assert.equal(api.isSubtitlePracticeAnswerCorrect(token,answer),language.startsWith('en'),word+' '+language);
                if(language.startsWith('en')) {
                    assert.equal(answer.values[0],token.parts[0].text,'completion restores original spelling');
                    assert.equal(api.getSubtitlePracticeDualAlignment(token.parts[0],typed).matchedCount,typed.length);
                }
            }
        }
        const source='a café',projection={raw:'a coffee',text:source,changed:true,edits:[{start:2,end:8,text:'café',from:'coffee'}]};
        const word=api.buildSubtitlePracticeDualTokens(source,'en-US',[],projection).find(token=>token.corrected);
        assert.equal(api.isSubtitlePracticeAnswerCorrect(word,api.updateSubtitlePracticeAnswer(word,null,0,'cafe')),true,'dual answers share the same English input rule');
        const french=api.tokenizeSubtitlePractice('café','fr-FR')[0];
        assert.equal(api.isSubtitlePracticeAnswerCorrect(french,api.updateSubtitlePracticeAnswer(french,null,0,'café')),true);
    });
    test('unspaced fallback retains marks, digit runs and literal context: ' + file, () => {
        const fallback=vm.runInNewContext(code+'\ntokenizeSubtitlePractice',{Intl:{}});
        for(const [text,language,expected] of [
            ['［音楽］日本語26日。','ja',['日','本','語','26','日']],
            ['你好，世界！','zh',['你','好','世','界']],
            ['ก้ไป','th',['ก้','ไ','ป']],
            ['カ\u3099かな','ja',['カ\u3099','か','な']]
        ]) {
            const parts=fallback(text,language);
            assert.equal(join(parts),text);
            assert.deepEqual(Array.from(parts.filter(part=>part.kind==='word'),part=>part.parts[0].text),expected);
        }
        const text='日本語を勉強します。';
        assert.equal(JSON.stringify(api.tokenizeSubtitlePractice(text,'invalid_locale')).replaceAll('invalid_locale','ja'),
            JSON.stringify(api.tokenizeSubtitlePractice(text,'ja')));
    });
    test('answers respect locale, join controls and Japanese width variants: ' + file, () => {
        for(const [language,expected,accepted,rejected] of [
            ['ja','ガ','ｶﾞ','カ'],['ja','26','２６','②⑥'],['ja','きょう','きょう','きよう'],
            ['tr','ışık','IŞIK','İŞİK'],['fa','می‌روم','می‌روم','میروم'],
            ['hi','क्‍ष','क्‍ष','कष'],['th','ก้าว','ก้าว','กาว']
        ]) {
            const word=api.tokenizeSubtitlePractice(expected,language)[0];
            assert.equal(word.parts.length,1);
            assert.equal(api.isSubtitlePracticeAnswerCorrect(word,api.updateSubtitlePracticeAnswer(word,null,0,accepted)),true);
            assert.equal(api.isSubtitlePracticeAnswerCorrect(word,api.updateSubtitlePracticeAnswer(word,null,0,rejected)),false);
        }
        const german=api.tokenizeSubtitlePractice('Sie liest ein Buch.','de');
        assert.ok(german.some(word=>word.parts?.[0]?.text==='Buch'));
        const aligned=api.getSubtitlePracticeDualAlignment({text:'ガ',language:'ja'},'ｶﾞ');
        assert.equal(aligned.matchedCount,1);
        for(const [language,options,rejected] of [
            ['en',['−26','26'],'-26'],['en',['-26','25'],'26'],['fr',["l’été",'été'],'lété'],
            ['fa',['می‌روم','رفتم'],'میروم']
        ]) {
            const word={parts:[{kind:'letters',index:0,text:options[0],language,accepted:options}]};
            assert.equal(api.isSubtitlePracticeAnswerCorrect(word,api.updateSubtitlePracticeAnswer(word,null,0,rejected)),false);
        }
    });
    test('partial corrections keep whole alternatives in both writing directions: ' + file, () => {
        for(const [language,raw,text,edits,alternatives] of [
            ['ja','今日です。','26日です。',[{start:0,end:1,text:'26'}],['26日','今日']],
            ['ja','26日です。','今日です。',[{start:0,end:2,text:'今'}],['今日','26日']],
            ['en','The hat is here.','The cats are here.',[
                {start:4,end:5,text:'c'},{start:7,end:7,text:'s'},{start:8,end:10,text:'are'}
            ],['cats','hat']],
            ['th','เราไม่ไป','เราไม่มา',[{start:6,end:8,text:'มา'}],['มา','ไป']]
        ]) {
            const parts=api.buildSubtitlePracticeDualTokens(text,language,[],{raw,text,edits,changed:true});
            assert.equal(join(parts),text);
            const word=parts.find(part=>part.corrected);
            assert.deepEqual(Array.from(word.parts[0].accepted),alternatives);
            for(const value of alternatives)
                assert.equal(api.isSubtitlePracticeAnswerCorrect(word,api.updateSubtitlePracticeAnswer(word,null,0,value)),true);
        }
    });
    test('letter hints align noncontiguous ordered letters without changing what was typed: ' + file, () => {
        const runs = (answer, typed) => Array.from(api.getSubtitlePracticeLetterHints(answer, typed), run => ({ text: run.text, matched: run.matched }));
        assert.deepEqual(runs('afternoon', 'aftex'), [{ text: 'afte', matched: true }, { text: 'x', matched: false }]);
        assert.deepEqual(runs('afternoon', 'xternooy'), [{ text: 'x', matched: false }, { text: 'ternoo', matched: true }, { text: 'y', matched: false }]);
        assert.deepEqual(runs('attending', 'tten'), [{ text: 'tten', matched: true }]);
        assert.deepEqual(runs('abc', 'xyz'), [{ text: 'xyz', matched: false }]);
        assert.deepEqual(runs('banana', 'anaxban'), [{ text: 'ana', matched: true }, { text: 'xba', matched: false }, { text: 'n', matched: true }], 'repeated letters map once in answer order');
        assert.deepEqual(runs('CAFÉ', 'xCafe\u0301y'), [{ text: 'x', matched: false }, { text: 'Cafe\u0301', matched: true }, { text: 'y', matched: false }]);
        assert.deepEqual(runs('word', ''), []);
        const fallback = vm.runInNewContext(code + '\ngetSubtitlePracticeLetterHints', { Intl: {} });
        assert.equal(fallback('CAFÉ', 'cafe\u0301')[0].matched, true);
    });
    test('answer-position slots show every missing letter and do not reuse repeated characters: ' + file, () => {
        const pattern = alignment => Array.from(alignment.slots, slot => slot.matched ? slot.text : '_').join('');
        assert.equal(pattern(api.getSubtitlePracticeLetterAlignment('afternoon', 'ftn')), '_ft__n___');
        assert.equal(pattern(api.getSubtitlePracticeLetterAlignment('afternoon', 'aon')), 'a_____o_n');
        const repeated = api.getSubtitlePracticeLetterAlignment('noon', 'oooo');
        assert.equal(pattern(repeated), '_oo_'); assert.equal(repeated.matchedCount, 2);
        assert.equal(pattern(api.getSubtitlePracticeLetterAlignment('word', 'xyz')), '____');
        assert.equal(pattern(api.getSubtitlePracticeLetterAlignment('CAFÉ', 'cFe\u0301')), 'C_FÉ');
    });
    test('copy selects the field and supports Clipboard API, fallback and explicit failure: ' + file, async () => {
        const writes = []; let selections = 0, fallbacks = 0;
        const field = { value: 'Good', focus() {}, select() { selections++; }, ownerDocument: {
            defaultView: { navigator: { clipboard: { writeText: async value => writes.push(value) } } },
            execCommand: name => { assert.equal(name, 'copy'); fallbacks++; return true; }
        } };
        assert.equal(await api.copySubtitlePracticeField(field), true);
        assert.deepEqual(writes, ['Good']); assert.equal(selections, 1); assert.equal(fallbacks, 0);
        field.ownerDocument.defaultView.navigator.clipboard.writeText = async () => { throw Error('denied'); };
        assert.equal(await api.copySubtitlePracticeField(field), true); assert.equal(fallbacks, 1);
        field.ownerDocument.execCommand = () => false;
        assert.equal(await api.copySubtitlePracticeField(field), false);
    });
    test('sentence copying falls back to selecting readonly caption text without changing it: ' + file, async () => {
        const saved={id:'previous'},ranges=[{cloneRange:()=>saved}];
        const selection={get rangeCount(){return ranges.length;},getRangeAt:i=>ranges[i],removeAllRanges(){ranges.length=0;},addRange:range=>ranges.push(range)};
        let selected,success=true,copies=0;
        const doc={defaultView:{navigator:{clipboard:{writeText:async()=>{throw Error('unavailable');}}}},getSelection:()=>selection,
            createRange:()=>({selectNodeContents(element){selected=element;}}),execCommand:name=>{assert.equal(name,'copy');copies++;return success;}};
        const caption={textContent:'The corrected bloc agreed.',ownerDocument:doc};
        assert.equal(await api.copySubtitlePracticeText(caption.textContent,caption),true);
        assert.equal(selected,caption);assert.equal(ranges[0],saved);assert.equal(copies,1);
        saved.cloneRange=()=>saved;success=false;
        assert.equal(await api.copySubtitlePracticeText(caption.textContent,caption),false);
        assert.equal(selected,caption);assert.equal(caption.textContent,'The corrected bloc agreed.');
        assert.equal(await api.copySubtitlePracticeText('text',null),false);
    });
    test('deletion display decorates literal gaps without changing words, names or answer indices: ' + file, () => {
        const text='Thanks to Bernard, we agree today.';
        const original=tokens(text),at=text.indexOf(' today');
        const display=api.buildSubtitlePracticeDeletionDisplay(original,text,[{start:at,end:at+1,deleted:'extra'}]);
        assert.equal(display.map(token=>token.kind==='deletion'?token.text:join([token])).join(''),text);
        const originalWords=original.filter(token=>token.kind==='word'),displayWords=display.filter(token=>token.kind==='word');
        assert.equal(displayWords.length,originalWords.length);
        displayWords.forEach((word,index)=>{assert.equal(word,originalWords[index]);assert.equal(word.index,originalWords[index].index);});
        assert.equal(display.find(token=>token.kind==='deletion').text,' ');
        assert.equal(display.find(token=>token.kind==='deletion').deleted,'extra');
        assert.equal(display.filter(token=>token.name).map(token=>token.text).join(''),'Bernard');
        assert.equal(api.buildSubtitlePracticeDeletionDisplay(original,text,[]),original);
        for(const point of [0,text.length-1,text.length]) {
            const marked=api.buildSubtitlePracticeDeletionDisplay(original,text,[{start:point,end:point,deleted:'removed'}]);
            assert.equal(marked.map(token=>token.kind==='deletion'?token.text:join([token])).join(''),text);
            assert.equal(marked.filter(token=>token.kind==='deletion').length,1);
        }
    });
    test('letter overlays follow the native input horizontal scroll: ' + file, () => {
        const overlay = { scrollLeft: 0 };
        const field = { scrollLeft: 37, parentElement: { querySelector: () => overlay } };
        api.syncSubtitlePracticeLetterOverlay(field); assert.equal(overlay.scrollLeft, 37);
        field.scrollLeft = 0; api.syncSubtitlePracticeLetterOverlay(field); assert.equal(overlay.scrollLeft, 0);
    });
    test('bracketed stage directions are visible literals and excluded from exercise totals: ' + file, () => {
        const source = '[ Applause ] - Good afternoon. [Music, laughing\ncontinues] ［掌聲］';
        const parts = tokens(source);
        assert.equal(join(parts), source);
        assert.deepEqual(Array.from(parts.filter(part => part.kind === 'word'), word => word.parts.map(part => part.text).join('')), ['Good', 'afternoon']);
        assert.equal(api.getSubtitlePracticeProgress(parts, {}).total, 2);
        assert.equal(tokens('[Applause]').filter(part => part.kind === 'word').length, 0);
        const fallback = vm.runInNewContext(code + '\ntokenizeSubtitlePractice', { Intl: {} });
        assert.equal(fallback(source).filter(part => part.kind === 'word').length, 2);
    });
    test('names are visible literals and excluded from dictation progress while sentence capitals remain blanks: ' + file, () => {
        const text="Luiz Inácio Lula da Silva was re-elected as Brazil’s president.";
        const parts=api.tokenizeSubtitlePractice(text,'en-US');
        assert.equal(join(parts),text);
        assert.deepEqual(Array.from(parts.filter(part=>part.name),part=>part.text),['Luiz','Inácio','Lula','da','Silva','Brazil’s']);
        assert.equal(parts.filter(part=>part.kind==='word').some(word=>word.parts.some(part=>/Luiz|Inácio|Lula|Silva|Brazil/u.test(part.text))),false);
        const ordinary=tokens('Hello, she made her first campaign speech.');
        assert.equal(ordinary[0].kind,'word');
        const sentence=tokens('She made her speech in Orléans with Joan of Arc.');
        assert.deepEqual(Array.from(sentence.filter(part=>part.name),part=>part.text),['Orléans','Joan','of','Arc']);
        const hinted=api.tokenizeSubtitlePractice('Kherson was the location.','en-US',['Kherson']);
        assert.equal(hinted[0].name,true);
        assert.equal(api.getSubtitlePracticeProgress(hinted,{}).total,3);
        assert.equal(tokens('Maria Ana de la Cruz spoke.').filter(part=>part.kind==='word').length,1);
        const fallback=vm.runInNewContext(code+'\ntokenizeSubtitlePractice',{Intl:{}});
        assert.equal(fallback(text,'en-US').filter(part=>part.name).length,6);
    });
    test('pronoun and negative contractions stay exercise words even in mid-sentence or mistaken name hints: ' + file, () => {
        for(const word of ["I'd","I’m","Iʼve","I'll","We're","You'd","They've","He's","It's","There's","Who's","Let's","Don't","Can't","Wasn't"]){
            const text=`She said ${word} continue.`,parts=api.tokenizeSubtitlePractice(text,'en-US',[word]);
            assert.equal(join(parts),text);
            assert.equal(parts.find(part=>part.name && part.text===word),undefined,word);
            assert.ok(parts.some(part=>part.kind==='word' && part.parts.map(p=>p.text).join('')===word),word);
            assert.ok(!api.buildSubtitlePracticeNameHints([{text}]).includes(word),word);
        }
    });
    test('names learned elsewhere in captions or reference prose remain visible at cue start without exempting lowercase verbs: ' + file, () => {
        const hints=api.buildSubtitlePracticeNameHints([{text:'We spoke with Gared and Will yesterday.'}],
            [{raw:'The guards listened while Szeth explained the plan.'},{raw:'They visited Brazil’s coast with Joan of Arc.'}]);
        for(const name of ['Gared','Will','Szeth','Brazil','Joan']){
            const text=`${name} arrived today.`,parts=api.tokenizeSubtitlePractice(text,'en-US',hints);
            assert.equal(parts[0].name,true,name);assert.equal(join(parts),text);
        }
        assert.equal(api.tokenizeSubtitlePractice('We will return tomorrow.','en-US',hints).filter(part=>part.name).length,0);
        assert.equal(api.tokenizeSubtitlePractice('Will’s horse returned.','en-US',hints)[0].name,true);
        assert.equal(tokens('Hope survives.')[0].kind,'word');
        assert.equal(tokens('“Hope survives.”').find(part=>part.text==='Hope' || part.parts?.some(p=>p.text==='Hope')).kind,'word');
        assert.equal(tokens('Dr. Bernard arrived.').find(part=>part.text==='Bernard').name,true);
        const split=api.tokenizeSubtitlePractice('Joan. Of Arc.','en-US',['Joan of Arc']);
        assert.equal(split.find(part=>part.parts?.some(p=>p.text==='Of')).kind,'word','hints cannot bridge sentence punctuation');
    });
    test('ordinary sentence starters never become visible names through headings, mid-sentence capitals or correction hints: ' + file, () => {
        const words=['There','Certain','Here','Some','Several','Another','Each','Every','Which','What','How','If','Because','Although','Perhaps','Sometimes'];
        // Sometimes is deliberately not on the closed-class exclusion list:
        // ordinary lower-case reference evidence must still protect it.
        const context=api.buildSubtitlePracticeNameContext(words.map(word=>({text:`She said ${word} things happen.`})),
            [{raw:'These things sometimes happen to ordinary people.'}]);
        for(const word of words){
            const text=`${word} things happen.`,hints={...context,names:[...context.names,word]};
            const parts=api.tokenizeSubtitlePractice(text,'en-US',hints);
            assert.equal(parts[0].kind,'word',word);assert.equal(join(parts),text);
            assert.ok(!parts.some(part=>part.name && part.text===word),word);
        }
    });
    test('lowercase reference usage vetoes inferred single names, including capitals inside a sentence, and contexts never leak: ' + file, () => {
        const context=api.buildSubtitlePracticeNameContext([{text:'She said Quiet now.'},{text:'They called it Open today.'}],
            [{raw:'The hallway was quiet and the door was open.'}]);
        for(const word of ['Quiet','Open']){
            assert.ok(!context.names.includes(word),word);
            assert.equal(api.tokenizeSubtitlePractice(`${word} rooms felt strange.`,'en-US',context)[0].kind,'word');
            assert.equal(api.tokenizeSubtitlePractice(`She said ${word} now.`,'en-US',context).find(part=>part.parts?.some(p=>p.text===word)).kind,'word');
        }
        const different=api.buildSubtitlePracticeNameContext([{text:'We met Gared beside the river.'}],[]);
        assert.equal(api.tokenizeSubtitlePractice('Gared returned.','en-US',different)[0].name,true);
        assert.equal(api.tokenizeSubtitlePractice('Gared returned.','en-US',context)[0].kind,'word','a new document cannot inherit earlier name evidence');
    });
    test('title-case headings do not promote their component words, while full names and explicit titles remain visible: ' + file, () => {
        const context=api.buildSubtitlePracticeNameContext([],[{raw:'Silent Forest'},{raw:'She had hope for the future.'},
            {raw:'We met Gared and John Smith yesterday.'}]);
        assert.ok(!context.names.includes('Silent'));assert.ok(!context.names.includes('Forest'));
        assert.equal(api.tokenizeSubtitlePractice('Silent water surrounded them.','en-US',context)[0].kind,'word');
        for(const [text,expected] of [['Gared returned.',['Gared']],['John Smith arrived.',['John','Smith']],
            ['Hope Davis arrived.',['Hope','Davis']],['Dr. Hope arrived.',['Hope']]]){
            const parts=api.tokenizeSubtitlePractice(text,'en-US',context);
            for(const name of expected)assert.ok(parts.some(part=>part.name && part.text===name),text+' / '+name);
        }
        assert.equal(api.tokenizeSubtitlePractice('Hope remains.','en-US',context)[0].kind,'word');
    });
    test('case differences are accepted and replaced by the original subtitle casing: ' + file, () => {
        for (const [target, typed] of [['Good', 'good'], ['afternoon', 'AFTERNOON'], ['iPhone', 'IPHONE'], ['CAFÉ', 'cafe\u0301']]) {
            const word = tokens(target)[0];
            const answer = api.updateSubtitlePracticeAnswer(word, null, 0, typed);
            assert.equal(answer.values[0], target);
            assert.equal(api.isSubtitlePracticeAnswerCorrect(word, answer), true);
            assert.equal(api.isSubtitlePracticeAnswerCorrect(word, { values: [typed] }), true);
            assert.equal(answer.revealed, false);
        }
        const word = tokens('Hope')[0];
        assert.equal(api.isSubtitlePracticeAnswerCorrect(word, api.updateSubtitlePracticeAnswer(word, null, 0, 'hop')), false);
        assert.equal(api.isSubtitlePracticeAnswerCorrect(word, api.updateSubtitlePracticeAnswer(word, null, 0, 'hoped')), false);
        const composing = api.updateSubtitlePracticeAnswer(word, null, 0, 'hope', true);
        assert.equal(composing.values[0], 'hope', 'do not rewrite IME input before composition ends');
        assert.equal(api.updateSubtitlePracticeAnswer(word, composing, 0, 'hope').values[0], 'Hope');
    });
    test('only the complete word is correct, and ? reveals the entire word: ' + file, () => {
        const word = tokens("don't").find(item => item.kind === 'word');
        let answer = api.updateSubtitlePracticeAnswer(word, null, 0, 'don');
        assert.equal(api.isSubtitlePracticeAnswerCorrect(word, answer), false);
        answer = api.updateSubtitlePracticeAnswer(word, answer, 1, 't');
        assert.equal(api.isSubtitlePracticeAnswerCorrect(word, answer), true);
        answer = api.updateSubtitlePracticeAnswer(word, answer, 1, '?', true);
        assert.equal(answer.revealed, false, 'IME composition must complete before a hint is applied');
        answer = api.updateSubtitlePracticeAnswer(word, answer, 1, '?');
        assert.equal(answer.revealed, true);
        assert.deepEqual(Array.from(answer.values), ['don', 't']);
        assert.equal(api.isSubtitlePracticeAnswerCorrect(word, answer), false, 'a hint is never scored as a correct answer');
        const accented = tokens('café')[0];
        assert.equal(api.isSubtitlePracticeAnswerCorrect(accented, { values: ['cafe\u0301'] }), true);
    });
    test('sentence completion includes hints but excludes wrong or missing words: ' + file, () => {
        const words = tokens('One, two!').filter(token => token.kind === 'word');
        const answers = { 0: api.updateSubtitlePracticeAnswer(words[0], null, 0, 'One') };
        assert.equal(api.getSubtitlePracticeProgress(words, answers).done, false);
        answers[1] = api.updateSubtitlePracticeAnswer(words[1], null, 0, 'wrong');
        assert.equal(api.getSubtitlePracticeProgress(words, answers).done, false);
        answers[1] = api.updateSubtitlePracticeAnswer(words[1], null, 0, '?');
        const progress = api.getSubtitlePracticeProgress(words, answers);
        assert.equal(progress.done, true); assert.equal(progress.hints, 1); assert.equal(progress.completed, 2);
        assert.equal(api.getSubtitlePracticeProgress(tokens('?!'), {}).done, false);
    });
    test('focus returns after replay, prefers the first empty word, and respects other editors: ' + file, () => {
        const frames = new Map(), listeners = new Map(), winListeners = new Map(); let id = 0;
        const win = { navigator: { userAgent: 'Chrome', platform: 'MacIntel', maxTouchPoints: 0 }, matchMedia: () => ({ matches: false }),
            requestAnimationFrame: fn => { frames.set(++id, fn); return id; }, cancelAnimationFrame: key => frames.delete(key),
            addEventListener: (type, fn) => winListeners.set(type, fn), removeEventListener: type => winListeners.delete(type) };
        const button = { closest: () => null }, otherEditor = { closest: () => ({}) };
        const doc = { defaultView: win, activeElement: button, getSelection: () => ({ toString: () => '' }),
            addEventListener: (type, fn) => listeners.set(type, fn), removeEventListener: type => listeners.delete(type) };
        const make = (value, complete = false, readOnly = false) => ({ value, readOnly, dataset: { subtitlePartComplete: String(complete) },
            focus() { doc.activeElement = this; }, blur() { doc.activeElement = button; } });
        const fields = [make('correct', true), make('wrong'), make('', false, true), make(''), make('')];
        const container = { ownerDocument: doc, contains: node => fields.includes(node), querySelectorAll: () => fields };
        const flush = () => { const tasks = [...frames.values()]; frames.clear(); tasks.forEach(fn => fn()); };
        const cleanup = api.installSubtitlePracticeFocus(container); flush();
        assert.equal(doc.activeElement, fields[3]);
        const replay = { closest: () => ({ closest: () => ({}) }) };
        doc.activeElement = button; listeners.get('click')({ target: replay }); flush();
        assert.equal(doc.activeElement, fields[3], 'same-cue replay restores input without another click');
        doc.activeElement = otherEditor; listeners.get('click')({ target: replay }); flush();
        assert.equal(doc.activeElement, otherEditor, 'settings inputs keep their focus');
        fields[3].value = 'filled'; fields[4].value = 'filled';
        assert.equal(api.findSubtitlePracticeBlank(fields), fields[1], 'when none are empty, return to the earliest unresolved word');
        assert.equal(api.findSubtitlePracticeBlank(fields, fields[3]), fields[4], 'correct answers advance after the current blank before wrapping');
        doc.activeElement = button; listeners.get('click')({ target: replay });
        assert.equal(doc.activeElement, fields[1], 'focus is restored synchronously inside the playback gesture');
        doc.activeElement = button; cleanup(); flush();
        assert.equal(doc.activeElement, button); assert.equal(listeners.size, 0); assert.equal(winListeners.size, 0);
        for (const nav of [
            { userAgent: 'iPhone Safari', platform: 'iPhone', maxTouchPoints: 5 },
            { userAgent: 'Macintosh Safari', platform: 'MacIntel', maxTouchPoints: 5 },
            { userAgent: 'Android Chrome', platform: 'Linux', maxTouchPoints: 5, userAgentData: { mobile: true } }
        ]) {
            win.navigator = nav; win.matchMedia = () => ({ matches: true });
            doc.activeElement = button;
            const stop = api.installSubtitlePracticeFocus(container);
            assert.equal(doc.activeElement, fields[1], nav.userAgent + ' focuses its first unresolved input immediately');
            assert.equal(listeners.size, 1); flush();
            doc.activeElement = button; listeners.get('click')({ target: replay });
            assert.equal(doc.activeElement, fields[1], nav.userAgent + ' restores focus during the replay tap');
            stop(); flush();
            assert.equal(listeners.size, 0);
        }
        fields.forEach(field => { field.dataset.subtitlePartComplete = 'true'; });
        doc.activeElement = fields[4];
        api.focusSubtitlePracticeBlank(container);
        assert.equal(doc.activeElement, fields[4], 'finishing a sentence does not dismiss the mobile keyboard');
    });
    test('mode switching accepts blank space but excludes inputs and actual text glyphs: ' + file, () => {
        const node = { nodeType: 3, length: 4, textContent: 'Text' };
        const doc = { getSelection: () => ({ isCollapsed: true }), caretRangeFromPoint: () => ({ startContainer: node, startOffset: 4 }),
            createRange: () => ({ setStart() {}, setEnd() {}, getClientRects: () => [{ left: 10, right: 20, top: 10, bottom: 20 }] }) };
        const event = { target: { ownerDocument: doc, closest: () => false }, currentTarget: { contains: () => true }, clientX: 15, clientY: 15 };
        assert.equal(api.isSubtitlePracticeTextHit(event), true);
        assert.equal(api.isSubtitlePracticeTextHit({ ...event, clientX: 35 }), false);
        assert.equal(api.isSubtitlePracticeTextHit({ ...event, target: { closest: () => true } }), true);
        doc.getSelection = () => ({ isCollapsed: false, toString: () => 'selected text' });
        assert.equal(api.isSubtitlePracticeTextHit({ ...event, clientX: 35 }), true, 'selecting or copying text cannot toggle the mode');
    });
    const compiled = await build({ stdin: { contents: source + '\nexport { SubtitlePractice };', loader: 'jsx', resolveDir: root },
        bundle: true, platform: 'node', format: 'cjs', external: ['react'], write: false, logLevel: 'silent' });
    const setup = (withDom=false) => {
        let cursor = 0, effects = []; const slots = []; const listeners=new Map();
        const eventTarget={addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)};
        const memo = (fn, deps) => { const at = cursor++; if (!slots[at] || (!deps || deps.some((dep, i) => !Object.is(dep, slots[at].deps?.[i])))) slots[at] = { deps, value: fn() }; return slots[at].value; };
        const runtime = { ...React, useMemo: memo, useRef: value => { const at = cursor++; return slots[at] ||= { current: value }; },
            useState: initial => { const at = cursor++; if (!(at in slots)) slots[at] = initial; return [slots[at], value => { slots[at] = typeof value === 'function' ? value(slots[at]) : value; }]; },
            useLayoutEffect: (fn, deps) => memo(() => { effects.push(fn); }, deps),
            useEffect: (fn, deps) => memo(() => { effects.push(fn); }, deps), useCallback: (fn,deps) => memo(()=>fn,deps) };
        const module = { exports: {} };
        vm.runInNewContext(compiled.outputFiles[0].text, { module, exports: module.exports, require: name => name === 'react' ? runtime : require(name), console, setTimeout, clearTimeout,window:eventTarget,document:{...eventTarget,visibilityState:'visible'} });
        const frames=new Map(),domFields=[];let frameId=0;
        const win={...eventTarget,requestAnimationFrame:fn=>{frames.set(++frameId,fn);return frameId;},cancelAnimationFrame:id=>frames.delete(id),getComputedStyle:()=>({font:'24px sans-serif'})};
        const doc={...eventTarget,defaultView:win,visibilityState:'visible',activeElement:null,getSelection:()=>({toString:()=> 'native candidate selection'}),createElement:()=>({getContext:()=>({measureText:text=>({width:text.length*12})})})};
        const container={ownerDocument:doc,contains:field=>domFields.includes(field),querySelectorAll:()=>domFields};
        const render = props => {
            cursor = 0; effects = [];
            const nodes = flatten(module.exports.SubtitlePractice.type(props));
            for (const node of nodes) if (node.props?.['aria-label'] === '完整字幕文字' && node.props.ref) node.props.ref.current = { textContent: '' };
            if(withDom) {
                const inputs=nodes.filter(node=>node.type==='input');
                inputs.forEach((node,index)=>{
                    const field=domFields[index] ||= {ownerDocument:doc,style:{},focus(){doc.activeElement=this;},closest(){return this;},hasAttribute:name=>name==='data-subtitle-blank'};
                    field.dataset={subtitleBlank:node.props['data-subtitle-blank'],subtitlePartComplete:String(node.props['data-subtitle-part-complete'])};
                    field.value=node.props.value;field.readOnly=node.props.readOnly;
                });
                for(const node of nodes)if(node.type==='div' && node.props.ref && !node.props['aria-label'])node.props.ref.current=container;
                if(!doc.activeElement)doc.activeElement=domFields[0];
            }
            effects.forEach(fn => fn()); return nodes;
        };
        render.flush=()=>listeners.get('yuban-review-flush')?.();
        render.dom={fields:domFields,doc,flushFrames:()=>{for(const [id,fn] of [...frames]){frames.delete(id);fn();}}};
        return render;
    };
    const base = () => ({ subtitle: { text: "Hello, don't stop!" }, text: "Hello, don't stop!", language: 'en-US', blankMode: true,
        fontSize: 24, textRef: { current: null }, editsRef: { current: new WeakMap() } });
    const fields = nodes => nodes.filter(node => node.type === 'input');
    const type = (field, value) => field.props.onChange({ target: { value }, nativeEvent: {} });
    test('unspaced scripts have separate word blanks and Japanese IME commits a whole unit: '+file,()=>{
        const render=setup(),text='小説について語ります。';
        const props={...base(),subtitle:{text,start:1,end:5},text,language:'ja'};
        let nodes=render(props),inputs=fields(nodes);
        assert.ok(inputs.length>1,'a Japanese sentence must not be one input');
        const expected=api.tokenizeSubtitlePractice(text,'ja').filter(token=>token.kind==='word');
        assert.equal(expected[0].parts[0].text,'小説');
        assert.equal(inputs.length,expected.length);
        const units=nodes.filter(node=>node.props?.['data-subtitle-word-unit']!==undefined);
        assert.equal(units.length,inputs.length);
        for(const unit of units){assert.ok(parseFloat(unit.props.style.marginInline)>0);assert.equal(unit.props.style.flexGrow,undefined);}
        type(inputs[0],'小');nodes=render(props);inputs=fields(nodes);
        assert.equal(inputs[0].props['data-subtitle-part-complete'],false,'one kanji is not the whole 小説 unit');
        inputs[0].props.onCompositionStart({currentTarget:{value:'小'}});
        inputs[0].props.onChange({target:{value:'小説'},nativeEvent:{isComposing:true}});
        inputs=fields(render(props));
        assert.equal(inputs[0].props['data-subtitle-part-complete'],false,'do not complete or jump during IME candidate selection');
        const composing=api.updateSubtitlePracticeAnswer(expected[0],null,0,'小説',true);
        assert.equal(api.isSubtitlePracticeAnswerCorrect(expected[0],composing),false);
        assert.equal(api.getSubtitlePracticeProgress([expected[0]],{0:composing}).done,false);
        inputs[0].props.onCompositionEnd({currentTarget:{value:'小説'}});
        inputs=fields(render(props));
        assert.equal(inputs[0].props['data-subtitle-part-complete'],true);
        assert.equal(inputs[1].props.value,'');
        assert.match(inputs[0].props['aria-label'],/第 1 格/);
        for(const sample of ['中文分詞需要清楚的界線。','นี่คือข้อความภาษาไทย','السَّلَامُ عَلَيْكُمْ']) {
            const other=setup()({...base(),subtitle:{text:sample},text:sample});
            assert.equal(other.filter(node=>node.props?.['data-subtitle-word-unit']!==undefined).length,fields(other).length);
        }
    });
    test('IME commits advance after final input for multiple writing systems: '+file,()=>{
        for(const [text,language] of [['小説を読む。','ja'],['中文學習很好。','zh-TW'],['한국어 공부','ko'],['السَّلَامُ عَلَيْكُمْ','ar'],['café résumé','fr']]) {
            const render=setup(true),props={...base(),text,language,subtitle:{text}};
            let inputs=fields(render(props));assert.ok(inputs.length>1,text);
            const target=render.dom.fields[0],word=api.tokenizeSubtitlePractice(text,language).find(token=>token.kind==='word').parts[0].text;
            target.value=word;
            inputs[0].props.onCompositionStart({currentTarget:target});
            inputs[0].props.onChange({target,nativeEvent:{isComposing:true}});
            inputs=fields(render(props));render.dom.flushFrames();
            assert.equal(render.dom.doc.activeElement,target,'do not move during candidate conversion');
            inputs[0].props.onCompositionEnd({currentTarget:target});inputs=fields(render(props));
            assert.equal(render.dom.doc.activeElement,target,'defer until commit events settle');
            inputs[0].props.onChange({target,nativeEvent:{isComposing:true}});
            inputs=fields(render(props));render.dom.flushFrames();
            assert.equal(inputs[0].props['data-subtitle-part-complete'],true,text);
            assert.equal(render.dom.doc.activeElement,render.dom.fields[1],text+' advances after a stale final composing flag');
        }
    });
    test('only recorded pending review blanks receive orange underlines, including corrected phrases: ' + file, () => {
        const render=setup(),props={...base(),subtitle:{text:'Hello world.',start:1,end:4},text:'Hello world.',
            reviewTarget:{originalText:'Hello world.',displayText:'Hello world.',start:1,mastered:false,
                words:[{wordIndex:1,partIndex:0,accepted:['world']}]}};
        let inputs=fields(render(props));assert.equal(inputs[0].props.style.borderBottomColor,undefined);
        assert.equal(inputs[1].props.style.borderBottomColor,'#d97706');assert.equal(inputs[1].props.value,'');
        inputs=fields(render({...props,text:'(Hello—world!)'}));assert.equal(inputs[1].props.style.borderBottomColor,'#d97706','punctuation-only presentation changes keep review markers');
        const grouped={text:'Earlier words. Hello world.',start:0,end:4,sourceCues:[{text:'Earlier words.',start:0,end:1},props.subtitle]};
        inputs=fields(render({...props,subtitle:grouped,text:'Earlier words. (Hello—world!)'}));
        assert.equal(inputs[3].props.style.borderBottomColor,'#d97706','old review word maps into its merged full-sentence position');
        assert.equal(inputs[1].props.style.borderBottomColor,undefined,'do not mark a word in the earlier cue');
        inputs=fields(render({...props,reviewTarget:{...props.reviewTarget,mastered:true}}));assert.equal(inputs[1].props.style.borderBottomColor,undefined);
        inputs=fields(render({...props,reviewTarget:{...props.reviewTarget,displayText:'A different sentence.'}}));assert.equal(inputs[1].props.style.borderBottomColor,undefined);
        const phraseRender=setup(),phrase={...base(),subtitle:{text:'ghost dude',start:5,end:8},text:'ghosted',
            correction:{raw:'ghost dude',text:'ghosted',changed:true,edits:[{start:0,end:10,text:'ghosted',from:'ghost dude',to:'ghosted',kind:'spelling'}]},
            reviewTarget:{originalText:'ghost dude',displayText:'ghosted',start:5,mastered:false,words:[{wordIndex:0,partIndex:0,accepted:['ghosted','ghost dude']}]}};
        assert.equal(fields(phraseRender(phrase))[0].props.style.borderBottomColor,'#d97706');
    });
    test('retrying only recorded blanks fills the other text and finishes the selected cue alone: '+file,()=>{
        const render=setup(),records=[],text="Hello don't stop.";
        const original={text,start:2,end:5};
        const subtitle={text:'An intro. '+text,start:0,end:5,sourceCues:[{text:'An intro.',start:0,end:2},original]};
        const contraction=api.tokenizeSubtitlePractice(text,'en-US').filter(token=>token.kind==='word')[1];
        const part=contraction.parts.filter(part=>part.kind==='letters')[1];
        const word={key:`${contraction.index}:${part.index}`,text:part.text,wordIndex:contraction.index,partIndex:part.index,accepted:[part.text]};
        const entry={originalText:text,displayText:text,start:2,end:5,words:[word]};
        const props={...base(),subtitle,text:subtitle.text,autoFocusEnabled:false,focusedReviewEntry:entry,reviewContext:{},
            onReviewRecord:(_,attempt)=>records.push(attempt)};
        const nodes=render(props),inputs=fields(nodes);
        assert.equal(inputs.length,1);
        assert.equal(inputs[0].props.value,'');
        assert.ok(nodes.some(node=>node.props?.children==='Hello'));
        assert.ok(nodes.some(node=>node.props?.children==='stop'));
        type(inputs[0],part.text);
        assert.ok(render(props).some(node=>node.props?.['aria-label']==='複製全句'));
        const completion=records.at(-1);
        assert.equal(completion.completedWithoutHints,true);
        assert.equal(completion.originalText,text);
        assert.equal(completion.start,2);
        assert.equal(completion.end,5);
        assert.equal(completion.coveredCues,undefined);
        assert.equal(completion.words.length,0);
        const hinted=setup();
        type(fields(hinted(props))[0],'?');
        assert.equal(fields(hinted(props))[0].props.value,part.text,'a later part of a contraction reveals at its saved index');
        assert.equal(records.at(-1).completedWithoutHints,false);
        assert.equal(records.at(-1).words[0].key,word.key);
        const fallback=setup()({...props,focusedReviewEntry:{...entry,words:[{...word,accepted:['different']}]}});
        assert.ok(fields(fallback).length>1);
        assert.ok(fallback.some(node=>String(node.props?.children).includes('已改為全句練習')));
    });
    test('retry mode uses the same segmentation for unspaced and right-to-left subtitles: '+file,()=>{
        for(const [text,language] of [['小説を読む。','ja'],['السَّلَامُ عَلَيْكُمْ','ar']]){
            const token=api.tokenizeSubtitlePractice(text,language).filter(item=>item.kind==='word').at(-1);
            const part=token.parts.find(item=>item.kind==='letters');
            const subtitle={text,start:0,end:3};
            const entry={originalText:text,displayText:text,start:0,end:3,
                words:[{wordIndex:token.index,partIndex:part.index,accepted:[part.text]}]};
            const render=setup(),props={...base(),text,language,subtitle,focusedReviewEntry:entry};
            const inputs=fields(render(props));
            assert.equal(inputs.length,1);
            type(inputs[0],part.text);
            assert.ok(render(props).some(node=>node.props?.['aria-label']==='複製全句'));
        }
    });
    test('review captures reveal/unfinished phrase answers without counting typing drafts or mutating time: ' + file, () => {
        const render=setup(),records=[],props={...base(),autoFocusEnabled:false,reviewContext:{},onReviewRecord:(session,value)=>records.push(value),
            subtitle:{text:'ghost dude',start:5,end:8},text:'ghosted',correction:{raw:'ghost dude',text:'ghosted',changed:true,
                edits:[{start:0,end:10,text:'ghosted',from:'ghost dude',to:'ghosted',kind:'spelling'}]}};
        type(fields(render(props))[0],'gh');assert.equal(records.length,0,'ordinary typing cannot immediately count as wrong');
        render.flush();assert.equal(records[0].words[0].reason,'unfinished');assert.equal(records[0].words[0].typed,'gh');
        let input=fields(render(props))[0];type(input,'?');
        const revealed=records.at(-1);assert.equal(revealed.words[0].typed,'gh');assert.equal(revealed.words[0].reason,'revealed-after-attempt');
        assert.deepEqual(Array.from(revealed.words[0].accepted),['ghosted','ghost dude']);
        assert.equal(revealed.start,5);assert.equal(revealed.end,8);assert.equal(props.subtitle.text,'ghost dude');
        const second=setup(),empty=[];const blank={...props,reviewContext:{},onReviewRecord:(session,value)=>empty.push(value)};
        second.flush();type(fields(second(blank))[0],'?');assert.equal(empty[0].words[0].reason,'revealed-empty');
    });
    test('blank-mode deletion marks support inspection while drafts, completion and original choices remain correct: ' + file, async () => {
        const render=setup(),raw='We agree extra today.',text='We agree today.';
        const props={...base(),subtitle:{text:raw},text,correction:{raw,text,changed:true,edits:[{start:8,end:14,text:'',from:'extra',kind:'extra'}]}};
        let nodes=render(props),inputs=fields(nodes);
        assert.equal(inputs.length,3);assert.deepEqual(inputs.map(node=>node.props['data-subtitle-blank']),['0:0','1:0','2:0']);
        type(inputs[0],'we');nodes=render(props);inputs=fields(nodes);type(inputs[1],'ag');nodes=render(props);
        const marker=nodes.find(node=>node.props?.['data-subtitle-deletion-marker']);
        const gap=nodes.find(node=>node.props?.['data-subtitle-deletion-gap']);
        assert.ok(marker);assert.equal(marker.props.title,'已刪除：extra');assert.equal(marker.props.style.color,'#2563eb');
        assert.equal(gap.props.children[0],' ','marker stays in the gap between the two inputs');
        let prevented=0,stopped=0;marker.props.onPointerDown({preventDefault(){prevented++;}});
        marker.props.onClick({preventDefault(){prevented++;},stopPropagation(){stopped++;}});
        nodes=render(props);inputs=fields(nodes);
        assert.equal(prevented,2);assert.equal(stopped,1,'inspection cannot switch modes or take typing focus');
        assert.equal(inputs[1].props.value,'ag','inspection does not clear a partial answer');
        assert.ok(nodes.some(node=>node.props?.role==='status' && node.props.children==='已刪除：extra'));
        type(inputs[1],'agree');nodes=render(props);inputs=fields(nodes);type(inputs[2],'today');nodes=render(props);
        assert.ok(fields(nodes).every(node=>node.props['data-subtitle-part-complete']));
        assert.ok(nodes.some(node=>node.props?.role==='status' && JSON.stringify(node.props.children).includes('本句完成')));
        const completedCaption=nodes.find(node=>node.props?.className==='sr-only' && node.props.children===text);
        const writes=[];
        completedCaption.props.ref.current={ownerDocument:{defaultView:{navigator:{clipboard:{writeText:async value=>writes.push(value)}}}}};
        await nodes.find(node=>node.props?.['aria-label']==='複製全句').props.onClick({preventDefault(){},stopPropagation(){}});
        assert.deepEqual(writes,[text]);
        assert.ok(nodes.some(node=>node.props?.['data-subtitle-deletion-marker']),'completion does not remove the correction cue');
        const original=render({...props,text:raw,correction:null});
        assert.equal(fields(original).length,4);assert.ok(!original.some(node=>node.props?.['data-subtitle-deletion-marker']));
        assert.equal(props.subtitle.text,raw);
    });
    test('corrected blanks accept either answer, show the other below, and reveal both with ?: ' + file, () => {
        const props={...base(),subtitle:{text:'The block matters.'},text:'The flock matters.',correction:{raw:'The block matters.',text:'The flock matters.',changed:true,
            edits:[{start:4,end:9,text:'flock',from:'block',to:'flock',kind:'spelling'}]}};
        for(const accepted of ['flock','block','BLOCK']) {
            const render=setup();let nodes=render(props), input=fields(nodes)[1];
            assert.equal(input.props.style.borderBottomColor,'#dc2626');
            assert.equal(input.props.title,'原字幕或原文皆可作答');
            assert.match(input.props['aria-label'],/接受原字幕或原文/u);
            assert.equal(fields(nodes)[0].props.style.borderBottomColor,undefined);
            assert.equal(nodes.filter(n=>n.props?.['data-subtitle-other-answer']).length,0,'do not leak either answer');
            type(input,accepted);nodes=render(props);input=fields(nodes)[1];
            assert.equal(input.props['data-subtitle-part-complete'],true);assert.equal(input.props.style.color,'#2f7d57');
            const label=nodes.find(n=>n.props?.['data-subtitle-other-answer']);
            assert.equal(label.props.children,accepted.toLowerCase()==='flock'?'原字幕：block':'文本：flock');
        }
        const render=setup();let nodes=render(props);type(fields(nodes)[1],'?');nodes=render(props);
        assert.equal(fields(nodes)[1].props.value,'flock');assert.equal(fields(nodes)[1].props.style.color,'#dc2626');
        assert.equal(nodes.find(n=>n.props?.['data-subtitle-other-answer']).props.children,'文本：flock／原字幕：block');
        const wideRender=setup();let wideNodes=wideRender(props);type(fields(wideNodes)[1],'？');wideNodes=wideRender(props);
        assert.equal(wideNodes.find(n=>n.props?.['data-subtitle-other-answer']).props.children,'文本：flock／原字幕：block');
        const part=api.buildSubtitlePracticeDualTokens(props.text,'en',[],props.correction).find(t=>t.corrected).parts[0];
        assert.equal(api.getSubtitlePracticeDualAlignment(part,'block').runs.every(r=>r.matched),true);
        assert.equal(api.getSubtitlePracticeDualAlignment(part,'flocx').runs.at(-1).matched,false);
    });
    test('contained alternatives require the longer complete answer in either option order: ' + file, () => {
        for(const [short,long] of [['act','acted'],['thing','things'],['fit','befit'],['ear','heard']]){
            for(const accepted of [[short,long],[long,short]]){
                const word={kind:'word',index:0,parts:[{kind:'letters',index:0,text:accepted[0],accepted}]};
                let answer=api.updateSubtitlePracticeAnswer(word,null,0,short);
                assert.equal(answer.values[0],short);assert.equal(api.isSubtitlePracticeAnswerCorrect(word,answer),false,short+' / '+long);
                assert.equal(api.getSubtitlePracticeProgress([word],{0:answer}).completed,0);
                answer=api.updateSubtitlePracticeAnswer(word,answer,0,long.toUpperCase());
                assert.equal(answer.values[0],long);assert.equal(api.isSubtitlePracticeAnswerCorrect(word,answer),true);
                assert.equal(api.getSubtitlePracticeProgress([word],{0:answer}).done,true);
                const wrong=api.updateSubtitlePracticeAnswer(word,answer,0,short+'x');
                assert.equal(api.isSubtitlePracticeAnswerCorrect(word,wrong),false);
            }
        }
        const chain={kind:'word',index:0,parts:[{kind:'letters',index:0,text:'act',accepted:['act','acted','reacted','perform']}]};
        for(const typed of ['act','acted'])assert.equal(api.isSubtitlePracticeAnswerCorrect(chain,api.updateSubtitlePracticeAnswer(chain,null,0,typed)),false);
        for(const typed of ['reacted','perform'])assert.equal(api.isSubtitlePracticeAnswerCorrect(chain,api.updateSubtitlePracticeAnswer(chain,null,0,typed)),true);
    });
    test('short alternative remains unresolved with a full short-answer guide until the containing string is typed: ' + file, () => {
        for(const [short,long] of [['act','acted'],['thing','things'],['fit','befit'],['ear','heard']]){
            const render=setup(),raw=`We ${short} today.`,text=`We ${long} today.`;
            const props={...base(),subtitle:{text:raw},text,correction:{raw,text,changed:true,
                edits:[{start:3,end:3+short.length,text:long,from:short,to:long,kind:'spelling'}]}};
            let nodes=render(props);type(fields(nodes)[0],'we');nodes=render(props);type(fields(nodes)[2],'today');nodes=render(props);
            type(fields(nodes)[1],short);nodes=render(props);
            const input=fields(nodes)[1];
            assert.equal(input.props.value,short);assert.equal(input.props['data-subtitle-part-complete'],false);
            assert.equal(input.props['data-subtitle-longer-answer-pending'],true);assert.equal(input.props.readOnly,false);
            assert.match(input.props['aria-description'],/已符合短答案/);
            const guide=nodes.find(node=>node.props?.['data-subtitle-alternative-guide']);assert.ok(guide);
            const alternatives=guide.props.children;
            assert.equal(alternatives.length,2);
            const rows=alternatives.map(row=>flatten(row).filter(node=>node.props?.['data-subtitle-letter-slot']!==undefined));
            assert.ok(rows[1].every(slot=>slot.props['data-subtitle-letter-matched']),'the short answer is fully shown below');
            assert.ok(rows[0].some(slot=>!slot.props['data-subtitle-letter-matched']),'the longer answer still has missing letters');
            assert.ok(!nodes.some(node=>node.props?.role==='status'),'short match cannot complete the sentence');
            type(input,long);nodes=render(props);
            assert.equal(fields(nodes)[1].props['data-subtitle-part-complete'],true);
            assert.equal(fields(nodes)[1].props['data-subtitle-longer-answer-pending'],undefined);
            assert.equal(fields(nodes)[1].props.style.color,'#2f7d57');
            assert.ok(nodes.some(node=>node.props?.role==='status' && JSON.stringify(node.props.children).includes('本句完成')));
        }
    });
    test('equivalent typography does not create a longer-answer wait, and hints still reveal both contained alternatives: ' + file, () => {
        for(const accepted of [["can't",'cant'],['act','ACT'],['re-sign','resign']]){
            const word={kind:'word',index:0,parts:[{kind:'letters',index:0,text:accepted[0],accepted}]};
            for(const typed of accepted)assert.equal(api.isSubtitlePracticeAnswerCorrect(word,api.updateSubtitlePracticeAnswer(word,null,0,typed)),true);
        }
        for(const [short,long] of [['act','acted'],['fit','befit']]){
            const render=setup(),raw=`We ${long} today.`,text=`We ${short} today.`;
            const props={...base(),subtitle:{text:raw},text,correction:{raw,text,changed:true,
                edits:[{start:3,end:3+long.length,text:short,from:long,to:short,kind:'spelling'}]}};
            let nodes=render(props);type(fields(nodes)[1],short);nodes=render(props);
            assert.equal(fields(nodes)[1].props['data-subtitle-part-complete'],false);
            fields(nodes)[1].props.onCompositionStart({currentTarget:{value:short}});nodes=render(props);
            assert.ok(!nodes.some(node=>node.props?.['data-subtitle-alternative-guide']),'IME remains native during composition');
            fields(nodes)[1].props.onCompositionEnd({currentTarget:{value:short}});nodes=render(props);
            assert.equal(fields(nodes)[1].props['data-subtitle-longer-answer-pending'],true);
            type(fields(nodes)[1],'?');nodes=render(props);
            assert.equal(fields(nodes)[1].props.readOnly,true);assert.equal(fields(nodes)[1].props['data-subtitle-part-complete'],true);
            assert.equal(nodes.find(node=>node.props?.['data-subtitle-other-answer']).props.children,`文本：${short}／原字幕：${long}`);
            assert.equal(fields(nodes)[1].props['data-subtitle-longer-answer-pending'],undefined);
        }
    });
    test('phrase replacements preserve both complete alternatives and keep names exempt: ' + file, () => {
        const raw='They re signed the agreement.',text='They resigned the agreement.';
        const correction={raw,text,changed:true,edits:[{start:5,end:14,text:'resigned',from:'re signed',to:'resigned'}]};
        const word=api.buildSubtitlePracticeDualTokens(text,'en',[],correction).find(t=>t.corrected);
        assert.deepEqual(Array.from(word.parts[0].accepted),['resigned','re signed']);
        for(const value of ['resigned','re signed']) assert.equal(api.isSubtitlePracticeAnswerCorrect(word,api.updateSubtitlePracticeAnswer(word,null,0,value)),true);
        assert.equal(api.buildSubtitlePracticeDualTokens('My edited caption.','en',[],correction).some(t=>t.corrected),false);
        const names=api.buildSubtitlePracticeDualTokens('We visited Kherson yesterday.','en',['Kherson'],{raw:'We visited Haerson yesterday.',text:'We visited Kherson yesterday.',changed:true,edits:[{start:11,end:18,text:'Kherson',from:'Haerson',kind:'name'}]});
        assert.equal(names.some(t=>t.kind==='word'&&t.parts.some(p=>p.text==='Kherson')),false);
    });
    test('clicking short-answer confirmation completes without hints and discloses both sources: ' + file, () => {
        for(const [short,long,shortFromText] of [['any','many',true],['fit','befit',false],['act','acted',true]]) {
            const text=shortFromText?short:long,original=shortFromText?long:short;
            const render=setup(),records=[],props={...base(),text,subtitle:{text:original,start:1,end:4},autoFocusEnabled:false,
                reviewContext:{},onReviewRecord:(session,record)=>records.push(record),
                correction:{raw:original,text,changed:true,edits:[{start:0,end:original.length,text,from:original,kind:'spelling'}]}};
            let nodes=render(props);type(fields(nodes)[0],short);nodes=render(props);
            assert.equal(fields(nodes)[0].props['data-subtitle-part-complete'],false);
            assert.equal(fields(nodes)[0].props.style.borderBottomColor,'#d97706');
            assert.ok(!nodes.some(node=>node.props?.['data-subtitle-other-answer']!==undefined),'other answer stays masked before confirmation');
            const button=nodes.find(node=>node.props?.['data-subtitle-confirm-short']!==undefined);
            assert.ok(button);button.props.onClick({preventDefault(){},stopPropagation(){}});
            nodes=render(props);
            assert.equal(fields(nodes)[0].props['data-subtitle-part-complete'],true);
            assert.equal(fields(nodes)[0].props.style.color,'#2f7d57');
            assert.equal(fields(nodes)[0].props.readOnly,false,'confirmed answers remain editable');
            assert.ok(!nodes.some(node=>node.props?.['data-subtitle-confirm-short']!==undefined));
            const disclosure=nodes.find(node=>node.props?.['data-subtitle-other-answer']!==undefined);
            assert.equal(disclosure.props.style.whiteSpace,'nowrap','keep both answers on one annotation line');
            assert.equal(nodes.find(node=>node.props?.['data-subtitle-corrected-blank']).props.style.paddingBottom,'0.8em','use the same annotation row height as normal corrections');
            assert.equal(disclosure.props.children,`已採用：${short}（${shortFromText?'文本':'原字幕'}）／另一答案：${long}（${shortFromText?'原字幕':'文本'}）`);
            assert.ok(records.some(record=>record.completedWithoutHints && !record.words.length),'confirmation is not an error or reveal');
            assert.equal(fields(render({...props,blankMode:false,correction:null})).length,0);
            nodes=render(props);assert.equal(fields(nodes)[0].props['data-subtitle-part-complete'],true,'confirmation survives switching display modes');
            type(fields(nodes)[0],'wrong');nodes=render(props);
            assert.equal(fields(nodes)[0].props['data-subtitle-part-complete'],false);
            assert.ok(!nodes.some(node=>node.props?.['data-subtitle-other-answer']!==undefined),'editing removes the prior disclosure');
            type(fields(nodes)[0],short);nodes=render(props);
            assert.ok(nodes.some(node=>node.props?.['data-subtitle-confirm-short']!==undefined),'editing clears the old explicit confirmation');
            type(fields(nodes)[0],long);nodes=render(props);
            assert.equal(fields(nodes)[0].props['data-subtitle-part-complete'],true,'the longer answer still completes automatically');
        }
    });
    test('multiword answers accept omitted spaces and restore original formatting without hints: ' + file, () => {
        for(const typed of ["he'sbeen",'hesbeen',"he's been",'hes been']) {
            const text="He's been",raw='spin',render=setup(),records=[];
            const props={...base(),text,subtitle:{text:raw,start:1,end:3},autoFocusEnabled:false,reviewContext:{},onReviewRecord:(session,record)=>records.push(record),
                correction:{raw,text,changed:true,edits:[{start:0,end:4,text,from:raw,kind:'spelling'}]}};
            const initial=fields(render(props))[0];
            assert.equal(initial.props['data-subtitle-phrase-answer'],true);
            assert.equal(initial.props.title,'Shift＋空白鍵輸入空格；空白鍵播放／暫停');
            assert.ok(render(props).some(node=>typeof node.props?.children==='string' && node.props.children.includes('多字填空：Shift＋空白鍵')));
            type(initial,"He's ");
            assert.equal(fields(render(props))[0].props.value,"He's ");
            type(fields(render(props))[0],typed);
            const nodes=render(props),field=fields(nodes)[0];
            assert.equal(field.props['data-subtitle-part-complete'],true,typed);
            assert.equal(field.props.value,text,'show canonical spaces and apostrophe after acceptance');
            assert.equal(field.props.style.color,'#2f7d57');
            assert.ok(records.some(record=>record.completedWithoutHints && !record.words.length));
            assert.equal(nodes.find(node=>node.props?.['data-subtitle-other-answer']!==undefined).props.children,'原字幕：spin');
        }
        const part={kind:'letters',index:0,text:'I am ill',accepted:['I am ill',"I'm ill"],language:'en-US'};
        const word={kind:'word',index:0,parts:[part]};
        for(const typed of ['iamill','imill'])assert.equal(api.isSubtitlePracticeAnswerCorrect(word,api.updateSubtitlePracticeAnswer(word,null,0,typed)),true);
        const nested={kind:'word',index:0,parts:[{...part,text:'a bit',accepted:['a bit','quite a bit']}]};
        let answer=api.updateSubtitlePracticeAnswer(nested,null,0,'abit');
        assert.equal(api.isSubtitlePracticeAnswerCorrect(nested,answer),false,'spaceless short answer still requires confirmation');
        answer=api.updateSubtitlePracticeAnswer(nested,answer,0,'abit',false,true);
        assert.equal(api.isSubtitlePracticeAnswerCorrect(nested,answer),true);
    });
    test('typing updates real input props, correct/revealed colors, and retains drafts across modes and cues: ' + file, () => {
        const render = setup(), props = base();
        let inputs = fields(render(props));
        assert.equal(inputs.length, 4); assert.ok(inputs.every(input => input.props.value === ''));
        type(inputs[0], 'Hell'); inputs = fields(render(props));
        assert.equal(inputs[0].props.style.color, 'transparent', 'partial matches are painted by the letter overlay');
        type(inputs[0], 'Hello'); inputs = fields(render(props));
        assert.equal(inputs[0].props.style.color, '#2f7d57');
        type(inputs[1], '?'); inputs = fields(render(props));
        assert.equal(inputs[1].props.value, 'don'); assert.equal(inputs[2].props.value, 't');
        assert.equal(inputs[1].props.style.color, '#dc2626'); assert.equal(inputs[2].props.readOnly, true);
        assert.equal(fields(render({ ...props, blankMode: false })).length, 0);
        const next = { ...props, subtitle: { text: 'Next sentence.' }, text: 'Next sentence.' };
        assert.ok(fields(render(next)).every(input => input.props.value === ''));
        inputs = fields(render(props));
        assert.equal(inputs[0].props.value, 'Hello'); assert.equal(inputs[1].props.style.color, '#dc2626');
    });
    test('mixed letter colors stay hints until the whole blank is correct, and IME retains native text: ' + file, () => {
        const render = setup(); const props = { ...base(), text: 'Afternoon', subtitle: { text: 'Afternoon' } };
        let input = fields(render(props))[0];
        type(input, 'aftex'); let nodes = render(props); input = fields(nodes)[0];
        assert.equal(input.props.value, 'aftex'); assert.equal(input.props['data-subtitle-part-complete'], false);
        assert.equal(input.props.style.caretColor, '#6b4c9a');
        const overlay = nodes.find(node => node.props?.['data-subtitle-letter-overlay'] !== undefined);
        assert.ok(overlay); assert.equal(String(overlay.props['aria-hidden']), 'true');
        const colored = flatten(overlay).filter(node => node.type === 'span' && typeof node.props.children === 'string');
        assert.deepEqual(colored.map(node => [node.props.children, node.props.style.color]), [['afte', '#2f7d57'], ['x', '#6b4c9a']]);
        assert.equal(nodes.some(node => node.props?.role === 'status'), false);
        input.props.onCompositionStart({ currentTarget: { value: 'aftex' } }); nodes = render(props); input = fields(nodes)[0];
        assert.equal(input.props.style.color, '#6b4c9a');
        assert.equal(nodes.some(node => node.props?.['data-subtitle-letter-overlay'] !== undefined), false);
        input.props.onCompositionEnd({ currentTarget: { value: 'afternoon' } }); nodes = render(props); input = fields(nodes)[0];
        assert.equal(input.props.value, 'Afternoon'); assert.equal(input.props.style.color, '#2f7d57');
        assert.ok(nodes.some(node => node.props?.role === 'status'));
        assert.equal(nodes.some(node => node.props?.['data-subtitle-letter-overlay'] !== undefined), false);
    });
    test('double-click reveals empty fields, clears incorrect drafts and selects/copies correct or revealed text: ' + file, async () => {
        const render = setup(), props = base(), copied = [];
        const event = value => ({ preventDefault() {}, stopPropagation() {}, currentTarget: { value,
            focus() {}, select() { this.selectionStart = 0; this.selectionEnd = value.length; },
            ownerDocument: { defaultView: { navigator: { clipboard: { writeText: async text => copied.push(text) } } } } } });
        let input = fields(render(props))[0];
        await input.props.onDoubleClick(event('')); let inputs = fields(render(props));
        assert.equal(inputs[0].props.value, 'Hello'); assert.equal(inputs[0].props.style.color, '#dc2626');
        await inputs[0].props.onDoubleClick(event('Hello'));
        assert.deepEqual(copied, ['Hello']);
        assert.ok(render(props).some(node => node.props?.role === 'status' && node.props.children === '已複製'));
        inputs = fields(render(props)); type(inputs[1], 'wrong'); inputs = fields(render(props));
        await inputs[1].props.onDoubleClick(event('wrong')); inputs = fields(render(props));
        assert.equal(inputs[1].props.value, '');
        type(inputs[3], 'stop'); inputs = fields(render(props));
        const copyEvent = event('stop'); await inputs[3].props.onDoubleClick(copyEvent);
        assert.equal(copyEvent.currentTarget.selectionStart, 0); assert.equal(copyEvent.currentTarget.selectionEnd, 4);
        assert.deepEqual(copied, ['Hello', 'stop']);
    });
    test('touch double-tap reveals once and ignores the following synthesized double-click: ' + file, async () => {
        const render = setup(), props = base(); let copied = 0;
        const field = { value: '', focus() {}, select() {}, ownerDocument: { defaultView: { navigator: { clipboard: { writeText: async () => copied++ } } } } };
        const event = () => ({ pointerType: 'touch', clientX: 10, clientY: 10, currentTarget: field, preventDefault() {}, stopPropagation() {} });
        let input = fields(render(props))[0];
        await input.props.onPointerUp(event()); await input.props.onPointerUp(event());
        input = fields(render(props))[0]; assert.equal(input.props.value, 'Hello');
        field.value = 'Hello'; await input.props.onDoubleClick(event()); render(props);
        assert.equal(copied, 0, 'synthetic double-click must not copy the just-revealed answer');
    });
    test('removed duplicate words stay deletion hints instead of forcing a longer repeated answer: ' + file, () => {
        const render=setup(),raw='Or as Maria sings in the sound of music, nothing Nothing comes from nothing, nothing ever could.';
        const start=raw.indexOf(' Nothing'),text=raw.slice(0,start)+raw.slice(start+8);
        const props={...base(),subtitle:{text:raw,start:1,end:10},text,correction:{raw,text,changed:true,
            edits:[{start,end:start+8,text:'',from:'Nothing',to:'',kind:'duplicate'}]}};
        let nodes=render(props),inputs=fields(nodes);
        const input=inputs.find(field=>field.props.style.width && field.props['data-subtitle-blank']==='8:0');
        const index=inputs.indexOf(input);
        assert.ok(index>=0);type(input,'nothing');nodes=render(props);
        const answered=fields(nodes)[index];assert.equal(answered.props['data-subtitle-part-complete'],true);
        assert.equal(answered.props['data-subtitle-longer-answer-pending'],undefined);
        assert.ok(!nodes.some(node=>node.props?.['data-subtitle-alternative-guide']));
        const marker=nodes.find(node=>node.props?.['data-subtitle-deletion-marker']);assert.ok(marker);assert.equal(marker.props.title,'已刪除：Nothing');
        assert.equal(props.subtitle.text,raw);
    });
    test('phrase hints preserve word spaces before and after typing the separator: ' + file, () => {
        for(const value of ['ghost','ghost d']) {
            const render=setup(),props={...base(),subtitle:{text:'ghost dude'},text:'ghosted',
                correction:{raw:'ghost dude',text:'ghosted',changed:true,
                    edits:[{start:0,end:10,text:'ghosted',from:'ghost dude',to:'ghosted',kind:'spelling'}]}};
            type(fields(render(props))[0],value);
            const nodes=render(props),guide=nodes.find(node=>node.props?.['data-subtitle-alternative-guide']);
            const rows=guide.props.children.map(row=>flatten(row).filter(node=>node.props?.['data-subtitle-letter-slot']!==undefined));
            assert.equal(rows[1][5].props.children,' ','word separator must never become an underscore');
            assert.equal(rows[1][5].props.style.whiteSpace,'pre','the browser must preserve the visible gap');
            assert.equal(rows[1].map(slot=>slot.props.children).join(''),value==='ghost'?'ghost ____':'ghost d___');
            assert.equal(rows[0].map(slot=>slot.props.children).join(''),value==='ghost'?'ghost__':'ghost_d');
            assert.equal(fields(nodes)[0].props.value,value,'hint rendering cannot change the draft');
        }
    });
    test('position guide preserves editable draft while showing missing slots, and loading has no copy notice: ' + file, () => {
        const render = setup();
        assert.equal(fields(render({ ...base(), subtitle: undefined, text: 'Load File...' })).length, 0);
        const props = { ...base(), text: 'afternoon', subtitle: { text: 'afternoon' } };
        let input = fields(render(props))[0]; type(input, 'ftn');
        const nodes = render(props); input = fields(nodes)[0]; assert.equal(input.props.value, 'ftn');
        const note = nodes.find(node => node.props?.['data-subtitle-letter-guide'] !== undefined);
        assert.match(note.props['aria-label'], /_ f t _ _ n _ _ _/);
        assert.equal(nodes.some(node => node.props?.role === 'status'), false);
        assert.equal(input.props['data-subtitle-part-complete'], false);
    });
    test('each correct blank becomes green before the whole contraction is finished: ' + file, () => {
        const render = setup(), props = base();
        let inputs = fields(render(props));
        type(inputs[1], 'DON'); inputs = fields(render(props));
        assert.equal(inputs[1].props.value, 'don');
        assert.equal(inputs[1].props.style.color, '#2f7d57');
        assert.match(inputs[1].props['aria-label'], /正確/);
        assert.equal(inputs[2].props.style.color, '#6b4c9a');
        assert.equal(inputs[2].props.value, '');
        assert.equal(render(props).some(node => node.props?.role === 'status'), false);
        type(inputs[2], 'T'); inputs = fields(render(props));
        assert.equal(inputs[2].props.style.color, '#2f7d57');
        assert.equal(inputs[2].props.value, 't');
    });
    test('completion badge remains visible with hinted words and both modes share their font: ' + file, () => {
        const render = setup(), props = base();
        let inputs = fields(render(props));
        assert.equal(inputs[0].props.style.fontFamily, 'inherit');
        assert.equal(inputs[0].props.style.fontWeight, 'inherit');
        type(inputs[0], 'Hello'); inputs = fields(render(props));
        type(inputs[1], '?'); inputs = fields(render(props));
        assert.equal(render(props).some(node => node.props?.role === 'status'), false);
        type(inputs[3], 'stop');
        const badge = render(props).find(node => node.props?.role === 'status');
        assert.ok(badge); assert.match(JSON.stringify(badge.props.children), /本句完成/); assert.match(JSON.stringify(badge.props.children), /含 1 字提示/);
        assert.ok(render({ ...props, blankMode: false }).some(node => node.props?.role === 'status'));
        const other = { ...props, subtitle: { text: 'Other.' }, text: 'Other.' };
        assert.equal(render(other).some(node => node.props?.role === 'status'), false);
    });
    test('annotation display, case correction and sentence completion work together in the input component: ' + file, () => {
        const render = setup();
        const text = '[Applause] Good afternoon!';
        const props = { ...base(), text, subtitle: { text } };
        let nodes = render(props), inputs = fields(nodes);
        assert.equal(inputs.length, 2);
        assert.ok(nodes.some(node => node.type === 'span' && node.props.children === '[Applause]'));
        type(inputs[0], 'good'); inputs = fields(render(props));
        assert.equal(inputs[0].props.value, 'Good');
        assert.equal(inputs[0].props.style.color, '#2f7d57');
        assert.equal(inputs[0].props['data-subtitle-part-complete'], true);
        type(inputs[1], 'AFTERNOON'); nodes = render(props);
        assert.equal(fields(nodes)[1].props.value, 'afternoon');
        const badge = nodes.find(node => node.props?.role === 'status');
        assert.ok(badge); assert.doesNotMatch(JSON.stringify(badge.props.children), /字提示/);
    });
    test('reference-corrected display text is also the dictation answer without mutating the cue: ' + file, () => {
        const render = setup(); const subtitle = { text: 'The block agreed.' };
        const props = { ...base(), subtitle, text: 'The bloc agreed.' };
        let inputs = fields(render(props)); type(inputs[1], 'block'); inputs = fields(render(props));
        assert.equal(inputs[1].props['data-subtitle-part-complete'], false);
        type(inputs[1], 'bloc'); inputs = fields(render(props));
        assert.equal(inputs[1].props['data-subtitle-part-complete'], true);
        assert.equal(inputs[1].props.style.color, '#2f7d57'); assert.equal(subtitle.text, 'The block agreed.');
    });
    test('name fields never become inputs and newly identified names invalidate old answer indices: ' + file, () => {
        const render=setup(); const text='Kherson was a city.';
        const props={...base(),subtitle:{text},text};
        let nodes=render(props),inputs=fields(nodes);
        assert.equal(inputs.length,4); type(inputs[0],'wrong');
        const correction={edits:[{kind:'name',to:'Kherson'}]};
        nodes=render({...props,correction});inputs=fields(nodes);
        assert.equal(inputs.length,3);assert.equal(inputs[0].props.value,'');
        assert.equal(nodes.find(node=>node.props?.['data-subtitle-visible-name']).props.children,'Kherson');
        type(inputs[0],'was');nodes=render({...props,correction});
        assert.equal(fields(nodes)[0].props.value,'was');
        assert.equal(fields(nodes)[0].props['data-subtitle-part-complete'],true);
    });
    test('context names at sentence start are literal in the component while mid-sentence I’d remains an input: ' + file, () => {
        const render=setup(),text="Gared said I’d return.",props={...base(),text,subtitle:{text},
            contextNameHints:api.buildSubtitlePracticeNameHints([{text:'They listened to Gared yesterday.'}])};
        let nodes=render(props),inputs=fields(nodes);
        assert.equal(nodes.find(node=>node.props?.['data-subtitle-visible-name']).props.children,'Gared');
        assert.equal(inputs.length,4,'said, I, d, return are exercise fields');
        assert.equal(inputs[1].props['aria-label'],'第 2 格第 1 部分：填空');
        const plain={...props,contextNameHints:[]};nodes=render(plain);inputs=fields(nodes);
        assert.equal(inputs.length,5,'a different context cannot inherit stale name exemptions');
        assert.equal(inputs[0].props.value,'');assert.equal(props.subtitle.text,text);
    });
    test('the component preserves blanks for ordinary capitals even if a correction labels one as a name: ' + file, () => {
        const render=setup(),context=api.buildSubtitlePracticeNameContext([{text:'She said Quiet now.'}],
            [{raw:'The hallway was quiet.'}]);
        for(const word of ['There','Certain','Quiet']){
            const text=`${word} things happen.`,props={...base(),subtitle:{text},text,contextNameHints:context,
                correction:{edits:[{kind:'name',to:word}]}};
            const nodes=render(props),inputs=fields(nodes);
            assert.equal(inputs.length,3,word);assert.equal(inputs[0].props.value,'');
            assert.ok(!nodes.some(node=>node.props?.['data-subtitle-visible-name'] && node.props.children===word),word);
        }
    });
    test('provisional text and original text selections change the actual blank answer and reset its draft: ' + file, () => {
        const render=setup();const raw='They counted 200 votes.';
        const props={...base(),subtitle:{text:raw},text:'They counted 300 votes.'};
        let inputs=fields(render(props));type(inputs[2],'300');inputs=fields(render(props));
        assert.equal(inputs[2].props['data-subtitle-part-complete'],true);
        const original={...props,text:raw};inputs=fields(render(original));assert.equal(inputs[2].props.value,'');
        type(inputs[2],'300');inputs=fields(render(original));assert.equal(inputs[2].props['data-subtitle-part-complete'],false);
        type(inputs[2],'200');inputs=fields(render(original));assert.equal(inputs[2].props['data-subtitle-part-complete'],true);
        assert.equal(props.subtitle.text,raw);
    });
    test('a completed blank displays reference case while accepting lowercase typing: ' + file, () => {
        const render=setup(),text='Victory came after the long campaign.';
        const props={...base(),text,subtitle:{text:'victory came after the long campaign.'}, correction:{aligned:true,text}};
        type(fields(render(props))[0],'victory');
        assert.equal(fields(render(props))[0].props.value,'Victory');
    });
    test('full captions remain selectable but cannot be edited or inherit a cleared caption draft: ' + file, () => {
        const render=setup(),props=base();
        props.editsRef.current.set(props.subtitle,'.'); // Legacy accidental deletion.
        const nodes=render({...props,blankMode:false});
        const caption=nodes.find(node=>node.props?.['aria-label']==='完整字幕文字');
        assert.equal(caption.props.contentEditable,false);
        assert.equal(caption.props['aria-readonly'],'true');
        assert.equal(caption.props.onInput,undefined);
        assert.match(caption.props.className,/select-text/);
        assert.equal(caption.props.ref.current.textContent,props.text);
        assert.equal(fields(render(props)).length,4,'dictation still uses the complete source caption');
        assert.equal(props.subtitle.text,props.text);
        assert.ok(nodes.some(node=>node.props?.['aria-label']==='複製全句'));
        assert.ok(!render(props).some(node=>node.props?.['aria-label']==='複製全句'),'blank mode has no full-answer copy button');
        assert.ok(!render({...props,blankMode:false,subtitle:null}).some(node=>node.props?.['aria-label']==='複製全句'),'loading messages have no copy button');
    });
    test('the sentence button copies displayed corrected text only and reports success or failure: ' + file, async () => {
        const render=setup(),props={...base(),blankMode:false,text:'The bloc agreed.\n“We are ready.”'};
        const writes=[];
        let nodes=render(props),caption=nodes.find(node=>node.props?.['aria-label']==='完整字幕文字');
        caption.props.ref.current.ownerDocument={defaultView:{navigator:{clipboard:{writeText:async text=>writes.push(text)}}}};
        let prevented=0,stopped=0;
        await nodes.find(node=>node.props?.['aria-label']==='複製全句').props.onClick({preventDefault(){prevented++;},stopPropagation(){stopped++;}});
        assert.deepEqual(writes,[props.text]);assert.equal(prevented,1);assert.equal(stopped,1);
        assert.ok(render(props).some(node=>node.props?.role==='status' && node.props.children==='已複製全句'));
        nodes=render(props);caption=nodes.find(node=>node.props?.['aria-label']==='完整字幕文字');
        caption.props.ref.current.ownerDocument={};
        await nodes.find(node=>node.props?.['aria-label']==='複製全句').props.onClick({preventDefault(){},stopPropagation(){}});
        assert.ok(render(props).some(node=>node.props?.role==='status' && node.props.children==='未能複製，請選取字幕後手動複製'));
        assert.equal(props.subtitle.text,"Hello, don't stop!");
    });
}
