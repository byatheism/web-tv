import {$,el,time} from './common.js?v=0.7.1';

const dayMs=86400000, minskOffset=3*3600000, hourMs=3600000;
const dayName=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Minsk',weekday:'long',day:'numeric',month:'long'});
export const minskDay=ms=>Math.floor((ms+minskOffset)/dayMs);
export const viewerShows=programs=>programs.filter(p=>!p.filler);
export const dayShows=(programs,day)=>viewerShows(programs).filter(p=>minskDay(p.startMs)===day);
export const upcomingShows=(programs,now,count=4)=>viewerShows(programs).filter(p=>p.startMs>now).slice(0,count);
const dateLabel=ms=>{const s=dayName.format(ms);return s.charAt(0).toUpperCase()+s.slice(1);};

function fillList(host,shows,active,video,section){
  const key=JSON.stringify(shows.map(p=>[p.id,p.startMs,p.endMs,p===active,!!p.premiere,video(p).title]));
  if(host.dataset.key===key)return;
  host.dataset.key=key;
  host.replaceChildren();
  if(!shows.length){host.append(el('li','На этот день передачи не назначены.','list-empty'));return;}
  for(const p of shows){
    const v=video(p), current=p===active;
    const li=el('li',undefined,'guide-row'+(current?' guide-current':''));
    if(current)li.setAttribute('aria-current','true');
    const t=el('time',time.format(p.startMs));
    t.dateTime=new Date(p.startMs).toISOString();
    if(minskDay(p.startMs)!==section)t.append(el('small',new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Minsk',day:'numeric',month:'short'}).format(p.startMs)));
    const desc=el('div'), label=el('div',undefined,'guide-label');
    desc.append(el('strong',v.title));
    if(current)label.append(el('span','Сейчас'));
    if(p.premiere)label.append(el('span','Премьера','guide-premiere'));
    if(!label.childElementCount)label.append(el('span',v.series||p.theme||v.category||'Документальный фильм'));
    desc.append(label);
    li.append(t,desc); host.append(li);
  }
}

// The compact guide and the timeline share the same rows; only their layout changes.
function createTimeline(host){
  const scroll=$('timeline-scroll'), short=host.closest('.guide'), axis=$('timeline-axis'), rail=$('timeline-rail');
  let rangeKey='', layoutKey='';
  return (shows,now)=>{
    const start=Math.floor((shows[0]?.startMs??now)/hourMs)*hourMs;
    const end=Math.ceil((shows.at(-1)?.endMs??now)/hourMs)*hourMs;
    const span=end-start;
    const valid=shows.length>0&&span>=hourMs&&span<=12*hourMs;
    const range=valid?start+':'+end:'';
    const layout=valid?range+':'+host.dataset.key:'';
    if(layout!==layoutKey){
      rail.replaceChildren();
      if(valid){
        scroll.style.setProperty('--timeline-min',Math.min(880,shows.length*208)+'px');
        axis.style.setProperty('--hour-width',100*hourMs/span+'%');
        for(const p of shows){
          const segment=el('span',undefined,'timeline-segment'+(p.startMs<=now&&now<p.endMs?' is-current':''));
          segment.style.setProperty('--from',100*(p.startMs-start)/span+'%');
          segment.style.setProperty('--length',100*(p.endMs-p.startMs)/span+'%');
          rail.append(segment);
        }
      }
      layoutKey=layout;
    }
    if(range!==rangeKey){
      axis.replaceChildren();
      if(valid)for(let t=start;t<end;t+=hourMs)axis.append(el('span',time.format(t)));
      short.dataset.hasTimeline=String(valid);
      rangeKey=range;
      short.dispatchEvent(new Event('doc-tv:timeline-layout'));
    }
    if(!valid)return;
    const marker=now>=start&&now<end;
    const value=marker?((now-start)/span*100).toFixed(2)+'%':'-5%';
    if(axis.style.getPropertyValue('--marker')!==value)axis.style.setProperty('--marker',value);
  };
}

export function createViewerGuide(){
  const details=$('programme'),toggle=$('guide-toggle'),short=$('schedule');
  const paintTimeline=createTimeline(short);
  let chosen=null,last=null;
  function paint(programme,now,active){
    if(!programme.raw)return;
    const today=minskDay(now), max=Math.max(today,minskDay(programme.programs.at(-1)?.startMs??now));
    const selected=Math.max(today,Math.min(chosen??today,max));
    const current=active?.filler?null:active;
    const next=upcomingShows(programme.programs,now);
    $('guide-date').textContent=dateLabel(now);
    const shortShows=current?[current,...next.slice(0,3)]:next;
    fillList(short,shortShows,current,p=>programme.video(p),today);
    paintTimeline(shortShows,now);
    if(!details.open)return;
    $('programme-date').textContent=dateLabel(selected*dayMs);
    $('programme-prev').disabled=selected<=today;
    $('programme-next').disabled=selected>=max;
    $('programme-today').disabled=selected===today;
    fillList($('day-schedule'),dayShows(programme.programs,selected),current,p=>programme.video(p),selected);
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
