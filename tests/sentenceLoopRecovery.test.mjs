import {tickReviewPlayback} from '../subtitleReview.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

for (const file of ['yuban-original.jsx', '語伴20260713.1-codex.js']) {
    const source = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    const setup = () => {
        const requests = [];
        const timers = [];
        const player = { time: 15, paused: false, seeking: false, ended: false,
            get currentTime() { return this.time; },
            set currentTime(time) { requests.push(time); this.seeking = true; },
            pause() { this.paused = true; }, play() { this.paused = false; return Promise.resolve(); } };
        const state = { player, isPlaying: true, isGapPausingRef: { current: false },
            subtitles: [{ start: 10, end: 15 }], currentIndex: 0,
            loopMode: 'single', playbackMode: 'sentence', isShadowing: false,
            isWaitingShadowRef: { current: false }, currentRepeatRef: { current: 0 },
            playbackRate: 1, shadowGapAdjustment: 0, isShadowGapOriginal: false,
            shadowRepeatCount: 2, getBufferedRange: sub => sub,
            setIsPlaying: value => { state.isPlaying = value; },
            setIsWaitingShadow() {}, setShadowCountdown() {},
            worker: { postMessage: msg => timers.push(msg) } };
        const c = { tickReviewPlayback,reviewPlaybackRef:{current:{enabled:false}}, workerRef: { current: {} }, latestStateRef: { current: state },
            progressSeekRef: { current: { dragging: false, pendingIndex: null } },
            mediaSeekRef: { current: { active: false } }, timerTokenRef: { current: 0 },
            setCurrentTime() {}, seekThenMaybePlay: (time, resume) => {
                c.mediaSeekRef.current = { active: true, target: time, resume };
                state.isPlaying = false;
                player.pause();
            } };
        const start = source.indexOf('        workerRef.current.onmessage =', source.indexOf('// Re-implement the'));
        const end = source.indexOf('\n        };', start) + '\n        };'.length;
        vm.runInNewContext(source.slice(start, end), c);
        const send = (type, token = c.timerTokenRef.current) => c.workerRef.current.onmessage({ data: { type, token } });
        const located = () => { player.time = c.mediaSeekRef.current.target; player.seeking = false;
            c.mediaSeekRef.current.active = false; player.paused = false; state.isPlaying = true; };
        return { c, player, state, requests, timers, send, located };
    };
    test('filtered worker advances only within review cues and ignores obsolete shadow timers: ' + file, () => {
        const {c,player,send}=setup(),jumps=[];
        c.reviewPlaybackRef.current={enabled:true,echo:false,indices:[0,2],currentIndex:0,playing:true,pending:null,
            player,mode:'continuous',loop:'all',busy:()=>false,range:()=>({start:10,end:15}),onTime(){},stop(){assert.fail('not empty');},jump:index=>jumps.push(index)};
        player.time=15.1;send('TICK');assert.deepEqual(jumps,[2]);
        send('TICK');assert.deepEqual(jumps,[2],'the shared worker gate waits for the filtered seek');
        send('TIMER_DONE');assert.deepEqual(jumps,[2],'shadow timers cannot escape into normal navigation');
    });
    test('filtered native EOF never marks all subtitles watched or transitions the playlist: ' + file, () => {
        const {c,player,state}=setup(),jumps=[];
        c.reviewPlaybackRef.current={enabled:true,echo:false,indices:[0],currentIndex:0,playing:false,pending:null,
            player,mode:'continuous',loop:'all',busy:()=>false,range:()=>({start:10,end:15}),onTime(){},stop(){},jump:index=>jumps.push(index)};
        Object.assign(c,{markAllSubtitlesWatched(){assert.fail('unplayed subtitles must remain unwatched');},handlePlaylistEnd(){assert.fail('filtered EOF cannot change tracks');}});
        const body=source.match(/onEnded=\{\(\) => \{([\s\S]*?)\}\} \/>/)[1];
        player.time=15;player.ended=true;player.paused=true;state.isPlaying=false;
        vm.runInNewContext('() => {'+body+'}',c)();assert.deepEqual(jumps,[0]);
    });
    test('single sentence directly rewinds at B across slow seeks without a gap timer: ' + file, () => {
        const { c, player, state, timers, send, located } = setup();
        for (let cycle = 0; cycle < 3; cycle++) {
            player.time = 15.1;
            send('TICK');
            assert.equal(c.mediaSeekRef.current.target, 10);
            assert.equal(c.mediaSeekRef.current.resume, true);
            assert.equal(state.isGapPausingRef.current, false);
            assert.equal(timers.length, 0, 'no pause timer or delayed mobile callback between repeats');
            send('TICK');
            assert.equal(c.mediaSeekRef.current.target, 10, 'pending seek must not be replaced');
            located();
            send('TICK');
            assert.equal(player.paused, false);
            assert.equal(timers.length, 0);
        }
    });
    test('the first sentence loops from the file opening when its LRC starts within the front buffer: ' + file, () => {
        const {c, player, state, send, located} = setup();
        const first = {start: 0.4, end: 3, text: 'Introduction'};
        const next = {start: 3, end: 6, text: 'Next sentence'};
        state.subtitles = [first, next];
        Object.assign(c, {
            useRef: current => ({current}), useState: initial => [initial, () => {}], useEffect: effect => effect(),
            subtitles: state.subtitles, rawSubtitles: [], currentIndex: 0, currentTrackIndex: 0,
            playbackMode: 'sentence', duration: 10, echoModeRef: {current: false},
            sentenceTimelineBuffers: {before: 3, after: 3}
        });
        const rangeCode = source.slice(source.indexOf('    const sentenceTimelineRef ='), source.indexOf('    const clearSurvivalPauseTimer ='));
        const api = vm.runInNewContext(rangeCode + '\n({getBufferedRange, sentenceRangeRef, sentenceTimelineRef, adjustSentenceMarker})', c);
        state.getBufferedRange = api.getBufferedRange;
        for (let cycle = 0; cycle < 3; cycle++) {
            player.time = 3;
            send('TICK');
            assert.equal(c.mediaSeekRef.current.target, 0);
            located();
        }
        assert.equal(api.getBufferedRange(first).end, 3);
        assert.equal(api.getBufferedRange(next).start, 3);
        assert.equal(first.start, 0.4, 'default playback must not alter subtitle timestamps');
        api.sentenceTimelineRef.current = {getBoundingClientRect: () => ({left: 0, width: 86})};
        api.adjustSentenceMarker('A', {clientX: 30});
        player.time = api.getBufferedRange(first).end;
        send('TICK');
        assert.ok(Math.abs(c.mediaSeekRef.current.target - 0.4) < 1e-9, 'a user-adjusted A takes priority');
    });
    test('EOF directly restarts the selected sentence even after native pause: ' + file, () => {
        const { player, state, send, timers, c } = setup();
        player.ended = true; player.paused = true; state.isPlaying = false;
        send('TICK');
        assert.equal(timers.length, 0);
        assert.equal(c.mediaSeekRef.current.target, 10);
        assert.equal(c.mediaSeekRef.current.resume, true);
    });
    test('an obsolete shadow timer cannot unlock or replay the current sentence: ' + file, () => {
        const { c, state, send } = setup(); state.isShadowing = true;
        send('TICK'); send('TIMER_DONE', c.timerTokenRef.current - 1);
        assert.equal(state.isGapPausingRef.current, true);
        assert.equal(c.mediaSeekRef.current.active, false);
        send('TIMER_DONE'); assert.equal(c.mediaSeekRef.current.target, 10);
    });
    test('shadow repeats stay in the selected sentence after the repeat count: ' + file, () => {
        const { c, state, player, send, located } = setup();
        state.isShadowing = true;
        const jumps = [];
        state.jumpToSubtitle = index => jumps.push(index);
        send('TICK');
        assert.equal(state.isWaitingShadowRef.current, true);
        send('TIMER_DONE');
        assert.equal(c.mediaSeekRef.current.target, 10);
        assert.equal(state.currentRepeatRef.current, 1);
        located(); player.time = 15;
        send('TICK'); send('TIMER_DONE');
        assert.deepEqual(jumps, []);
        assert.equal(c.mediaSeekRef.current.target, 10, 'the next shadow cycle replays this sentence without changing its index');
        assert.equal(state.currentRepeatRef.current, 0);
    });
    test('the final shadow sentence completes every replay before advancing the whole playlist: ' + file, () => {
        for (const mediaEnd of [15, 18]) {
            const { c, state, player, send, located, timers } = setup();
            const loads = [];
            state.loopMode = 'all';
            state.isShadowing = true;
            state.shadowRepeatCount = 3;
            player.duration = mediaEnd;
            if (mediaEnd === 15) state.subtitles.push({start:15.1,end:20,text:'Unplayable subtitle'});
            const playlist = [{}, {}, {}, {}];
            Object.assign(c,{loopModeRef:{current:'all'}, echoModeRef:{current:false}, markAllSubtitlesWatched(){},
                trackLoadRef:{current:{active:false}}, playlistRef:{current:playlist},
                currentTrackIndexRef:{current:mediaEnd===15?1:2}, playlistLoopModeRef:{current:'all'},
                autoplayOnLoadRef:{current:false}, setIsPlaying:state.setIsPlaying,
                loadTrack(index){loads.push(index); c.trackLoadRef.current.active=true;}});
            const handler = source.slice(source.indexOf('    const handlePlaylistEnd ='),source.indexOf('    // Resume through the same verified seek'));
            c.handlePlaylistEnd = vm.runInNewContext(handler+'\nhandlePlaylistEnd',c);
            state.handlePlaylistEnd=c.handlePlaylistEnd;
            const body=source.match(/onEnded=\{\(\) => \{([\s\S]*?)\}\} \/>/)[1];
            const ended=vm.runInNewContext('() => {'+body+'}',c);
            for(let cycle=0;cycle<3;cycle++){
                player.time=15;
                if(mediaEnd===15){
                    player.ended=true;
                    player.paused=true;
                    state.isPlaying=false;
                    ended();
                    ended();
                } else send('TICK');
                assert.equal(timers.length,cycle+1,'a native EOF and heartbeats cannot count the same completion twice');
                assert.deepEqual(loads,[]);
                send('TIMER_DONE');
                if(cycle<2){
                    assert.equal(state.currentRepeatRef.current,cycle+1);
                    assert.equal(c.mediaSeekRef.current.target,10);
                    located();
                    player.ended=false;
                }
            }
            assert.deepEqual(loads,[mediaEnd===15?2:3]);
            assert.equal(c.autoplayOnLoadRef.current,true);
            assert.equal(state.currentRepeatRef.current,0);
            send('TIMER_DONE');
            assert.equal(loads.length,1);
        }
    });
    test('native ended dispatches a sentence tick or advances the continuous playlist: ' + file, () => {
        const { c, state, player, timers } = setup();
        let transitions = 0;
        Object.assign(c, { loopModeRef: { current: 'single' }, echoModeRef: { current: false }, markAllSubtitlesWatched() {},
            handlePlaylistEnd() { transitions++; } });
        const body = source.match(/onEnded=\{\(\) => \{([\s\S]*?)\}\} \/>/)[1];
        const ended = vm.runInNewContext('() => {' + body + '}', c);
        player.ended = true; player.paused = true; state.isPlaying = false;
        player.time = 14.9; // subtitle B can slightly exceed media duration
        ended();
        assert.equal(timers.length, 0);
        assert.equal(c.mediaSeekRef.current.target, 10);
        assert.equal(transitions, 0);
        state.playbackMode = 'continuous';
        ended();
        assert.equal(transitions, 1);
        c.echoModeRef.current = true;
        ended();
        assert.equal(transitions, 1, 'echo keeps the completed range available for replay');
    });
    test('manual replay cancels gap lock and verifies A before playing: ' + file, () => {
        const { c, state, player } = setup();
        Object.assign(c, { trackLoadRef: { current: { active: false } }, mediaPlayRef: { current: { active: false } }, playerRef: { current: player }, isGapPausing: state.isGapPausingRef,
            subtitles: state.subtitles, rawSubtitles: [], currentIndex: 0, playbackMode: 'sentence', echoModeRef: { current: false },
            isWaitingShadowRef: state.isWaitingShadowRef, currentRepeatRef: state.currentRepeatRef,
            getBufferedRange: state.getBufferedRange, setIsPlaying: state.setIsPlaying,
            setIsWaitingShadow() {}, setShadowCountdown() {}, setSeekNotice() {} });
        const cancelStart = source.indexOf('    const cancelWorkerTimer =');
        const cancelEnd = source.indexOf('    const clampEchoTime =', cancelStart);
        const toggleStart = source.indexOf('    const togglePlay =');
        const toggleEnd = source.indexOf('    // --- WORKER INTEGRATION ---', toggleStart);
        c.workerRef.current.postMessage = () => {};
        c.mediaSeekRef.current.cancel = () => {};
        const toggle = vm.runInNewContext(source.slice(cancelStart, cancelEnd) + source.slice(toggleStart, toggleEnd) + '\ntogglePlay', c);
        player.paused = true; state.isGapPausingRef.current = true;
        toggle();
        assert.equal(state.isGapPausingRef.current, false);
        assert.equal(c.mediaSeekRef.current.target, 10);
        assert.equal(player.paused, true);
    });
}
