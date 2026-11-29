import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

for(const filename of ['yuban-original.jsx','語伴20260713.1-codex.js']){
    const source=readFileSync(new URL('../'+filename,import.meta.url),'utf8');
    const slice=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));
    const api=vm.runInNewContext(slice('const getSubtitlePanelPosition =','const SubtitleFloatingPanel =')+
        slice('const readSubtitleStudyNote =','const SubtitleStudyNotes =')+
        '\n({getSubtitlePanelPosition,readSubtitleStudyNote,saveSubtitleStudyNote})');
    test('subtitle popovers fit near the trigger and dragged notes remain visible on a narrow screen: '+filename,()=>{
        const view={left:0,top:0,width:390,height:620};
        const size={width:310,height:190};
        const anchor={left:360,width:30,top:480,bottom:512};
        const pos=api.getSubtitlePanelPosition(view,size,anchor,null,false);
        assert.equal(pos.x,72);
        assert.equal(pos.y,286);
        const moved=api.getSubtitlePanelPosition(view,size,null,{x:-720,y:900},true);
        assert.equal(moved.x,8);
        assert.equal(moved.y,422);
    });
    test('learning notes load and save beside the media, protect an existing edit and support download-only browsers: '+filename,async()=>{
        const notes=new Map(),filename='lesson.mp3.yuban-notes.md';
        let opened=0,permission='granted';
        const folder={
            queryPermission:async()=>permission,
            getFileHandle:async(name,{create=false}={})=>{
                if(!notes.has(name) && !create)throw Object.assign(Error('missing'),{name:'NotFoundError'});
                return {getFile:async()=>({text:async()=>notes.get(name)}),createWritable:async()=>{
                    opened++;
                    let next;
                    return {write:async value=>{next=value;},close:async()=>notes.set(name,next),abort:async()=>{}};
                }};
            }
        };
        const original='しらべる\nمرحبا\nCafé';
        assert.equal(await api.readSubtitleStudyNote(folder,filename),null);
        assert.equal(await api.saveSubtitleStudyNote(folder,filename,null,original),'saved');
        assert.equal(await api.readSubtitleStudyNote(folder,filename),original);
        assert.equal(await api.saveSubtitleStudyNote(folder,filename,null,'stale edit'),'conflict');
        assert.equal(notes.get(filename),original);
        assert.equal(opened,1);
        assert.equal(await api.saveSubtitleStudyNote(folder,filename,original,''),'saved');
        assert.equal(await api.readSubtitleStudyNote(folder,filename),'');
        permission='denied';
        assert.equal(await api.saveSubtitleStudyNote(folder,filename,'','offline edit'),'download');
        assert.equal(await api.saveSubtitleStudyNote(null,filename,null,'mobile'),'download');
        assert.equal(await api.readSubtitleStudyNote(null,filename,{text:async()=>original}),original);
    });
    test('the compact subtitle row stays in the card and auxiliary panels are outside it: '+filename,()=>{
        const card=source.indexOf('<div ref={subtitleCardRef}');
        const practice=source.indexOf('<SubtitlePractice key={reviewPracticeKey}',card);
        const end=source.indexOf('{/* SHADOWING PROGRESS BAR */}',card);
        const row=source.slice(card,practice);
        for(const label of ['錯題複習','學習筆記','日文讀音','參照校正字幕','原文完整句'])assert.ok(row.includes(label));
        const after=source.slice(practice,end);
        assert.match(after,/<\/div>\s+\{captionPopover\?\.type==='review'.*?<SubtitleFloatingPanel/su);
        assert.match(after,/openCaptionCorrectionOptions\.length>0 && <SubtitleFloatingPanel/u);
        assert.match(after,/<SubtitleStudyNotes/u);
    });
}
