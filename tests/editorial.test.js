import test from 'node:test';
import assert from 'node:assert/strict';
import {validate} from '../assets/schedule.js';

const t=s=>Date.parse('2026-12-'+s+'+03:00');
const v=(title,durationSeconds=1800,live=false)=>({title,durationSeconds,live,source:{type:'file',url:'https://example.test/a.mp4'}});
const catalog={version:1,videos:{a:v('A',7200),b:v('B'),c:v('C'),d:v('D'),e:v('E'),cam:v('Cam',86400,true)}};
const start='2026-12-06T09:00:00+03:00';
const rotation={enabled:true,anchor:start,slotMinutes:60,horizonHours:168,minRepeatHours:1,groups:[{type:'ids',id:'g1',videos:['a','c','e']},{type:'ids',id:'g2',videos:['b','d']}],filler:{type:'ids',id:'cam',videos:['cam']}};
const past=[
  {id:'a-hist',video:'a',start:'2026-12-06T09:00:00+03:00',end:'2026-12-06T11:00:00+03:00'},
  {id:'b-hist',video:'b',start:'2026-12-06T11:00:00+03:00',end:'2026-12-06T11:30:00+03:00'}
];
const original={version:1,catalogVersion:1,programs:past,rotation};
const editorial=(slots=[])=>({...original,version:2,editorial:{version:1,slots}});
const pin=(hh,video,premiere=false)=>({start:'2026-12-'+hh+':00+03:00',video,premiere});
const now=t('06T18:00:00');

test('legacy programme is unchanged until editorial mode is enabled',()=>{
  const {programs}=validate(catalog,original,now);
  assert(programs.find(p=>p.premiere&&p.startMs<t('06T20:00:00')));
});
test('new videos premiere one per evening, at 20:00 Minsk, without earlier repeats',()=>{
  const {programs}=validate(catalog,editorial(),now);
  assert.deepEqual(programs.filter(p=>p.premiere).map(p=>[p.video,p.startMs]),[['c',t('06T20:00:00')],['d',t('07T20:00:00')],['e',t('08T20:00:00')]]);
  for(const id of ['c','d','e']) assert.equal(programs.find(p=>p.video===id).premiere,true);
  for(let i=1;i<programs.length;i++) assert(programs[i-1].endMs<=programs[i].startMs);
});
test('move a premiere to a chosen evening by pinning; other premieres queue at 20:00',()=>{
  const {programs}=validate(catalog,editorial([pin('07T20:00','c',true),pin('06T20:00','d',true)]),now);
  assert.deepEqual(programs.filter(p=>p.premiere).map(p=>[p.video,p.startMs,p.manual||false]),[['d',t('06T20:00:00'),true],['c',t('07T20:00:00'),true],['e',t('08T20:00:00'),false]]);
});
test('manual film replaces a time slot; preceding two-hour film cannot cross it',()=>{
  const {programs}=validate(catalog,editorial([pin('06T19:00','b')]),now);
  const p=programs.find(p=>p.startMs===t('06T19:00:00'));
  assert.equal(p.video,'b');assert.equal(p.manual,true);
  assert.equal(programs.find(p=>p.startMs===t('06T20:00:00')).premiere,true);
});
test('reject off-hour premieres, duplicate slots, previously shown premiere, and inactive choices',()=>{
  assert.throws(()=>validate(catalog,editorial([pin('06T19:00','c',true)]),now),/ручной слот/);
  assert.throws(()=>validate(catalog,editorial([pin('06T20:00','c',true),pin('06T20:00','d',true)]),now),/ручной слот/);
  assert.throws(()=>validate(catalog,editorial([pin('06T20:00','a',true)]),now),/историей/);
  assert.throws(()=>validate(catalog,editorial([pin('06T20:00','cam',true)]),now),/активный фильм/);
});
test('switch reschedules future freeze but does not touch the live show',()=>{
  const frozen=validate(catalog,original,now).programs.filter(p=>p.auto).map(({startMs,endMs,...p})=>p);
  const fixed={catalogVersion:1,scheduleVersion:1,catalogIds:Object.keys(catalog.videos).sort(),programs:frozen};
  const later=t('06T18:05:00');
  const current=validate(catalog,original,later,fixed).programs.find(p=>p.startMs<=later&&p.endMs>later);
  const next=validate(catalog,editorial(),later,fixed).programs;
  assert.deepEqual(next.find(p=>p.startMs<=later&&p.endMs>later),current);
  assert(next.filter(p=>p.premiere&&p.startMs>later).every(p=>p.start.slice(11,16)==='20:00'));
});
test('published manual slots survive rolling freeze and next evening is still scheduled',()=>{
  const schedule=editorial([pin('06T20:00','d',true),pin('07T20:00','c',true)]);
  const frozen=validate(catalog,schedule,now).programs.filter(p=>p.auto&&p.startMs<t('08T00:00:00')).map(({startMs,endMs,...p})=>p);
  const fixed={catalogVersion:1,scheduleVersion:2,catalogIds:Object.keys(catalog.videos).sort(),programs:frozen};
  const future=validate(catalog,schedule,t('06T18:05:00'),fixed).programs;
  assert.equal(future.find(p=>p.video==='c').startMs,t('07T20:00:00'));
  assert.equal(future.find(p=>p.video==='e').startMs,t('08T20:00:00'));
});
