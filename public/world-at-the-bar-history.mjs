// Display server aggregates only. No local game totals, audit records or identities.
import {country,localParts,ZONE} from './world-at-the-bar-game.mjs';
const labels=['BIGGEST BORRACHOS · LAST 7 DAYS',"YESTERDAY'S CHAMPION",'BEST COUNTRY DAY · LAST 7 DAYS'];
const dateOf=at=>{const p=localParts(at);return `${p.year}-${p.month}-${p.day}`};
/** Format a calendar date without interpreting it in the device's time zone. */
export function nightDateLabel(date){
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date.startsWith('0000-'))return 'Date unavailable';
 const at=new Date(`${date}T00:00:00Z`);
 if(!Number.isFinite(at.getTime())||at.toISOString().slice(0,10)!==date)return 'Date unavailable';
 return new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(at);
}
// Today's confirmed CDMX entries cover all games, including games already archived.
export function todayStanding(summary,now=new Date()){
 const result=summary?.todayLeaders;
 if(summary?.date!==dateOf(now)||!result||!Number.isSafeInteger(result.count)||result.count<0||!Array.isArray(result.countries))return null;
 const winners=result.countries.map(country);
 if((result.count>0)!==Boolean(winners.length)||winners.some(row=>!row)||new Set(winners).size!==winners.length)return null;
 return {count:result.count,winners:winners.sort((a,b)=>a.name.localeCompare(b.name,'en'))};
}
const unavailable=label=>`${label} / HISTORY UNAVAILABLE`;
function describe(label,fact,daily){
 if(fact?.status==='NO_ENTRIES'&&fact.count===0&&Array.isArray(fact.winners)&&fact.winners.length===0)return `${label} / NO CONFIRMED ENTRIES`;
 if(fact?.status!=='AVAILABLE'||!Number.isSafeInteger(fact.count)||fact.count<1||!Array.isArray(fact.winners)||!fact.winners.length)return unavailable(label);
 if(fact.winners.some(r=>!country(r.country)||r.count!==fact.count||(daily&&!/^\d{4}-\d{2}-\d{2}$/.test(r.date))))return unavailable(label);
 const winners=fact.winners.slice(0,2).map(r=>{const row=country(r.country);return `${row.name} ${row.flag}${daily?` · ${r.date}`:''}`}).join(' + ');
 const tie=fact.winners.length>1?` · TIED${fact.winners.length>2?` +${fact.winners.length-2} MORE`:''}`:'';
 return `${label} / ${winners} · ${fact.count} ${fact.count===1?'ENTRY':'ENTRIES'}${tie}`;
}
function currentHistory(history,now){
 const time=new Date(now).getTime();
 return history?.version===1&&history.zone===ZONE&&history.basis==='CONFIRMED_MANUAL_ADD_MINUS_UNDO'&&Number.isFinite(Date.parse(history.asOf))&&Date.parse(history.asOf)<=time&&Date.parse(history.expiresAt)>time&&Number.isFinite(Date.parse(history.expiresAt))&&dateOf(history.asOf)===dateOf(now);
}
export function ribbonFacts(history,now=new Date()){
 if(!currentHistory(history,now))return labels.map(unavailable);
 return [describe(labels[0],history.rolling,false),describe(labels[1],history.yesterday,false),describe(labels[2],history.bestDay,true)];
}
/** Same completed CDMX calendar days as the saved-history reader; never current-game or pending totals. */
export function previousNightResults(history,now=new Date()){
 const today=dateOf(now),dates=[1,2,3].map(days=>new Date(Date.parse(today+'T12:00:00Z')-days*86400000).toISOString().slice(0,10));
 const supported=currentHistory(history,now)&&Array.isArray(history.previousNights)&&history.previousNights.length===3&&history.previousNights.every((night,i)=>night.date===dates[i]);
 return dates.map((date,i)=>{
  const fact=supported?history.previousNights[i]:null,unknown={date,status:'UNAVAILABLE',count:null,winners:[]};
  if(fact?.status==='NO_ENTRIES'&&fact.count===0&&Array.isArray(fact.winners)&&!fact.winners.length)return {...unknown,status:'NO_ENTRIES',count:0};
  if(fact?.status!=='AVAILABLE'||!Number.isSafeInteger(fact.count)||fact.count<1||!Array.isArray(fact.winners)||!fact.winners.length||fact.winners.some(row=>!country(row.country)||row.count!==fact.count)||new Set(fact.winners.map(row=>row.country)).size!==fact.winners.length)return unknown;
  return {date,status:'AVAILABLE',count:fact.count,winners:fact.winners.map(row=>({...country(row.country),count:row.count}))};
 });
}
export function createHistoryFeed({request=fetch,onChange=()=>{},clock=()=>Date.now()}={}){
 let reading=null,lastAttempt=-Infinity,value=null,generation=0;
 async function refresh(){
  if(reading)return reading;
  // Renew one existing 15-second tick before the unchanged 60-second expiry.
  if(clock()-lastAttempt<45000)return;
  lastAttempt=clock();
  const token=generation;reading=(async()=>{try{const response=await request('/api/bar/world-at-bar/history',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(15000)}),data=await response.json();if(token!==generation)return;if(response.status===401||response.status===403)value=null;if(!response.ok||data?.ok!==true||!data.history)throw new Error('History unavailable');value=data.history;}catch{if(token===generation&&!currentHistory(value,new Date(clock())))value=null;}finally{if(token===generation){onChange(value);reading=null;}}})();
  return reading;
 }
 function reset(){generation++;reading=null;lastAttempt=-Infinity;value=null;onChange(null);}
 return {refresh,reset};
}
