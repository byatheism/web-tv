import {saveVideo,setStatus,checkDraft,statusOf,sourceUrl} from './admin-model.js?v=1';
import {clone} from './schedule.js?v=0.5.7';
import {parseYouTubeUrl} from '../scripts/video-admin.js';
const $=id=>document.getElementById(id);
const repo='https://api.github.com/repos/byatheism/web-tv';
const labels={active:'В ротации',paused:'Снято временно',deleted:'Удалено'};
let token='',base=null,draft=null,schedule=null,fixed=null,sha='',editing=null,busy=false;
const categories=['Документальные фильмы','История искусства','История и путешествия','Природа и наука','Игровые истории','Веб-камеры','Stone Simulator'];
const el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!=null)n.textContent=txt;return n;};
function notice(msg,type='info'){$('message').textContent=msg;$('message').dataset.type=type;}
function changes(){return base&&draft?Object.keys(draft.videos).filter(id=>JSON.stringify(draft.videos[id])!==JSON.stringify(base.videos[id])).length:0;}
function duration(s){return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(x=>String(x).padStart(2,'0')).join(':');}
function option(select,value,label){const o=el('option','',label);o.value=value;select.append(o);}
function refreshChoices(){
 const picker=$('category'),prev=picker.value;picker.replaceChildren();option(picker,'','Все категории');
 const cats=[...new Set([...categories,...Object.values(draft?.videos||{}).map(v=>v.category).filter(Boolean)])].sort((a,b)=>a.localeCompare(b,'ru'));
 for(const c of cats)option(picker,c,c);picker.value=prev;
 const selector=$('video-form').elements.category;selector.replaceChildren();for(const c of cats)option(selector,c,c);
 const list=$('series-list');list.replaceChildren();for(const s of [...new Set(Object.values(draft?.videos||{}).map(v=>v.series).filter(Boolean))].sort())option(list,s,s);
}
function action(text,fn,cls=''){const b=el('button',cls,text);b.disabled=!token||busy;b.addEventListener('click',fn);return b;}
function render(){
 const entries=Object.entries(draft?.videos||{}),active=entries.filter(([,v])=>statusOf(v)==='active').length,paused=entries.filter(([,v])=>statusOf(v)==='paused').length;
 $('active-count').textContent=active;$('paused-count').textContent=paused;$('deleted-count').textContent=entries.length-active-paused;$('catalog-version').textContent=base?.version??'—';
 const q=$('search').value.toLowerCase().trim(),cat=$('category').value,st=$('status').value;
 const results=entries.filter(([id,v])=>(!q||[v.title,v.series,v.author,v.category,id].join(' ').toLowerCase().includes(q))&&(!cat||v.category===cat)&&(st==='all'||(st==='working'?statusOf(v)!=='deleted':statusOf(v)===st)));
 switch($('sort').value){
 case 'title':results.sort((a,b)=>a[1].title.localeCompare(b[1].title,'ru'));break;
 case 'series':results.sort((a,b)=>(a[1].series||a[1].title).localeCompare(b[1].series||b[1].title,'ru')||(a[1].episode||0)-(b[1].episode||0));break;
 case 'duration':results.sort((a,b)=>b[1].durationSeconds-a[1].durationSeconds);break;
 default:results.reverse();
 }
 $('result-count').textContent='Показано '+results.length+' из '+entries.length;
 $('empty').hidden=results.length>0;
 const rows=$('rows');rows.replaceChildren();
 for(const [id,v] of results){
   const tr=el('tr'),videoCell=el('td'),wrap=el('div','video');
   if(v.source.type==='youtube'){const img=el('img','thumb');img.src='https://i.ytimg.com/vi/'+v.source.videoId+'/mqdefault.jpg';img.alt='';img.loading='lazy';wrap.append(img);}
   const name=el('div');const a=el('a','name',v.title);a.href=sourceUrl(v);a.target='_blank';a.rel='noopener noreferrer';name.append(a,el('div','sub',v.author||id));wrap.append(name);videoCell.append(wrap);tr.append(videoCell);
   const cc=el('td','',v.category||'—');if(v.series)cc.append(el('div','sub',v.series+(v.episode?' · '+v.episode:'')));tr.append(cc,el('td','',v.live?'Прямой эфир':duration(v.durationSeconds)));
   const state=el('td');state.append(el('span','tag '+statusOf(v),labels[statusOf(v)]));if(base&&JSON.stringify(base.videos[id])!==JSON.stringify(v))state.append(el('div','sub','Черновик'));tr.append(state);
   const control=el('td'),actions=el('div','actions');
   if(statusOf(v)!=='deleted'){
     actions.append(action('Править',()=>edit(id)),action(statusOf(v)==='active'?'Снять':'Вернуть',()=>updateStatus(id,statusOf(v)==='active'?'paused':'active')),action('Удалить',()=>updateStatus(id,'deleted'),'danger'));
   }else actions.append(el('span','sub','История сохранена'));
   control.append(actions);tr.append(control);rows.append(tr);
 }
 const n=changes();$('savebar').hidden=!n;$('dirty-count').textContent='Изменено записей: '+n;$('publish').disabled=!token||busy;$('discard').disabled=busy;$('add').disabled=!token||busy||!draft;$('import').disabled=!token||busy||!!n;$('reload').disabled=busy;
 $('connect').hidden=!!token;$('connect').disabled=busy;$('disconnect').hidden=!token;$('disconnect').disabled=busy;
 $('auth-desc').textContent=token?'GitHub подключён. Изменения будут опубликованы только после подтверждения.':'Каталог доступен без входа. Для публикации изменений подключите GitHub.';
}
for(const id of ['search','category','status','sort'])$(id).addEventListener(id==='search'?'input':'change',render);
function setData(c,s,f,blob=''){base=c;draft=clone(c);schedule=s;fixed=f;sha=blob;refreshChoices();render();}
async function localData(){const fetchJSON=async name=>{const r=await fetch('./data/'+name+'?t='+Date.now(),{cache:'no-store'});if(!r.ok)throw Error('Не удалось загрузить '+name);return r.json();};return Promise.all(['videos.json','schedule.json','fixed-schedule.json'].map(fetchJSON));}
async function api(path,options={},key=token){
 const r=await fetch(repo+path,{...options,headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+key,'X-GitHub-Api-Version':'2022-11-28',...(options.headers||{})},redirect:'error',cache:'no-store'});
 if(!r.ok){if(r.status===401)throw Error('Токен недействителен или истёк.');if(r.status===403||r.status===404)throw Error('GitHub отказал в доступе. Проверьте разрешения токена для web-tv.');if(r.status===409||r.status===422)throw Error('Конфликт записи GitHub. Обновите каталог и повторите изменения.');throw Error('GitHub: HTTP '+r.status);}
 return r.status===204?null:r.json();
}
function decode(s){return new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g,'')),c=>c.charCodeAt(0)));}
function encode(s){const bytes=new TextEncoder().encode(s);let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(binary);}
async function remote(key=token){
 // Read all files from one branch revision to avoid mixing old and new versions.
 const branch=await api('/branches/main',{},key),ref=branch.commit.sha;
 const file=async name=>{const x=await api('/contents/data/'+name+'?ref='+ref,{},key);return {json:JSON.parse(decode(x.content)),sha:x.sha};};
 return Promise.all([file('videos.json'),file('schedule.json'),api('/contents/data/fixed-schedule.json?ref='+ref,{headers:{Accept:'application/vnd.github.raw+json'}},key).then(json=>({json}))]);
}
async function load(){
 busy=true;render();
 try{
   if(token){const [c,s,f]=await remote();setData(c.json,s.json,f.json,c.sha);}
   else{const [c,s,f]=await localData();setData(c,s,f);}
   notice('Каталог загружен. '+(token?'Можно редактировать записи.':'Подключите GitHub для изменений.'),'success');
 }catch(e){notice(e.message,'error');}finally{busy=false;render();}
}
$('reload').addEventListener('click',()=>{if(!changes()||confirm('Отменить несохранённые изменения и обновить каталог?'))load();});
$('connect').addEventListener('click',()=>$('login').showModal());
$('login-form').addEventListener('submit',async e=>{
 e.preventDefault();const key=$('token').value.trim();$('token').value='';$('login').close();busy=true;render();
 try{const [c,s,f]=await remote(key);token=key;setData(c.json,s.json,f.json,c.sha);notice('Подключение установлено. Изменения сохраняются в черновике до публикации.','success');}
 catch(err){token='';notice(err.message,'error');}finally{busy=false;render();}
});
$('disconnect').addEventListener('click',()=>{if(changes()&&!confirm('Отменить черновик и отключиться?'))return;token='';sha='';load();});
for(const b of document.querySelectorAll('[data-close]'))b.addEventListener('click',()=>$(b.dataset.close).close());
function edit(id=null){
 if(!token||busy)return;editing=id;const f=$('video-form'),v=id?draft.videos[id]:null;f.reset();$('editor-title').textContent=id?'Редактировать видео':'Добавить видео';$('editor-error').textContent='';
 for(const name of ['title','category','durationSeconds','series','episode','author','country','year','summary'])f.elements[name].value=v?.[name]??(name==='category'?categories[0]:'');
 f.elements.url.value=v?sourceUrl(v):'';f.elements.url.readOnly=!!id;
 $('editor-note').textContent=id?'Источник существующей записи неизменяем для сохранения истории. Для замены добавьте новое видео.':'Для видеозаписи укажите фактическую длительность в секундах. Для автоматического получения метаданных используйте импорт GitHub.';
 if(v?.live)f.elements.durationSeconds.readOnly=true;else f.elements.durationSeconds.readOnly=false;
 $('editor').showModal();
}
$('add').addEventListener('click',()=>edit());
$('video-form').elements.category.addEventListener('change',()=>{const f=$('video-form');if(f.elements.category.value==='Веб-камеры'&&!editing)f.elements.durationSeconds.value=86400;});
$('video-form').addEventListener('submit',e=>{
 e.preventDefault();try{const {catalog}=saveVideo(draft,editing,Object.fromEntries(new FormData(e.target)));draft=catalog;refreshChoices();render();$('editor').close();notice('Запись изменена в черновике. Для эфира нажмите «Опубликовать изменения».');}catch(err){$('editor-error').textContent=err.message;}
});
function updateStatus(id,status){
 if(status==='deleted'&&!confirm('Удалить «'+draft.videos[id].title+'» из рабочей видеотеки? История показов останется, вернуть запись через панель нельзя.'))return;
 try{draft=setStatus(draft,id,status);render();notice(status==='active'?'Видео возвращено в черновике.':'Видео исключено из будущей ротации в черновике.');}catch(err){notice(err.message,'error');}
}
$('discard').addEventListener('click',()=>{if(confirm('Отменить все изменения черновика?')){draft=clone(base);refreshChoices();render();notice('Черновик отменён.');}});
$('publish').addEventListener('click',async()=>{
 if(!token||busy||!changes())return;
 if(!confirm('Опубликовать '+changes()+' изменённых записей в эфир? Сетка будущих передач будет перестроена.'))return;
 busy=true;render();
 try{
   const [c,s,f]=await remote();
   if(c.sha!==sha)throw Error('Каталог изменился на GitHub. Черновик сохранён в этой вкладке; обновите каталог и повторите правки.');
   const result=checkDraft(draft,c.json,s.json,f.json);
   const data=await api('/contents/data/videos.json',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:'DOC TV: update broadcast catalogue via admin',content:encode(JSON.stringify(result.catalog,null,2)+'\n'),sha:c.sha,branch:'main'})});
   setData(result.catalog,s.json,f.json,data.content.sha);
   notice('Изменения опубликованы в GitHub. После обновления GitHub Pages и пересборки сетки они появятся в эфире.','success');
 }catch(err){notice(err.message,'error');}finally{busy=false;render();}
});
$('import').addEventListener('click',()=>{$('import-form').reset();$('import-error').textContent='';$('importer').showModal();});
$('import-form').addEventListener('submit',async e=>{
 e.preventDefault();const inputs=Object.fromEntries(new FormData(e.target));$('import-error').textContent='';
 try{
   inputs.source=parseYouTubeUrl(inputs.source,inputs.kind).url;
   if(inputs.kind==='playlist'&&inputs.media_type==='game'&&!inputs.series.trim())throw Error('Для игрового плейлиста укажите название цикла.');
   if(inputs.kind==='playlist'&&inputs.media_type==='webcam')throw Error('Веб-камеры импортируются по одной.');
   if(inputs.kind==='playlist'&&inputs.episode)throw Error('Для плейлиста номера серий назначаются автоматически.');
   if(!confirm('Запустить импорт в GitHub Actions? Эфир изменится только после слияния предложения.'))return;
   busy=true;render();e.target.querySelector('[type=submit]').disabled=true;
   await api('/actions/workflows/add-video.yml/dispatches',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ref:'main',inputs})});
   $('importer').close();notice('Импорт запущен. Откройте ссылку «Импорт через GitHub» над каталогом, проверьте результат и Pull Request. После слияния обновите каталог.','success');
 }catch(err){$('import-error').textContent=err.message;}finally{busy=false;render();e.target.querySelector('[type=submit]').disabled=false;}
});
window.addEventListener('beforeunload',e=>{if(changes()){e.preventDefault();e.returnValue='';}});
load();
