import {WORLD_BAR_COUNTRIES,WORLD_BAR_ZONE,WorldBarError,uuid,worldBarParts,worldBarWindow,type WorldBarEvent} from './world-at-bar';

export type HistoryRow={id:string;occurred_at:string;payload_json:Record<string,unknown>};
export type HistoryWinner={country:string;count:number;date?:string};
export type HistoryFact={status:'AVAILABLE'|'NO_ENTRIES'|'UNAVAILABLE';from:string;to:string;count:number|null;winners:HistoryWinner[];reason?:string};
const dayBefore=(date:string,days:number)=>new Date(Date.parse(date+'T12:00:00Z')-days*86400000).toISOString().slice(0,10);
export function historyWindows(at:string){
 const end=Date.parse(at);if(!Number.isFinite(end))throw new WorldBarError('Historical game time is unavailable.',503);
 const today=worldBarParts(at).date,yesterday=dayBefore(today,1),bestStart=dayBefore(today,7);
 const midnight=worldBarWindow(today).from,previous=worldBarWindow(yesterday).from,completed=worldBarWindow(bestStart).from,rolling=new Date(end-7*86400000).toISOString();
 const previousNights=[1,2,3].map(days=>{const date=dayBefore(today,days),{from,to}=worldBarWindow(date);return {date,from,to};});
 return {zone:WORLD_BAR_ZONE,rolling:{from:rolling,to:at},yesterday:{date:yesterday,from:previous,to:midnight},previousNights,bestDay:{from:completed,to:midnight},from:completed<rolling?completed:rolling};
}
export function historyEvent(row:HistoryRow):WorldBarEvent{
 const e=row.payload_json as unknown as WorldBarEvent;
 if(!uuid(row.id)||!Number.isFinite(Date.parse(row.occurred_at))||e.version!==1||!Number.isSafeInteger(e.revision)||e.revision<1||!uuid(e.gameId)||!['OPEN','ADD','UNDO','NEW_GAME','EXTEND_CLOSING'].includes(e.action)||!Number.isFinite(Date.parse(e.effectiveAt))||typeof e.commandHash!=='string'||!e.commandHash)throw new WorldBarError('Historical game evidence is incomplete.',503);
 if((e.action==='ADD'||e.action==='UNDO')&&(!e.country||!WORLD_BAR_COUNTRIES.has(e.country)||!uuid(e.entryId)))throw new WorldBarError('Historical game evidence is incomplete.',503);
 if(Date.parse(e.effectiveAt)>Date.parse(row.occurred_at)||(e.action!=='UNDO'&&Date.parse(e.effectiveAt)!==Date.parse(row.occurred_at)))throw new WorldBarError('Historical game timestamps are inconsistent.',503);
 if(e.action==='ADD'&&(e.entryId!==row.id||Date.parse(e.effectiveAt)!==Date.parse(row.occurred_at)))throw new WorldBarError('Historical game evidence is inconsistent.',503);
 if(e.action==='EXTEND_CLOSING'){
  const previous=Date.parse(e.previousClosingAt??''),deadline=Date.parse(e.closingAt??'');
  if(!e.closingDate||!Number.isFinite(previous)||!Number.isFinite(deadline)||previous<Date.parse(worldBarWindow(e.closingDate,'00:00','23:00').to)||deadline!==Math.max(previous,Date.parse(row.occurred_at))+300000)throw new WorldBarError('Historical closing evidence is inconsistent.',503);
 }
 return e;
}
/** Server-only input. The public result contains aggregate country facts, never audit rows or people. */
export function aggregateWorldBarHistory(input:{at:string;revision:number;first:HistoryRow;anchor:HistoryRow|null;rows:HistoryRow[]}){
 const windows=historyWindows(input.at),first=historyEvent(input.first),start=input.first.occurred_at;
 if(first.revision!==1||first.action!=='OPEN'||Date.parse(start)>Date.parse(input.at))throw new WorldBarError('Historical game coverage is unavailable.',503);
 const anchor=input.anchor?historyEvent(input.anchor):null;
 if(anchor&&(Date.parse(input.anchor!.occurred_at)>=Date.parse(windows.from)||anchor.revision>input.revision))throw new WorldBarError('Historical game coverage is incomplete.',503);
 const unique=new Map<string,HistoryRow>();
 for(const row of input.rows){const previous=unique.get(row.id);if(previous&&JSON.stringify(previous)!==JSON.stringify(row))throw new WorldBarError('Historical game evidence conflicts.',503);unique.set(row.id,row);}
 const rows=[...unique.values()].sort((a,b)=>Number(a.payload_json.revision)-Number(b.payload_json.revision));
 let expected=(anchor?.revision??0)+1;
 const adds=new Map<string,{row:HistoryRow;event:WorldBarEvent}>(),reversed=new Set<string>();
 for(const row of rows){const e=historyEvent(row);if(e.revision!==expected++||Date.parse(row.occurred_at)<Date.parse(windows.from)||Date.parse(row.occurred_at)>Date.parse(input.at))throw new WorldBarError('Historical game coverage is incomplete.',503);if(e.action==='ADD')adds.set(row.id,{row,event:e});}
 if(expected-1!==input.revision)throw new WorldBarError('Historical game coverage is incomplete.',503);
 for(const row of rows){const e=historyEvent(row);if(e.action!=='UNDO')continue;const original=adds.get(e.entryId!);if(!original){if(Date.parse(e.effectiveAt)>=Date.parse(windows.from))throw new WorldBarError('A reversed historical entry is missing.',503);continue;}if(reversed.has(e.entryId!)||e.country!==original.event.country||e.gameId!==original.event.gameId||Date.parse(e.effectiveAt)!==Date.parse(original.event.effectiveAt)||e.revision<=original.event.revision)throw new WorldBarError('Historical reversal evidence is inconsistent.',503);reversed.add(e.entryId!);}
 const active=[...adds].filter(([id])=>!reversed.has(id)).map(([,value])=>value.event);
 function fact(window:{from:string;to:string},daily=false):HistoryFact{
  if(Date.parse(start)>Date.parse(window.from))return {status:'UNAVAILABLE',...window,count:null,winners:[],reason:'RETAINED_HISTORY_STARTS_AFTER_WINDOW'};
  const counts=new Map<string,HistoryWinner>();
  for(const e of active){const time=Date.parse(e.effectiveAt);if(time<Date.parse(window.from)||time>=Date.parse(window.to))continue;const date=daily?worldBarParts(e.effectiveAt).date:undefined,key=e.country!+(date?'|'+date:'');const prior=counts.get(key);counts.set(key,{country:e.country!,count:(prior?.count??0)+1,...(date?{date}:{})});}
  const max=Math.max(0,...[...counts.values()].map(r=>r.count)),winners=[...counts.values()].filter(r=>r.count===max).sort((a,b)=>a.country.localeCompare(b.country)||String(a.date??'').localeCompare(String(b.date??'')));
  return {status:max?'AVAILABLE':'NO_ENTRIES',...window,count:max,winners};
 }
 return {version:1,zone:WORLD_BAR_ZONE,asOf:input.at,expiresAt:new Date(Date.parse(input.at)+60000).toISOString(),revision:input.revision,historyStartedAt:start,basis:'CONFIRMED_MANUAL_ADD_MINUS_UNDO',rolling:fact(windows.rolling),yesterday:{...fact(windows.yesterday),date:windows.yesterday.date},previousNights:windows.previousNights.map(window=>({...fact(window),date:window.date})),bestDay:{...fact(windows.bestDay,true),basis:'SEVEN_COMPLETED_CDMX_CALENDAR_DAYS'}};
}
