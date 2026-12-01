import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

for (const file of ['yuban-original.jsx', '語伴20260713.1-codex.js']) {
    const source = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    test('saved buffer values default safely and stay within 0–60 seconds: ' + file, () => {
        const code = source.slice(source.indexOf('const normalizeSentenceTimelineBuffers ='), source.indexOf('const parsePlaybackTimeInput ='));
        const normalize = vm.runInNewContext(code + '\nnormalizeSentenceTimelineBuffers');
        for (const value of [undefined, null, {}, { before: 'bad', after: null }]) {
            const actual = normalize(value);
            assert.equal(actual.before, 3); assert.equal(actual.after, 3);
        }
        assert.equal(normalize({ before: -10, after: 100 }).before, 0);
        assert.equal(normalize({ before: -10, after: 100 }).after, 60);
        assert.equal(normalize({ before: 7.5, after: 12 }).before, 7.5);
        assert.equal(normalize({ before: 7.5, after: 12 }).after, 12);
    });
    test('independent larger buffers affect dragging, actual playback and inherited offsets: ' + file, () => {
        const effects = [];
        const sub = { start: 10, end: 15 };
        const next = { start: 25, end: 30 };
        const c = { rawSubtitles: [], useRef: current => ({ current }), useState: initial => [initial, () => {}],
            useEffect: effect => effects.push(effect), subtitles: [sub, next], currentIndex: 0,
            currentTrackIndex: 0, playbackMode: 'sentence', duration: 100,
            sentenceTimelineBuffers: { before: 10, after: 8 }, echoModeRef: { current: false } };
        const code = source.slice(source.indexOf('    const sentenceTimelineRef ='), source.indexOf('    const clearSurvivalPauseTimer ='));
        const api = vm.runInNewContext(code + '\n({adjustSentenceMarker, getBufferedRange, sentenceRangeRef, sentenceTimelineRef, sentenceTimelineStart, sentenceTimelineEnd})', c);
        effects[0]();
        assert.equal(api.sentenceTimelineStart, 0); assert.equal(api.sentenceTimelineEnd, 23);
        assert.equal(api.getBufferedRange(sub).start, 10, 'increasing buffers does not auto-extend playback');
        assert.equal(api.getBufferedRange(sub).end, 15);
        api.sentenceTimelineRef.current = { getBoundingClientRect: () => ({ left: 0, width: 230 }) };
        api.adjustSentenceMarker('A', { clientX: 0 });
        assert.equal(api.getBufferedRange(sub).start, 0);
        assert.equal(api.getBufferedRange(sub).end, 5);
        api.adjustSentenceMarker('B', { clientX: 230 });
        assert.equal(api.getBufferedRange(sub).start, 18);
        assert.equal(api.getBufferedRange(sub).end, 23);
        assert.equal(api.getBufferedRange(next).start, 33, 'next sentence inherits the allowed 8-second offset');
        c.sentenceTimelineBuffers = { before: 2, after: 1 };
        effects[0]();
        assert.equal(api.getBufferedRange(sub).start, 11);
        assert.equal(api.getBufferedRange(sub).end, 16, 'shrinking buffers keeps the selection inside the new timeline');
        assert.equal(api.getBufferedRange(next).start, 26);
        c.currentIndex = 1; c.currentTrackIndex = 1; effects[0]();
        assert.equal(api.getBufferedRange(next).start, 25, 'offset never transfers between media files');
    });
    test('playback uses only the audible portion of a selection dragged past either file boundary: ' + file, () => {
        const code = source.slice(source.indexOf('    const sentenceTimelineRef ='), source.indexOf('    const clearSurvivalPauseTimer ='));
        for (const [sub,marker,selection,expectedAudio] of [
            [{ start: 0, end: 3 }, 'A', [-1,2], [0,2]],
            [{ start: 7, end: 10 }, 'B', [8,11], [8,10]]
        ]) {
            const c = { rawSubtitles: [], useRef: current => ({ current }), useState: initial => [initial, () => {}], useEffect() {},
                subtitles: [sub], currentIndex: 0, currentTrackIndex: 0, echoModeRef: { current: false },
                playbackMode: 'sentence', duration: 10, sentenceTimelineBuffers: { before: 3, after: 3 } };
            const bounds = vm.runInNewContext(code + '\n({railStart:sentenceTimelineStart,getBufferedRange,adjustSentenceMarker,sentenceRangeRef,sentenceTimelineRef})', c);
            bounds.sentenceTimelineRef.current = { getBoundingClientRect: () => ({ left: 0, width: 9 }) };
            bounds.adjustSentenceMarker(marker, { clientX: selection[marker==='A'?0:1] - bounds.railStart });
            assert.deepEqual([bounds.sentenceRangeRef.current.start,bounds.sentenceRangeRef.current.end],selection);
            const audio=bounds.getBufferedRange(sub);
            assert.deepEqual([audio.start,audio.end],expectedAudio);
            bounds.adjustSentenceMarker(marker, { clientX: marker==='A'?0:9 });
            const edge=bounds.getBufferedRange(sub);
            assert.ok(edge.end>edge.start && edge.start>=0 && edge.end<=10,'the selection keeps a small playable portion');
            bounds.adjustSentenceMarker(marker, { clientX: sub[marker==='A'?'start':'end']-bounds.railStart });
            const restored=bounds.getBufferedRange(sub);
            assert.deepEqual([restored.start,restored.end],[sub.start,sub.end],'dragging back restores the original duration');
        }
    });
    test('unlinked markers can extend over both file boundaries: ' + file, () => {
        const sub={ start: 0, end: 3 };
        const c={rawSubtitles: [],useRef: current=>({current}),useState: initial=>[initial===true?false:initial,()=>{}],useEffect(){},
            subtitles:[sub],currentIndex:0,currentTrackIndex:0,echoModeRef:{current:false},playbackMode:'sentence',
            duration:3,sentenceTimelineBuffers:{before:3,after:3}};
        const code=source.slice(source.indexOf('    const sentenceTimelineRef ='),source.indexOf('    const clearSurvivalPauseTimer ='));
        const api=vm.runInNewContext(code+'\n({getBufferedRange,adjustSentenceMarker,sentenceRangeRef,sentenceTimelineRef})',c);
        api.sentenceTimelineRef.current={getBoundingClientRect:()=>({left:0,width:9})};
        api.adjustSentenceMarker('A',{clientX:2});
        api.adjustSentenceMarker('B',{clientX:7});
        assert.deepEqual([api.sentenceRangeRef.current.start,api.sentenceRangeRef.current.end],[-1,4]);
        const audio=api.getBufferedRange(sub);
        assert.deepEqual([audio.start,audio.end],[0,3]);
    });
}
