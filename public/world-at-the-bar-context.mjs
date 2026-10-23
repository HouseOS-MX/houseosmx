// Display-only retained guest aggregates. No game state, persistence or provider access.
import {suggestions,localParts,ZONE} from './world-at-the-bar-game.mjs';

export function houseContext(payload,now=new Date()) {
 const unavailable={status:'UNAVAILABLE',countries:[],count:null,snapshot:'Snapshot unavailable',detail:'Retained House context unavailable or not permitted. Manual entry works independently.'};
 const summary=payload?.guestCountriesRepresented;
 if(payload?.ok!==true||payload.retained!==true||!/^\d{4}-\d{2}-\d{2}$/.test(payload.date)||!Array.isArray(summary?.countries))return unavailable;
 const stamp=typeof payload.nationalityConfirmedAt==='string'?new Date(payload.nationalityConfirmedAt):null;
 const snapshot=stamp&&Number.isFinite(stamp.getTime())?`${stamp.toLocaleDateString('en-CA',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit'})} ${stamp.toLocaleTimeString('en-GB',{timeZone:ZONE,hour:'2-digit',minute:'2-digit'})} CDMX`:`${payload.date} · confirmation time unavailable`;
 const clock=localParts(now),today=`${clock.year}-${clock.month}-${clock.day}`;
 if(payload.date!==today)return {...unavailable,status:'OUTDATED',snapshot,detail:`Previous service-date snapshot (${payload.date}); today's in-house country context is unavailable. Manual entry works independently.`};
 const countries=suggestions(payload,now);
 if(countries.length!==summary.uniqueCountries||countries.reduce((sum,row)=>sum+row.count,0)!==summary.representedGuests)return unavailable;
 return {status:'RETAINED',countries,count:countries.length,snapshot,detail:`Retained snapshot · ${snapshot}. Country context uses nationality, with residence fallback; not drink counts. Visitors welcome.`};
}

export function ribbonFacts(game,context) {
 const house=context.status==='RETAINED';
 const facts=[`IN-HOUSE GUEST COUNTRIES / ${house?`${context.count} · RETAINED SNAPSHOT`:'UNAVAILABLE'}`,`GAME COUNTRIES REPRESENTED / ${game.countries} · THIS GAME`,`MANUAL DRINKS THIS MONTH / ${game.monthTotal} · THIS BROWSER`];
 if(house)for(let index=0;index<context.countries.length;index+=3)facts.push(`IN-HOUSE GUESTS AT SNAPSHOT / ${context.countries.slice(index,index+3).map(row=>`${row.name} ${row.count}`).join(' · ')}`);
 const leader=game.leaders.map(row=>row.name).join(' / ');
 return [...facts,`GAME COUNTRY LEADING / ${leader||'NO ENTRIES'}`,`MANUAL DRINKS THIS HOUR / ${game.thisHour}`,`TODAY'S MANUAL DRINKS / ${game.today} · THIS BROWSER`,`PEAK HOUR / ${game.peak?`${game.peak.hour} · ${game.peak.count}`:'NO ENTRIES'}`,`LATEST GAME COUNTRY / ${game.latest?.name||'NO ENTRIES'}`];
}
