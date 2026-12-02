import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import React from 'react';
import {transform} from 'esbuild';

for(const filename of ['yuban-original.jsx','語伴20260713.1-codex.js']){
    const source=readFileSync(new URL('../'+filename,import.meta.url),'utf8');
    const slice=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));
    const folders=new WeakMap();
    const api=vm.runInNewContext(slice('const getSubtitlePanelPosition =','const SubtitleFloatingPanel =')+
        slice('const findSubtitleStudyNoteFile =','const SubtitleStudyNotes =')+
        '\n({getSubtitlePanelPosition,getSubtitlePanelResize,getSubtitlePanelEdgeResize,getStoredSubtitlePanelLayout,getStudyNoteReadingPosition,restoreStudyNoteReadingPosition,findSubtitleStudyNoteFile,readSubtitleStudyNote,saveSubtitleStudyNote})',
        {mp3SourceFolderHandles:folders,reviewHash:text=>text});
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
    test('the note resize handle respects mobile viewport dimensions and orientation changes: '+filename,()=>{
        const tiny=api.getSubtitlePanelResize({width:200,height:152},400,400);
        assert.equal(tiny.width,184);
        assert.equal(tiny.height,136);
        const phone=api.getSubtitlePanelResize({width:390,height:620},120,900);
        assert.equal(phone.width,228);
        assert.equal(phone.height,604);
        const desktop=api.getSubtitlePanelResize({width:1350,height:900},650,560);
        assert.equal(desktop.width,650);
        assert.equal(desktop.height,560);
    });
    test('preferred note geometry temporarily fits a narrow viewport without modifying the desktop layout: '+filename,()=>{
        const stored={position:{x:740,y:240},size:{width:530,height:415}};
        const layout=api.getStoredSubtitlePanelLayout(stored);
        const frame={left:0,top:0,width:390,height:530};
        const fitted=api.getSubtitlePanelResize(frame,layout.size.width,layout.size.height);
        const position=api.getSubtitlePanelPosition(frame,fitted,null,layout.position,true);
        assert.equal(position.x,8);
        assert.equal(position.y,107);
        assert.deepEqual(stored,{position:{x:740,y:240},size:{width:530,height:415}});
        const broken=api.getStoredSubtitlePanelLayout({position:{x:'10',y:5},size:{width:90,height:-10}});
        assert.equal(broken.position,null);assert.equal(broken.size,null);
    });
    test('each panel edge holds the opposite edge in place and stays within the viewport: '+filename,()=>{
        const frame={left:10,top:20,width:800,height:600};
        const rect={left:100,top:120,width:320,height:220,right:420,bottom:340};
        const resize=(edge,dx,dy)=>api.getSubtitlePanelEdgeResize(frame,rect,dx,dy,edge);
        for(const edge of ['n','s','e','w','nw','ne','sw','se']){
            const {size,position}=resize(edge,edge.includes('w')?-40:40,edge.includes('n')?-30:30);
            assert.equal(position.x,edge.includes('w')?60:100);
            assert.equal(position.y,edge.includes('n')?90:120);
            assert.equal(size.width,/[ew]/u.test(edge)?360:320);
            assert.equal(size.height,/[ns]/u.test(edge)?250:220);
        }
        const clamped=resize('nw',-1000,-1000);
        assert.equal(clamped.position.x,18);
        assert.equal(clamped.position.y,28);
        assert.equal(clamped.position.x+clamped.size.width,rect.right);
        assert.equal(clamped.position.y+clamped.size.height,rect.bottom);
        assert.equal(resize('e',1000,0).size.width,702);
        assert.equal(resize('n',0,1000).size.height,168);
    });
    test('note bookmarks follow the same multilingual paragraph through edits and reflow: '+filename,()=>{
        const reader={scrollTop:150,clientTop:0,getBoundingClientRect:()=>({top:100})};
        const block=(textContent,top,height,children=[])=>({textContent,contains:child=>children.includes(child),
            getBoundingClientRect:()=>({top:100+top-reader.scrollTop,bottom:100+top+height-reader.scrollTop,height})});
        const paragraph=block('日本語　中文 العربية',120,90);
        const list=block('Other items',50,250,[paragraph]);
        const saved=api.getStudyNoteReadingPosition(reader,[block('Title',0,50),list,paragraph]);
        assert.equal(saved.index,2);
        assert.equal(saved.key,'日本語 中文 العربية');
        assert.equal(saved.relative,1/3);
        reader.scrollTop=0;
        const newParagraph=block('日本語 中文 العربية',270,150);
        api.restoreStudyNoteReadingPosition(reader,[block('Inserted',0,60),newParagraph],saved);
        assert.equal(reader.scrollTop,320);
        api.restoreStudyNoteReadingPosition(reader,[block('Previous paragraph removed',0,450)],saved);
        assert.equal(reader.scrollTop,150);
        api.restoreStudyNoteReadingPosition(reader,[],{scrollTop:0});
        assert.equal(reader.scrollTop,0);
    });
    test('read-only folder selection resolves the media sibling even with a duplicate in another folder: '+filename,async()=>{
        const media={name:'lesson.mp3',webkitRelativePath:'素材/A/lesson.mp3'};
        const sibling={name:'lesson.mp3.yuban-notes.md',webkitRelativePath:'素材/A/lesson.mp3.yuban-notes.md',text:async ()=>'# 註記'};
        const other={name:sibling.name,webkitRelativePath:'素材/B/lesson.mp3.yuban-notes.md'};
        assert.equal(api.findSubtitleStudyNoteFile(media,sibling.name,[other,sibling]),sibling);
        assert.equal(api.findSubtitleStudyNoteFile(media,sibling.name,[other]),null);
        const home={};folders.set(media,home);folders.set(sibling,home);folders.set(other,{});
        assert.equal(api.findSubtitleStudyNoteFile(media,sibling.name,[other,sibling]),sibling);
        const denied={getFileHandle(){throw Object.assign(new Error('read blocked'),{name:'NotAllowedError'});}};
        assert.equal(await api.readSubtitleStudyNote(denied,sibling.name,sibling),'# 註記');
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
    test('caption correction puts each action under its own wording: '+filename,async()=>{
        const snippet=slice('{openCaptionCorrectionOptions.length>0',"{captionPopover?.type==='candidates' && captionPopover.cue").trim().slice(1,-1);
        const {code}=await transform('const panel='+snippet+'; panel;', {loader:'jsx'});
        const difference={signature:'change',side:'difference',edit:{from:'靴下',to:'くつした'}};
        const omission={signature:'missing',side:'leading',text:'That'};
        const calls=[];
        const panel=vm.runInNewContext(code,{React,SubtitleFloatingPanel(){},closeCaptionPopover(){},captionPopover:{},
            openCaptionCorrectionOptions:[{suggestion:difference,choice:'original'},{suggestion:omission,choice:null}],
            selectCaptionCorrection:(suggestion,choice)=>calls.push([suggestion,choice])});
        const [change,missing]=panel.props.children;
        const grid=change.props.children[1];
        assert.match(grid.props.className,/grid-cols-2/u);
        const [original,reference]=grid.props.children.map(column=>column.props.children);
        for(const [column,label,value,button] of [
            [original,'原字幕','靴下','已照原字幕'],[reference,'文本','くつした','採用文本']
        ]) {
            assert.equal(column[0].props.children,label);
            assert.equal(column[1].props.children,value);
            assert.equal(column[2].props.children,button);
        }
        assert.equal(original[2].props.disabled,true);
        reference[2].props.onClick();
        change.props.children[2].props.onClick();
        const [empty,filled]=missing.props.children[1].props.children.map(column=>column.props.children);
        assert.equal(empty[1].props.children,'（缺字）');
        assert.equal(empty[2],false);
        assert.equal(filled[2].props.children,'補回');
        filled[2].props.onClick();
        assert.deepEqual(calls,[[difference,'text'],[difference,'reset'],[omission,'text']]);
    });
}
