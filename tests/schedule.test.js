import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {validate,Programme,protectStarted,warnings,clone,BroadcastClock,generateRotation,chooseStoneExcerpt} from '../assets/schedule.js';
import {mergeStonePlaylist} from '../scripts/stone-playlist.js';

const catalog=JSON.parse(fs.readFileSync(new URL('./fixtures/videos.json',import.meta.url)));
const schedule=JSON.parse(fs.readFileSync(new URL('./fixtures/schedule.json',import.meta.url)));
const at=Date.parse('2026-10-08T12:00:00+03:00');
const fixed={generatedAt:new Date(at).toISOString(),freezeUntil:new Date(at+3*86400000).toISOString(),catalogVersion:catalog.version,scheduleVersion:schedule.version,catalogIds:Object.keys(catalog.videos).sort(),programs:validate(catalog,schedule,at).programs.filter(p=>p.auto&&p.startMs<=at+3*86400000).map(({startMs,endMs,...p})=>p)};
const instant=Date.parse('2026-10-06T21:25:00+03:00');
const rotationNow=Date.parse('2026-10-07T12:03:00+03:00');

test('catalogue contains documentary films, game stories and webcam fillers',()=>{
 assert.equal(Object.values(catalog.videos).some(v=>v.category==='Музыка'),false);
 assert.ok(Object.keys(catalog.videos).length>=53,'New playlist uploads may increase catalogue size');
 for(const id of ['bbc-black-death','bbc-changing-planet','bbc-space-brian-cox','bbc-wonderful-seasons','bbc-dinosaur-extinction','bbc-sun','bbc-largest-dinosaur','bbc-death-doula','bbc-returning-gods','bbc-sea-dragon','bbc-birds-of-paradise','bbc-egg','bbc-pompeii','bbc-911','bbc-tutankhamun','natgeo-earth-biography','natgeo-edge-universe','earth-bbc-01','earth-bbc-02','earth-bbc-03','earth-bbc-04','earth-bbc-05','loneliness-in-space','ashes-to-ashes-kcd2','cam-utopia-top-wall','cam-tropical-reef','cam-utopia-sandy-channel','cam-utopia-back-channel','cam-aquarium-pacific','one-eyed-likho-adventure','indika-religion-avantgarde','crime-scene-cleaner-01','crime-scene-cleaner-02','stone-xo3FZ0Fn68k','stone-FK_pxbFJyIQ']) assert.ok(catalog.videos[id],id);
});


test('fixed programme snapshot is usable or safely invalidated after catalogue changes',()=>{
 assert.ok(Date.parse(fixed.freezeUntil)>Date.parse(fixed.generatedAt));
 assert.ok(Array.isArray(fixed.programs));
 const at=Date.parse(fixed.generatedAt);
 const exact=fixed.catalogVersion===catalog.version&&fixed.scheduleVersion===schedule.version&&
   Array.isArray(fixed.catalogIds)&&fixed.catalogIds.length===Object.keys(catalog.videos).length;
 const resolved=validate(catalog,schedule,at,fixed).programs;
 if(exact){
   assert.ok(fixed.programs.length>40);
   const future=fixed.programs.find(p=>Date.parse(p.start)>at);
   assert.ok(future);
   assert.equal(resolved.find(p=>p.id===future.id)?.start,future.start);
 }else{
   // A regenerated future broadcast can coincidentally keep the same ID and
   // start time. Confirm the stale snapshot is ignored using a fake future ID.
   const stale=clone(fixed);
   stale.catalogVersion=-1;
   stale.programs.push({
     id:'must-not-survive-stale-snapshot',
     video:'civilisation-01',
     start:new Date(at+30*86400000).toISOString(),
     end:new Date(at+30*86400000+3000000).toISOString()
   });
   const fresh=validate(catalog,schedule,at,stale).programs;
   assert.equal(fresh.some(p=>p.id==='must-not-survive-stale-snapshot'),false);
   assert.ok(resolved.some(p=>p.auto));
 }
});

test('catalogue additions invalidate only unstarted fixed future',()=>{
 const at=Date.parse(fixed.generatedAt);
 const current=fixed.programs.find(p=>Date.parse(p.start)<=at&&Date.parse(p.end)>at);
 const future=fixed.programs.find(p=>Date.parse(p.start)>at+3600000);
 const c=clone(catalog);
 c.videos['test-new-documentary']={title:'Новый документальный фильм',durationSeconds:3000,source:{type:'youtube',videoId:'aaaaaaaaaaa'},category:'Документальные фильмы'};
 const resolved=validate(c,schedule,at,fixed).programs;
 if(current)assert.ok(resolved.some(p=>p.id===current.id&&p.start===current.start));
 if(future)assert.ok(resolved.some(p=>p.startMs>Date.parse(current?.end||new Date(at).toISOString())));
});

test('published broadcasts have valid boundaries, including gaps and generated future',()=>{
 const {programs}=validate(catalog,schedule,rotationNow),p=new Programme({now:()=>rotationNow});p.accept(catalog,schedule,false);
 for(const show of programs){assert.equal(p.active(show.startMs)?.id,show.id);assert.equal(p.active(show.endMs-1)?.id,show.id);assert.notEqual(p.active(show.endMs)?.id,show.id);}
 assert.equal(p.active(programs.at(-1).endMs),null);
 assert.equal(p.active(Date.parse('2026-10-06T23:31:20+03:00')),null);
 assert.equal(p.next(instant)[0].video,'civilisation-12');
});

test('reject overlapping shows, missing videos and dates without explicit zone',()=>{
 let s=clone(schedule);s.programs[1].start=s.programs[0].start;assert.throws(()=>validate(catalog,s,rotationNow),/Пересечение|Некорректный/);
 s=clone(schedule);s.programs[0].video='missing';assert.throws(()=>validate(catalog,s,rotationNow));
 s=clone(schedule);s.programs[0].start='2026-10-06T12:30:00';assert.throws(()=>validate(catalog,s,rotationNow));
});

test('started broadcasts cannot be edited while future rotation can change',()=>{
 const before={catalog,schedule,resolvedPrograms:validate(catalog,schedule,rotationNow).programs};let s=clone(schedule);s.edition='new';s.programs[0].start='2026-10-06T12:29:59+03:00';assert.throws(()=>protectStarted(before,catalog,s,rotationNow));
 s=clone(schedule);s.rotation.bumperSeconds=6;assert.doesNotThrow(()=>protectStarted(before,catalog,s,rotationNow));
 const c=clone(catalog);c.videos['civilisation-07'].source.videoId='aaaaaaaaaaa';assert.throws(()=>protectStarted(before,c,s,rotationNow),/источник/);
});

test('validation rejection retains the previous working programme',()=>{
 const p=new Programme({now:()=>rotationNow});p.accept(catalog,schedule);const old=p.raw;const s=clone(schedule);s.catalogVersion=-1;assert.throws(()=>p.accept(catalog,s));assert.equal(p.raw,old);
});

test('supports HTTPS video files, live webcam blocks and rejects insecure URLs',()=>{
 const c=clone(catalog);c.videos.file={title:'Direct file',durationSeconds:60,source:{type:'file',url:'https://example.org/film.mp4'}};assert.doesNotThrow(()=>validate(c,schedule,rotationNow));
 const live=clone(schedule);live.rotation.enabled=false;live.programs.push({id:'long-live-test',video:'cam-utopia-top-wall',start:'2026-10-11T00:00:00+03:00',end:'2026-10-11T05:00:00+03:00'});assert.doesNotThrow(()=>validate(c,live,rotationNow));
 for(const url of ['javascript:alert(1)','http://example.org/a.mp4','data:video/mp4;base64,AA']){c.videos.file.source.url=url;assert.throws(()=>validate(c,schedule,rotationNow));}
});

test('documentaries start only on the hour and webcam fillers cover the gaps',()=>{
 const {programs}=validate(catalog,schedule,rotationNow),auto=programs.filter(p=>p.auto);
 const docs=auto.filter(p=>!p.filler),fillers=auto.filter(p=>p.filler);
 assert.ok(docs.length>20);
 assert.ok(fillers.length>10);
 assert.equal(docs[0].start,'2026-10-07T14:00:00.000+03:00');
 assert.ok(['documentaries','earth','civilisation','voyages','games','god-of-war'].every(g=>docs.slice(0,30).some(p=>p.rotationGroup===g)));
 for(let i=1;i<docs.length;i++)assert.notEqual(docs[i-1].rotationGroup,docs[i].rotationGroup);
 for(const p of docs){
   const local=new Date(p.startMs+3*3600000);
   assert.equal(local.getUTCMinutes(),0);
   assert.equal(local.getUTCSeconds(),0);
 }
 for(const p of fillers){
   if(p.rotationGroup==='stone'){
     const v=catalog.videos[p.video];
     assert.equal(v.category,'Stone Simulator');
     assert.ok((p.offsetSeconds??0)+(p.endMs-p.startMs)/1000<=v.durationSeconds-3);
   }else assert.equal(catalog.videos[p.video].live,true);
   const nextDoc=docs.find(d=>d.startMs===p.endMs);
   assert.ok(nextDoc,`filler ${p.id} must end exactly when a documentary starts`);
 }
 const first=docs[0],beforeFirst=fillers.find(p=>p.endMs===first.startMs),afterFirst=fillers.find(p=>p.startMs===first.endMs);
 assert.ok(beforeFirst);
 assert.equal(beforeFirst.video,'cam-utopia-top-wall');
 assert.ok(afterFirst);
 assert.ok(['stone','webcams'].includes(afterFirst.rotationGroup));
 assert.equal(afterFirst.end,'2026-10-07T15:00:00.000+03:00');
 const suitable=fillers.filter(p=>chooseStoneExcerpt(
   catalog,['stone-xo3FZ0Fn68k','stone-FK_pxbFJyIQ'],(p.endMs-p.startMs)/1000,new Map(),p.startMs
 ));
 // At least two underwater-camera intermissions per Stone Simulator showing,
 // even when the stone is long enough to fit every short break.
 for(let i=0;i+2<suitable.length;i++){
   const sample=suitable.slice(i,i+3);
   assert.ok(sample.filter(p=>p.rotationGroup==='stone').length<=1,
     'Stone Simulator cannot occupy more than one of three suitable breaks');
 }
 assert.ok(fillers.some(p=>p.rotationGroup==='stone'));
 assert.ok(fillers.filter(p=>p.rotationGroup==='webcams').length>
    fillers.filter(p=>p.rotationGroup==='stone').length);
});
test('God of War plays six episodes in order and only in its own group',()=>{
 const ids=['god-of-war-01','god-of-war-02','god-of-war-03','god-of-war-04','god-of-war-05','god-of-war-06'];
 assert.deepEqual(ids.map(id=>catalog.videos[id]?.episode),[1,2,3,4,5,6]);
 assert.ok(ids.every(id=>catalog.videos[id].series==='God of War'));
 const shows=validate(catalog,schedule,rotationNow).programs.filter(p=>p.auto);
 const god=shows.filter(p=>p.rotationGroup==='god-of-war');
 assert.ok(god.length>=6,'All six episodes must be scheduled');
 assert.deepEqual(god.slice(0,6).map(p=>p.video),ids);
 assert.ok(god.slice(0,6).every(p=>p.premiere===true));
 assert.equal(shows.filter(p=>p.rotationGroup==='games'&&ids.includes(p.video)).length,0,
   'God of War must not also enter the general games rotation');
});

test('the two Crime Scene Cleaner parts enter the game rotation in order',()=>{
 const shows=validate(catalog,schedule,rotationNow).programs.filter(p=>p.rotationGroup==='games');
 const first=shows.findIndex(p=>p.video==='crime-scene-cleaner-01');
 const second=shows.findIndex(p=>p.video==='crime-scene-cleaner-02');
 assert.ok(first>=0&&second>first,'game episodes must be shown in their declared order');
 assert.equal(catalog.videos['crime-scene-cleaner-01'].episode,1);
 assert.equal(catalog.videos['crime-scene-cleaner-02'].episode,2);
 assert.equal(shows.some(p=>p.video==='ashes-to-ashes-kcd2'),true);
});

test('Stone Simulator playlist sync preserves stable numbering on YouTube reordering',()=>{
 const c=clone(catalog);
 const first='xo3FZ0Fn68k',second='FK_pxbFJyIQ';
 const reordered=[
   {id:second,title:c.videos['stone-'+second].title,duration:c.videos['stone-'+second].durationSeconds},
   {id:first,title:c.videos['stone-'+first].title,duration:c.videos['stone-'+first].durationSeconds}
 ];
 const originalVersion=c.version;
 const result=mergeStonePlaylist(c,reordered);
 assert.equal(result.changed,0,'Changing playlist order must not rewrite existing entries');
 assert.equal(c.videos['stone-'+first].episode,1);
 assert.equal(c.videos['stone-'+second].episode,2);
 assert.equal(c.version,originalVersion);
 const third={id:'MMMMMMMMMMM',title:'Stone Simulator new recording',duration:3660};
 const added=mergeStonePlaylist(c,[third,...reordered]);
 assert.equal(added.changed,1);
 assert.equal(c.videos['stone-'+third.id].episode,3);
 assert.equal(mergeStonePlaylist(c,[...reordered,third]).changed,0);
});

test('Stone Simulator selects only videos longer than the gap and uses stable shared offsets',()=>{
 const id='stone-xo3FZ0Fn68k',ids=[id];
 assert.equal(chooseStoneExcerpt(catalog,ids,1500,new Map(),12345),null,'24-minute stone cannot fill a 25-minute gap');
 assert.deepEqual(chooseStoneExcerpt(catalog,ids,600,new Map(),12345),{video:id,offsetSeconds:0});
 const c=clone(catalog);
 c.videos['stone-long']={title:'Long stone',durationSeconds:7200,source:{type:'youtube',videoId:'ZZZZZZZZZZZ'},category:'Stone Simulator'};
 c.videos['stone-medium']={title:'Medium stone',durationSeconds:3500,source:{type:'youtube',videoId:'YYYYYYYYYYY'},category:'Stone Simulator'};
 const members=[id,'stone-medium','stone-long'];
 assert.equal(chooseStoneExcerpt(c,members,3600,new Map(),999).video,'stone-long');
 const long=chooseStoneExcerpt(c,members,1200,new Map([[id,2000],['stone-medium',1000]]),999);
 assert.equal(long.video,'stone-long','least recently aired fitting video wins');
 assert.ok(long.offsetSeconds>=0&&long.offsetSeconds<=7200-1200-3);
 assert.deepEqual(long,chooseStoneExcerpt(c,members,1200,new Map([[id,2000],['stone-medium',1000]]),999));
 const other=chooseStoneExcerpt(c,members,1200,new Map([[id,2000],['stone-medium',1000]]),1999);
 assert.notEqual(other.offsetSeconds,long.offsetSeconds,'different broadcasts select different excerpts');
 assert.equal(chooseStoneExcerpt(c,members,8000,new Map(),999),null);
});

test('new long Stone Simulator recording covers long gaps with varied safe excerpts',()=>{
 const old='stone-xo3FZ0Fn68k',id='stone-FK_pxbFJyIQ';
 const video=catalog.videos[id];
 assert.equal(video.durationSeconds,10149);
 assert.equal(video.episode,2);
 const gapSeconds=2000;
 const examples=[];
 for(let i=0;i<8;i++){
   const selected=chooseStoneExcerpt(catalog,[old,id],gapSeconds,new Map(),1000+i*60000);
   assert.equal(selected.video,id,'the short stone must not be chosen for a long gap');
   assert.ok(selected.offsetSeconds>=0);
   assert.ok(selected.offsetSeconds+gapSeconds<=video.durationSeconds-3);
   assert.deepEqual(selected,chooseStoneExcerpt(catalog,[old,id],gapSeconds,new Map(),1000+i*60000));
   examples.push(selected.offsetSeconds);
 }
 assert.ok(new Set(examples).size>1,'long stone should use varied starting positions');
 assert.equal(chooseStoneExcerpt(catalog,[old,id],12000,new Map(),1000),null);
});

test('Earth BBC airs in episode order',()=>{
 const shows=validate(catalog,schedule,rotationNow).programs.filter(p=>p.auto&&p.rotationGroup==='earth').slice(0,5);
 assert.deepEqual(shows.map(p=>catalog.videos[p.video].episode),[1,2,3,4,5]);
});

test('one-off documentaries are all shown before the first one repeats',()=>{
 const shows=validate(catalog,schedule,rotationNow).programs.filter(p=>p.auto&&p.rotationGroup==='documentaries');
 const firstRepeat=shows.findIndex((p,i)=>shows.slice(0,i).some(x=>x.video===p.video));
 assert.ok(firstRepeat>=18);
 assert.equal(new Set(shows.slice(0,18).map(p=>p.video)).size,18);
});

test('new material is marked premiere only on first airing',()=>{
 const shows=validate(catalog,schedule,rotationNow).programs.filter(p=>p.auto);
 assert.equal(shows.find(p=>p.video==='bbc-black-death').premiere,true);
 assert.equal(shows.find(p=>p.video==='earth-bbc-01').premiere,true);
 assert.equal(shows.find(p=>p.video==='civilisation-08').premiere,undefined);
 const second=shows.filter(p=>p.video==='earth-bbc-01')[1];assert.ok(second);assert.equal(second.premiere,undefined);
});

test('repeat protection applies to documentaries while webcam fillers rotate freely',()=>{
 const shows=validate(catalog,schedule,rotationNow).programs.filter(p=>p.auto&&!p.filler),last=new Map();
 for(const p of shows){
   if(last.has(p.video))assert.ok(p.startMs-last.get(p.video)>=8*3600000,`${p.video} repeated too soon`);
   last.set(p.video,p.startMs);
 }
 const cams=validate(catalog,schedule,rotationNow).programs.filter(p=>p.filler&&p.rotationGroup==='webcams').slice(0,5).map(p=>p.video);
 assert.equal(new Set(cams).size,5);
});

test('rotation helper is deterministic for the same instant',()=>{
 const explicit=validate(catalog,{...schedule,rotation:{...schedule.rotation,enabled:false}},rotationNow).programs;
 assert.deepEqual(generateRotation(catalog,schedule,explicit,rotationNow),generateRotation(catalog,schedule,explicit,rotationNow));
});

test('flags the pre-existing episode order issue without rewriting history',()=>{
 const list=warnings(catalog,schedule,rotationNow);assert.ok(list.some(p=>p.message.includes('9 → 11')));assert.ok(list.some(p=>p.message.includes('11 → 10')));
});

test('clock follows the browser clock and ignores server time offsets',()=>{
 const c=new BroadcastClock(),before=Date.now();const response={headers:new Headers({date:'Tue, 06 Oct 2026 18:30:00 GMT',age:'120'})};c.sync(response,100);const now=c.now();assert.ok(now>=before&&now<=Date.now()+5);assert.equal(c.synced,false);
});
