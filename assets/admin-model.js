import {clone, validate, isOnAir, safeURL} from './schedule.js?v=0.5.7';

const yt=/^[A-Za-z0-9_-]{11}$/;
export function sourceFromUrl(raw){
  const url=new URL(raw.trim());
  if(url.protocol!=='https:'||url.username||url.password||url.port)throw Error('Нужна безопасная HTTPS-ссылка.');
  if(['youtube.com','www.youtube.com','m.youtube.com','youtu.be'].includes(url.hostname)){
    const id=url.hostname==='youtu.be'?url.pathname.slice(1):url.pathname==='/watch'?url.searchParams.get('v'):/^\/(live|shorts|embed)\//.test(url.pathname)?url.pathname.split('/')[2]:null;
    if(!yt.test(id||''))throw Error('Укажите ссылку на отдельное видео YouTube.');
    return {type:'youtube',videoId:id};
  }
  if(!safeURL(url.href))throw Error('Некорректная ссылка.');
  return {type:'file',url:url.href};
}
export function sourceUrl(v){
  return v.source.type==='youtube'?'https://www.youtube.com/watch?v='+v.source.videoId:v.source.url;
}
export const statusOf=v=>v.status||'active';
const textFields=['title','author','series','category','country','year','summary'];
const sourceKey=s=>s.type==='youtube'?'youtube:'+s.videoId:'file:'+s.url;
export function saveVideo(catalog,id,fields){
  const c=clone(catalog),old=id?c.videos[id]:null;
  if(id&&!old)throw Error('Видео не найдено.');
  if(old&&statusOf(old)==='deleted')throw Error('Удалённая запись неизменяема.');
  const v={...old};
  for(const field of textFields){
    const value=String(fields[field]??'').trim();
    if(value)v[field]=value;else delete v[field];
  }
  if(!v.title||!v.category)throw Error('Введите название и категорию.');
  v.durationSeconds=Number(fields.durationSeconds);
  if(!Number.isSafeInteger(v.durationSeconds)||v.durationSeconds<1||v.durationSeconds>86400)throw Error('Длительность: целое число секунд от 1 до 86400.');
  const episode=String(fields.episode??'').trim();
  if(episode){
    v.episode=Number(episode);
    if(!v.series||!Number.isSafeInteger(v.episode)||v.episode<1)throw Error('Для номера серии укажите цикл и положительное целое число.');
  }else delete v.episode;
  if(old){
    // Keep a source identity stable for historic schedules and running players.
    if(v.durationSeconds!==old.durationSeconds&&old.live)throw Error('Длительность прямой трансляции не меняется.');
    if((v.category==='Веб-камеры')!==!!old.live)throw Error('Тип источника (прямой эфир или запись) неизменяем. Добавьте отдельное видео.');
  }else{
    v.source=sourceFromUrl(fields.url);
    if(v.category==='Веб-камеры'){v.live=true;v.durationSeconds=86400;}
    if(Object.values(c.videos).some(x=>sourceKey(x.source)===sourceKey(v.source)))throw Error('Этот источник уже есть в каталоге, в том числе среди снятых или удалённых.');
    id=v.source.type==='youtube'?'yt-'+v.source.videoId:'file-'+crypto.randomUUID();
    if(Object.hasOwn(c.videos,id))throw Error('Такой идентификатор уже занят.');
  }
  c.videos[id]=v;
  return {catalog:c,id};
}
export function setStatus(catalog,id,status){
  const c=clone(catalog),v=c.videos[id];
  if(!v||!['active','paused','deleted'].includes(status))throw Error('Некорректная запись или статус.');
  if(statusOf(v)==='deleted')throw Error('Запись уже удалена.');
  if(status==='active')delete v.status;else v.status=status;
  return c;
}
export function checkDraft(draft,base,schedule,fixed,now=Date.now()){
  const c=clone(draft);c.version=base.version+1;
  // A currently running broadcast is not shortened or replaced.
  const current=validate(base,schedule,now,fixed).programs.find(p=>p.startMs<=now&&now<p.endMs);
  if(current){
    const prev=base.videos[current.video],next=c.videos[current.video];
    if(!next||JSON.stringify(prev.source)!==JSON.stringify(next.source)||prev.durationSeconds!==next.durationSeconds||prev.live!==next.live)
      throw Error('Нельзя менять источник или длительность текущего показа. Дождитесь окончания.');
  }
  const result=validate(c,schedule,now,fixed);
  const r=schedule.rotation;
  const groups=[...(r.groups||[]),r.filler,r.stone].filter(Boolean);
  for(const [id,v] of Object.entries(c.videos)){
    if(!isOnAir(v))continue;
    if(!groups.some(g=>g.type==='series'?v.series===g.value:g.type==='category'?v.category===g.value:(g.videos||[]).includes(id)))throw Error('Видео «'+v.title+'» не входит ни в одну группу вещания. Выберите существующую категорию или цикл.');
  }
  return {catalog:c,programs:result.programs};
}
