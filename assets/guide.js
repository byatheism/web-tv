import {$,el,time} from './common.js?v=0.6.6';

const dayMs=86400000, minskOffset=3*3600000;
const dayName=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Minsk',weekday:'long',day:'numeric',month:'long'});
export const minskDay=ms=>Math.floor((ms+minskOffset)/dayMs);
export const viewerShows=programs=>programs.filter(p=>!p.filler);
export const dayShows=(programs,day)=>viewerShows(programs).filter(p=>minskDay(p.startMs)===day);
export const upcomingShows=(programs,now,count=4)=>viewerShows(programs).filter(p=>p.startMs>now).slice(0,count);
const dateLabel=ms=>{const s=dayName.format(ms);return s.charAt(0).toUpperCase()+s.slice(1);};

function fillList(host,shows,active,next,video,section){
  const key=JSON.stringify(shows.map(p=>[p.id,p.startMs,p===active,p===next,!!p.premiere,video(p).title]));
  if(host.dataset.key===key)return;
  host.dataset.key=key;
  host.replaceChildren();
  if(!shows.length){host.append(el('li','На этот день передачи не назначены.','list-empty'));return;}
  for(const p of shows){
    const v=video(p), current=p===active, following=p===next;
    const li=el('li',undefined,'guide-row'+(current?' guide-current':''));
    if(current)li.setAttribute('aria-current','true');
    const t=el('time',time.format(p.startMs));
    t.dateTime=new Date(p.startMs).toISOString();
    if(minskDay(p.startMs)!==section)t.append(el('small',new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Minsk',day:'numeric',month:'short'}).format(p.startMs)));
    const desc=el('div'), label=el('div',undefined,'guide-label');
    desc.append(el('strong',v.title));
    if(current||following)label.append(el('span',current?'Сейчас':'Следующая передача'));
    if(p.premiere)label.append(el('span','Премьера','guide-premiere'));
    if(!label.childElementCount)label.append(el('span',v.series||p.theme||v.category||'Документальный фильм'));
    desc.append(label);
    li.append(t,desc); host.append(li);
  }
}

export function createViewerGuide(){
  const details=$('programme'),toggle=$('guide-toggle');
  let chosen=null,last=null;
  function paint(programme,now,active){
    if(!programme.raw)return;
    const today=minskDay(now), max=Math.max(today,minskDay(programme.programs.at(-1)?.startMs??now));
    const selected=Math.max(today,Math.min(chosen??today,max));
    const current=active?.filler?null:active;
    const next=upcomingShows(programme.programs,now);
    $('guide-date').textContent=dateLabel(now);
    fillList($('schedule'),(current?[current,...next.slice(0,3)]:next),current,next[0],p=>programme.video(p),today);
    if(!details.open)return;
    $('programme-date').textContent=dateLabel(selected*dayMs);
    $('programme-prev').disabled=selected<=today;
    $('programme-next').disabled=selected>=max;
    $('programme-today').disabled=selected===today;
    fillList($('day-schedule'),dayShows(programme.programs,selected),current,next[0],p=>programme.video(p),selected);
  }
  function show(programme,now,active){last=[programme,now,active];paint(...last);}
  function shift(step){if(!last)return;chosen=Math.max(minskDay(last[1]),chosen??minskDay(last[1]))+step;paint(...last);}
  $('programme-prev').onclick=()=>shift(-1);
  $('programme-next').onclick=()=>shift(1);
  $('programme-today').onclick=()=>{chosen=null;if(last)paint(...last);};
  toggle.onclick=()=>{details.open=!details.open;};
  details.addEventListener('toggle',()=>{
    toggle.setAttribute('aria-expanded',String(details.open));
    if(last)paint(...last);
  });
  for(const a of document.querySelectorAll('[data-open-guide]'))a.addEventListener('click',()=>{details.open=true;});
  if(location.hash==='#programme')details.open=true;
  return {show};
}
