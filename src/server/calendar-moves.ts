import {occurrenceWork} from '@/domain/weekly-action-dates';
import {canMove,shiftDay,validDay,briefingKey,type Move} from '@/domain/event-board';
import type {ToolsState} from '@/domain/tools';
import type {HumanActorAttribution} from '@/domain/human-attribution';
import {programmingCheckKeys,programmingScope} from '@/domain/frontdesk-programming';
import type {SharedDocument} from './house-store';
import {mexicoCityMinute} from '@/domain/event-day-sheet';

export class BoardError extends Error{constructor(message:string,public status=409){super(message)}}
export function calendarMoves(state:ToolsState,moves:Move[],actor:HumanActorAttribution,now=mexicoCityMinute()){
 if(!Array.isArray(moves)||!moves.length||moves.length>12||!Array.isArray(state.calendarEvents)||!Array.isArray(state.eventPlans))throw new BoardError('Select between one and twelve upcoming events.',400);
 const byId=new Map<string,Move>();
 for(const m of moves){
  if(!m||typeof m.id!=='string'||!m.id||m.id.length>250||byId.has(m.id)||!validDay(m.to)||!validDay(m.from)||m.to===m.from)throw new BoardError('Invalid or repeated calendar move.',400);
  const hits=state.calendarEvents.filter(e=>e.id===m.id),plans=state.eventPlans.filter(p=>p.eventId===m.id);
  if(hits.length!==1||hits[0].date!==m.from||plans.length>1||plans[0]?.closeoutCompletedAt||plans[0]?.status==='ARCHIVED')throw new BoardError('This event changed. Refresh and review the schedule.');
  if(!canMove(hits[0],now)||!canMove({...hits[0],date:m.to},now))throw new BoardError('Only future events and activities can move to a future time.');
  byId.set(m.id,{id:m.id,from:m.from,to:m.to});
 }
 const offset=(m:Move)=>(Date.parse(m.to)-Date.parse(m.from))/86400000;
 const shift=(date:string,m:Move)=>{
  if(!validDay(date.slice(0,10)))throw new BoardError('A linked deadline needs a valid date before moving this event.');
  return shiftDay(date.slice(0,10),offset(m))+date.slice(10);
 };
 const calendarEvents=state.calendarEvents.map(e=>{
  const m=byId.get(e.id);if(!m)return e;
  return {...e,date:m.to,...(e.endDate?{endDate:shift(e.endDate,m)}:{}),
   ...(e.recurrenceSeriesId?{recurrenceOverride:true,recurrenceDate:e.recurrenceDate||e.date}:{}),
   humanAttribution:{...e.humanAttribution,updated:actor}};
 });
 const eventPlans=state.eventPlans.map(p=>{
  const m=byId.get(p.eventId);if(!m||!p.departmentWork)return p;
  return {...p,humanAttribution:{...p.humanAttribution,updated:actor},departmentWork:occurrenceWork(state.calendarEvents.find(e=>e.id===m.id)!,p.departmentWork).map(a=>a.scheduledAt?{...a,scheduledAt:shift(a.scheduledAt,m)}:a)};
 });
 const marketingItems=state.marketingItems?.map(item=>{
  const m=item.eventId&&byId.get(item.eventId);
  return m&&item.due&&!['PUBLISHED','CAPTURED','RESULTS'].includes(item.stage)?{...item,due:shift(item.due,m)}:item;
 });
 return {...state,calendarEvents,eventPlans,...(marketingItems?{marketingItems}:{})};
}

// Both sides are read before any writes. Keep the original confirmation time
// even when the new schedule crosses a week boundary.
export function moveChecks(moves:Move[],docs:Map<string,SharedDocument>,state:ToolsState){
 const scopes=Array.from(new Set(moves.flatMap(m=>[programmingScope(m.from),programmingScope(m.to)])));
 const rows=new Map(scopes.map(scope=>[scope,structuredClone(docs.get(scope)?.state??{}) as Record<string,unknown>]));
 const times='__housePreflightTimesV1';
 // A legacy completion inherits the last save time of the whole dated document.
 // Preserve that evidence before changing either date's update timestamp.
 for(const event of state.calendarEvents){
  const scope=programmingScope(event.date),row=rows.get(scope),at=docs.get(scope)?.updatedAt;
  if(!row||!at||event.status!=='PUBLISHED'||!['EVENT','ACTIVITY'].includes(event.type))continue;
  const receipts=(row[times]??{}) as Record<string,unknown>;
  if(!Object.hasOwn(receipts,event.id)&&programmingCheckKeys.every(k=>row[event.id+':'+k]===true))
   row[times]={...receipts,[event.id]:{at,start:event.date+'T'+event.start+':00-06:00'}};
 }
 for(const m of moves){
  const from=rows.get(programmingScope(m.from))!,to=rows.get(programmingScope(m.to))!;
  for(const name of programmingCheckKeys){
   const key=m.id+':'+name;
   if(Object.hasOwn(to,key))throw new BoardError('Preflight data already exists on the destination day. Review before moving.');
   if(Object.hasOwn(from,key)){to[key]=from[key];delete from[key];}
  }
  for(const key of [times,briefingKey]){
   const src=from[key] as Record<string,unknown>|undefined,dst=(to[key]??{}) as Record<string,unknown>;
   if(Object.hasOwn(dst,m.id))throw new BoardError('Conflicting saved event history on the destination day.');
   if(src&&Object.hasOwn(src,m.id)){
    const value=src[m.id];
    const event=state.calendarEvents.find(e=>e.id===m.id)!;
    to[key]={...dst,[m.id]:key===times?{...value as object,start:m.to+'T'+event.start+':00-06:00'}:value};
    delete src[m.id];
   }
  }
 }
 return scopes.map(scope=>{
  const doc=docs.get(scope),state=rows.get(scope);
  return {scope,expectedRevision:doc?.revision??0,...(JSON.stringify(doc?.state??{})===JSON.stringify(state)?{assertOnly:true}:{state})};
 });
}
