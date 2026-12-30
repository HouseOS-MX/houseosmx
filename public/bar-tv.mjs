import {country,continentStandings} from './world-at-the-bar-game.mjs';
import {todayStanding} from './world-at-the-bar-history.mjs';
import {closingCountdown} from './world-at-the-bar-shared.mjs';
const $=id=>document.getElementById(id);
const main=document.querySelector('main'),form=document.querySelector('form');
const make=(tag,cls='',text='')=>{const el=document.createElement(tag);el.className=cls;el.textContent=text;return el};
const name=code=>country(code)?.name||code;
let source,retry,anchor,lastSeen=0,revision=-1,rows=[],page=0,history=[],hideTimer;
function screen(mode){
 main.hidden=mode!=='show';$('loading').hidden=mode!=='loading';$('pair').hidden=mode!=='pair';
}
function fit(){
 for(const el of document.querySelectorAll('.tile b,.tile strong,.row strong,#leader')){
  el.style.fontSize='';
  let size=parseFloat(getComputedStyle(el).fontSize);
  const max=el.parentElement.clientWidth-(el.matches('.tile b')?innerWidth*.09:el.matches('.tile strong')?innerWidth*.03:el.matches('.row strong')?el.nextElementSibling.offsetWidth+10:innerWidth*.02);
  const range=document.createRange();range.selectNodeContents(el);
  while(range.getBoundingClientRect().width>max&&size>innerWidth*.85/100){size-=1;el.style.fontSize=size+'px';}
 }
}
function draw(){
 const parts=rows.slice(page*12,page*12+12);
 if(!parts.length){const empty=make('div','','Waiting for the first entry');empty.id='empty';$('grid').replaceChildren(empty);return;}
 $('grid').replaceChildren(...parts.map(({code,count})=>{
  const card=make('div','tile'+(count===rows[0].count?' top':''));
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),use=document.createElementNS(svg.namespaceURI,'use');
  svg.setAttribute('viewBox','0 0 640 480');use.setAttribute('href','/world-at-the-bar-flags.svg#'+code.toLowerCase());svg.append(use);
  card.append(svg,make('b','',String(count)),make('strong','',name(code)));return card;
 }));
 fit();
}
function row(label,value){
 const box=make('div','row');box.append(make('strong','',label),make('b','',String(value)));return box;
}
function drawHistory(){
 if(!history?.length){$('history').textContent='History unavailable';return;}
 $('history').replaceChildren(...history.map((night,i)=>{
  const box=make('div');box.append(make('small','',i?(i+1)+' nights ago':'Yesterday'));
  const names=night.countries.map(name);
  if(night.status==='AVAILABLE'){
   const label=names.length===1?names[0]:names.length+' tied winners';
   box.append(row(label,night.count));
  }else box.append(make('span','',night.status==='NO_ENTRIES'?'No entries':'Unavailable'));
  return box;
 }));fit();
}
function countdown(){
 if(!anchor||main.hidden)return;
 const time=closingCountdown(anchor.view,anchor.server+performance.now()-anchor.local);
 $('clock').textContent=time.text;$('clockLabel').textContent=time.closed?'Closing time reached':'Closing in';
}
function fresh(){lastSeen=Date.now();$('status').textContent='';}
function score(view){
 if(view.revision<revision)return;
 revision=view.revision;fresh();screen('show');
 anchor={view,server:Date.parse(view.asOf),local:performance.now()};countdown();
 rows=Object.entries(view.counts).map(([code,count])=>({code,count})).filter(r=>r.count>0&&country(r.code)).sort((a,b)=>b.count-a.count||name(a.code).localeCompare(name(b.code)));
 if(page*12>=rows.length)page=0;
 const today=todayStanding(view,new Date(view.asOf)),leaders=today?.winners||[];
 $('leader').textContent=!today?'Unavailable':!leaders.length?'—':leaders.length>2?leaders.length+' countries tied':leaders.map(r=>r.name).join(' + ');
 $('gap').textContent=!today?'Daily standings unavailable':!leaders.length?'No entries today':today.count+(today.count===1?' drink':' drinks')+(leaders.length>1?' each · tied':'');
 $('sum').textContent=String(rows.reduce((n,r)=>n+r.count,0));
 $('active').textContent=rows.length+(rows.length===1?' country':' countries');
 $('pace').textContent=view.pace==null?'—':view.pace.toFixed(1);
 const regions=continentStandings(rows);
 $('regions').replaceChildren(...regions.map(r=>{
  const box=make('div'),track=make('div','track'),bar=make('div');bar.style.width=100*r.count/regions[0].count+'%';track.append(bar);box.append(row(r.name,r.count),track);return box;
 }));
 if(!regions.length)$('regions').textContent='No entries yet';
 draw();
}
function disconnect(){
 clearTimeout(retry);source?.close();source=null;revision=-1;anchor=null;rows=[];page=0;history=[];
 $('history').textContent='Checking history…';screen('pair');
}
function reconnect(){
 source?.close();source=null;clearTimeout(retry);
 if(main.hidden){$('loading').textContent='Reconnecting…';screen('loading');}
 else $('status').textContent='Reconnecting · Last confirmed scores';
 retry=setTimeout(connect,2500);
}
async function connect(){
 clearTimeout(retry);
 try{
  const check=await fetch('/api/bar/display',{cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(check.status===401){disconnect();return;}
  if(!check.ok)throw Error();
  source?.close();
  const stream=source=new EventSource('/api/bar/display/stream');
  stream.addEventListener('score',e=>score(JSON.parse(e.data)));
  stream.addEventListener('winners',e=>{history=JSON.parse(e.data);drawHistory();});
  stream.addEventListener('pulse',fresh);
  stream.addEventListener('rotate',()=>{stream.close();void connect();});
  stream.addEventListener('unpaired',disconnect);
  stream.addEventListener('unavailable',()=>{if(main.hidden)$('loading').textContent='Waiting for confirmed scores…';else $('status').textContent='Last confirmed scores · Reconnecting';});
  stream.onerror=()=>{if(stream===source)reconnect();};
  lastSeen=Date.now();
 }catch{reconnect();}
}
form.onsubmit=async e=>{
 e.preventDefault();const button=form.querySelector('button');button.disabled=true;$('problem').textContent='';
 try{
  const code=$('code').value.toUpperCase().replace(/[\s-]/g,'');
  const r=await fetch('/api/bar/display',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'pair',code})});
  if(!r.ok){$('problem').textContent=r.status===403?'Invalid or expired code. Request a new one on the iPad.':'Unable to confirm pairing. Try again.';return;}
  $('code').value='';screen('loading');await connect();
 }catch{$('problem').textContent='Connection unavailable. Try again.';}finally{button.disabled=false;}
};
function wake(){
 $('expand').classList.add('awake');clearTimeout(hideTimer);hideTimer=setTimeout(()=>$('expand').classList.remove('awake'),3500);
}
document.addEventListener('pointermove',wake);document.addEventListener('keydown',wake);wake();
$('expand').hidden=!document.fullscreenEnabled;
$('expand').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();$('expand').blur();}catch{$('expand').textContent='Use TV full screen';}};
document.onfullscreenchange=()=>{$('expand').textContent=document.fullscreenElement?'Exit full screen':'Full screen';};
window.onresize=fit;
setInterval(()=>{countdown();if(source&&Date.now()-lastSeen>26000)reconnect();},1000);
setInterval(()=>{if(!main.hidden&&rows.length>12){page=(page+1)%Math.ceil(rows.length/12);draw();}},12000);
void connect();
