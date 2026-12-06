import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {validate,clone} from '../assets/schedule.js';
import {checkDraft,saveVideo,setStatus,statusOf} from '../assets/admin-model.js';
import {mergeStonePlaylist} from '../scripts/stone-playlist.js';
const base=JSON.parse(fs.readFileSync(new URL('./fixtures/videos.json',import.meta.url)));
const schedule=JSON.parse(fs.readFileSync(new URL('./fixtures/schedule.json',import.meta.url)));
const at=Date.parse('2026-10-10T13:00:00+03:00');
const old=validate(base,schedule,at).programs;
const fixed={catalogVersion:base.version,scheduleVersion:schedule.version,catalogIds:Object.keys(base.videos).sort(),programs:old.filter(p=>p.auto).map(({startMs,endMs,...p})=>p)};
const future=(programs,now=at)=>programs.filter(p=>p.startMs>now);
test('pausing a video prevents future shows, keeps started shows and version increases',()=>{
 const current=old.find(p=>p.startMs<=at&&p.endMs>at);
 const id=current.video;
 const draft=setStatus(base,id,'paused');
 const {catalog,programs}=checkDraft(draft,base,schedule,fixed,at);
 assert.equal(catalog.version,base.version+1);
 assert.equal(statusOf(base.videos[id]),'active');
 assert.ok(programs.some(p=>p.id===current.id));
 assert.ok(future(programs).every(p=>p.video!==id));
 const resumed=checkDraft(setStatus(catalog,id,'active'),catalog,schedule,fixed,at);
 assert.ok(future(resumed.programs).some(p=>p.video===id));
});
test('deletion retains historic references and cannot be restored by sync',()=>{
 const id='stone-xo3FZ0Fn68k';
 const c=setStatus(base,id,'deleted');
 const {catalog,programs}=checkDraft(c,base,schedule,fixed,at);
 assert.equal(statusOf(catalog.videos[id]),'deleted');
 assert.ok(future(programs).every(p=>p.video!==id));
 assert.throws(()=>setStatus(catalog,id,'active'));
 const before=clone(catalog.videos[id]);
 mergeStonePlaylist(catalog,[{id:before.source.videoId,title:'Changed title',duration:999}]);
 assert.deepEqual(catalog.videos[id],before);
});
test('a fully paused series is skipped, and paused episodes are not scheduled',()=>{
 let c=clone(base);
 for(const [id,v] of Object.entries(c.videos))if(v.series==='God of War')c=setStatus(c,id,'paused');
 const {programs}=checkDraft(c,base,schedule,fixed,at);
 assert.ok(future(programs).every(p=>p.rotationGroup!=='god-of-war'));
 const subset=setStatus(base,'god-of-war-02','paused');
 const solved=checkDraft(subset,base,schedule,fixed,at);
 const eps=future(solved.programs).filter(p=>p.rotationGroup==='god-of-war').slice(0,5).map(p=>solved.catalog.videos[p.video].episode);
 assert.deepEqual(eps,[1,3,4,5,6]);
});
test('all cameras cannot be disabled; all Stone fillers can be disabled',()=>{
 let cams=base,stone=base;
 for(const [id,v] of Object.entries(base.videos)){
   if(v.live)cams=setStatus(cams,id,'paused');
   if(v.category==='Stone Simulator')stone=setStatus(stone,id,'paused');
 }
 assert.throws(()=>checkDraft(cams,base,schedule,fixed,at),/веб-камеру/);
 assert.ok(future(checkDraft(stone,base,schedule,fixed,at).programs).every(p=>p.rotationGroup!=='stone'));
});
test('manual creation, editing and duplicate rejection',()=>{
 const fields={title:'Новый фильм',category:'Документальные фильмы',url:'https://youtu.be/CCCCCCCCCCC',durationSeconds:'1800'};
 const {catalog,id}=saveVideo(base,null,fields);
 assert.equal(catalog.videos[id].source.videoId,'CCCCCCCCCCC');
 assert.ok(future(checkDraft(catalog,base,schedule,fixed,at).programs).some(p=>p.video===id));
 assert.throws(()=>saveVideo(catalog,null,fields),/уже есть/);
 const edited=saveVideo(catalog,id,{...fields,title:'Исправленное название',url:'https://youtu.be/DDDDDDDDDDD'}).catalog;
 assert.equal(edited.videos[id].title,'Исправленное название');
 assert.equal(edited.videos[id].source.videoId,'CCCCCCCCCCC');
});
test('active unknown group is refused, and invalid status is rejected',()=>{
 const c=saveVideo(base,null,{title:'Без группы',category:'Unknown',url:'https://youtu.be/CCCCCCCCCCC',durationSeconds:1800}).catalog;
 assert.throws(()=>checkDraft(c,base,schedule,fixed,at),/не входит ни в одну группу/);
 const invalid=clone(base);invalid.videos['god-of-war-01'].status='other';
 assert.throws(()=>validate(invalid,schedule,at),/статус/);
});
