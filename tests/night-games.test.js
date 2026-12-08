import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fitsNight,validate } from '../assets/schedule.js';
const t=s=>Date.parse('2026-12-'+s+'+03:00');
const game={category:'Игровые истории'};
test('night window includes midnight and exact 08:00 end, rejects daytime and overlap',()=>{
 assert(fitsNight(game,t('08T23:00:00'),t('09T08:00:00')));
 assert(fitsNight(game,t('09T07:00:00'),t('09T08:00:00')));
 assert(!fitsNight(game,t('08T22:00:00'),t('08T23:00:00')));
 assert(!fitsNight(game,t('09T07:00:00'),t('09T08:00:01')));
 assert(!fitsNight({category:'Stone Simulator'},t('09T08:00:00'),t('09T08:15:00')));
});
test('all future games including intermissions fit night window over a week',()=>{
 const read=p=>JSON.parse(fs.readFileSync(new URL('../data/'+p,import.meta.url)));
 const c=read('videos.json'),s=read('schedule.json'),f=read('fixed-schedule.json');
 const now=Date.now();
 const future=validate(c,s,now,f).programs.filter(p=>p.startMs>now);
 assert(future.some(p=>c.videos[p.video].category==='Игровые истории'));
 assert(future.every(p=>fitsNight(c.videos[p.video],p.startMs,p.endMs)));
 assert(future.filter(p=>p.premiere).every(p=>p.start.slice(11,16)==='20:00'));
});
