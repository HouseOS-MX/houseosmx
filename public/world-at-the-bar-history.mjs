// Display server aggregates only. No local game totals, audit records or identities.
import {country,localParts,ZONE} from './world-at-the-bar-game.mjs';
const labels=['BIGGEST BORRACHOS · LAST 7 DAYS',"YESTERDAY'S CHAMPION",'BEST COUNTRY DAY · LAST 7 DAYS'];
const dateOf=at=>{const p=localParts(at);return `${p.year}-${p.month}-${p.day}`};
const unavailable=label=>`${label} / HISTORY UNAVAILABLE`;
function describe(label,fact,daily){
 if(fact?.status==='NO_ENTRIES'&&fact.count===0&&Array.isArray(fact.winners)&&fact.winners.length===0)return `${label} / NO CONFIRMED ENTRIES`;
 if(fact?.status!=='AVAILABLE'||!Number.isSafeInteger(fact.count)||fact.count<1||!Array.isArray(fact.winners)||!fact.winners.length)return unavailable(label);
 if(fact.winners.some(r=>!country(r.country)||r.count!==fact.count||(daily&&!/^\d{4}-\d{2}-\d{2}$/.test(r.date))))return unavailable(label);
 const winners=fact.winners.slice(0,2).map(r=>{const row=country(r.country);return `${row.name} ${row.flag}${daily?` · ${r.date}`:''}`}).join(' + ');
 const tie=fact.winners.length>1?` · TIED${fact.winners.length>2?` +${fact.winners.length-2} MORE`:''}`:'';
 return `${label} / ${winners} · ${fact.count} ${fact.count===1?'ENTRY':'ENTRIES'}${tie}`;
}
export function ribbonFacts(history,now=new Date()){
 const time=new Date(now).getTime();
 if(history?.version!==1||history.zone!==ZONE||history.basis!=='CONFIRMED_MANUAL_ADD_MINUS_UNDO'||!Number.isFinite(Date.parse(history.asOf))||Date.parse(history.asOf)>time||Date.parse(history.expiresAt)<=time||!Number.isFinite(Date.parse(history.expiresAt))||dateOf(history.asOf)!==dateOf(now))return labels.map(unavailable);
 return [describe(labels[0],history.rolling,false),describe(labels[1],history.yesterday,false),describe(labels[2],history.bestDay,true)];
}
export function createHistoryFeed({request=fetch,onChange=()=>{},clock=()=>Date.now()}={}){
 let reading=null,lastAttempt=-Infinity,value=null;
 async function refresh(){
  if(reading)return reading;
  if(clock()-lastAttempt<60000)return;
  lastAttempt=clock();
  reading=(async()=>{try{const response=await request('/api/bar/world-at-bar/history',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(15000)}),data=await response.json();if(!response.ok||data?.ok!==true||!data.history)throw new Error('History unavailable');value=data.history;}catch{value=null;}finally{onChange(value);reading=null;}})();
  return reading;
 }
 return {refresh};
}
