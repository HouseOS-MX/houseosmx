import {assessCounter,priorWeekdays} from '@/domain/bar-counter';
import type {BarPerformanceReport,BarReportDay,BarReportHour,BarProduct} from '@/domain/bar-performance-report';
import {BAR_REPORT_PROPERTY,barReportDates,barWeekday,barRound,barTotal,emptyBarDay} from '@/domain/bar-performance-report';
import {getArchivedParrotDays,type ArchivedParrotDay} from '@/server/parrot-history-read';
import {shiftServiceDate} from '@/domain/reporting-period';
import {BAR_DAILY_AVERAGE_TARGET_MXN} from '@/domain/bar-performance';
import {savedBarGame} from './bar-performance-game';
import {additionalBarContext} from '@/server/bar-performance-context';
import {EMPTY_BAR_REFERENCE,readBarReference,type BarReference} from '@/server/bar-performance-reference';

import {finishedOrdersByCreation,readOvernightSales,type OvernightSales} from './bar-overnight-sales';
import {readSharedDocumentFieldsMany} from './house-store';
import {parrotLiveScope} from './parrot-live-population';
const number=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:typeof v==='string'&&v.trim()&&Number.isFinite(Number(v))?Number(v):null;
function timedOrders(day:ArchivedParrotDay){
 const orders=day.itemDetail && finishedOrdersByCreation(day.date,day.itemDetail);
 return orders?.length===day.orders?orders:null;
}
export function archivedBarReportDay(date:string,archives:Map<string,ArchivedParrotDay>,retained?:BarReportDay,reference=EMPTY_BAR_REFERENCE,overnight:OvernightSales|null=null):BarReportDay{
 const result=emptyBarDay(date),calendar=archives.get(date);
 const boundary=shiftServiceDate(date,1);
 const useOvernight=overnight?.date===boundary && !archives.has(boundary);
 const timed=new Map([date,boundary].map(key=>{const day=archives.get(key);return [key,day?timedOrders(day):null] as const}));
 result.calendarNet=calendar&&timed.get(date)?calendar.revenue:null;
 let sourceAt:string|null=null;
 result.hours=result.hours.map(empty=>{
  const archive=archives.get(empty.calendarDate),orders=timed.get(empty.calendarDate);
  if(useOvernight && overnight && empty.calendarDate===boundary){
   if(!sourceAt || overnight.through<sourceAt)sourceAt=overnight.through;
   return {...empty,...overnight.hours[empty.hour]};
  }
  if(!archive||!orders)return empty;
  if(archive.lastSyncAt&&(!sourceAt||archive.lastSyncAt<sourceAt))sourceAt=archive.lastSyncAt;
  const selected=orders.filter(x=>x.hour===empty.hour),ids=new Set(selected.map(x=>x.id)),lines=archive.itemDetail!.items.filter(x=>x.itemStatus==='ACTIVE'&&ids.has(String(x.orderUuid)));
  const validItems=lines.every(x=>number(x.quantity)!==null&&number(x.total)!==null);
  const products=new Map<string,BarProduct>();
  if(validItems)for(const line of lines){const name=typeof line.itemName==='string'?line.itemName:'Unnamed saved product',category=typeof line.categoryName==='string'?line.categoryName:null,key=JSON.stringify([name,category]);const p=products.get(key)??{name,category,units:0,net:0,zeroUnits:0};p.units+=number(line.quantity)!;p.net=barRound(p.net+number(line.total)!);if(number(line.total)===0)p.zeroUnits+=number(line.quantity)!;products.set(key,p);}
  return{...empty,net:barRound(selected.reduce((n,x)=>n+x.net,0)),checks:selected.length,positiveChecks:selected.filter(x=>x.net>0).length,zeroChecks:selected.filter(x=>x.net===0).length,units:validItems?lines.reduce((n,x)=>n+number(x.quantity)!,0):null,zeroUnits:validItems?lines.filter(x=>number(x.total)===0).reduce((n,x)=>n+number(x.quantity)!,0):null,discounts:null,products:validItems?[...products.values()]:null};
 });
 const hasCoverage=result.hours.some(x=>x.net!==null);
 result.basis=useOvernight?'SAVED_OVERNIGHT':hasCoverage?'SAVED_ARCHIVE':'UNAVAILABLE';result.sourceAt=sourceAt;
 result.net=barTotal(result.hours,h=>h.net);result.checks=barTotal(result.hours,h=>h.checks);result.units=barTotal(result.hours,h=>h.units);
 result.limitation='Saved finished checks in the configured Apapacho stores, MXN confirmed from active item currency, assigned by creation time in CDMX. The 07:00 service night includes the following morning through 06:59. Sales need saved coverage for both parts. Missing hours or unconfirmed store/currency remain unknown. No provider request or refresh. Separate refunds/settlement are not established.';
 if(useOvernight)result.limitation='Saved Parrot finished checks by creation time in Mexico City. Overnight sales use the saved midnight–06:59 receipts. Overnight item detail follows when the calendar archive closes.';
 if(retained){
  result.contextAt=reference.capturedAt;result.guestAt=retained.guestAt;result.occupancy=retained.occupancy;result.guests=retained.guests;result.arrivals=retained.arrivals;result.taps=retained.taps;result.countries=retained.countries;result.unknownNationality=retained.unknownNationality;result.unknownCountry=retained.unknownCountry;result.roster=retained.roster;result.events=retained.events;
  result.referenceNet=retained.net;result.referenceDifference=result.net===null?null:barRound(result.net-retained.net!);
  result.hours=result.hours.map(h=>{const old=retained.hours.find(x=>x.hour===h.hour);return{...h,taps:old?.taps??null,teams:old?.teams??null,bar:old?.bar??null,fd:old?.fd??null,weather:old?.weather??null}});
 }
 return result;
}
export function retainedBarDay(date:string,reference:BarReference=EMPTY_BAR_REFERENCE):BarReportDay|null{
 const old=reference.days.find(d=>d.date===date);if(!old)return null;
 return{...emptyBarDay(date),...old,basis:'RETAINED_STUDY',contextAt:reference.capturedAt,referenceNet:old.net,referenceDifference:null,limitation:'Frozen verified study, captured December 2. Not a current source read or automatic daily refresh. Calendar receipts and the December 2 boundary snapshot established the original coverage.'};
}
// Fetch only prior weekdays outside the existing month selection. Keep the
// historical comparison pool separate from the report's calendar-month peers.
async function counterHistory(selected:string[],monthStart:string,reference:BarReference){
 const earlier=[...new Set(selected.flatMap(priorWeekdays))].filter(date=>date<monthStart).sort();
 const retained=earlier.flatMap(date=>retainedBarDay(date,reference)??[]);
 const missing=earlier.filter(date=>!retained.some(d=>d.date===date));
 if(!missing.length)return retained;
 try{
  const archive=await getArchivedParrotDays(missing[0],shiftServiceDate(missing.at(-1)!,1),true);
  const days=missing.map(date=>archivedBarReportDay(date,archive)).filter(d=>d.net!==null);
  return retained.concat(await savedBarGame(days));
 }catch{return retained;} // The assessment reports insufficient history.
}
export async function getBarPerformanceReport(startDate:string,endDate:string,today:string,referenceOverride?:BarReference):Promise<BarPerformanceReport>{
 if((process.env.CLOUDBEDS_PROPERTY_ID||BAR_REPORT_PROPERTY)!==BAR_REPORT_PROPERTY)throw Error('Bar Performance is scoped to Apapacho.');
 const reference=referenceOverride??await readBarReference();
 const selected=barReportDates(startDate,endDate,today),monthStart=startDate.slice(0,7)+'-01';
 const monthEnd=new Date(Date.UTC(Number(endDate.slice(0,4)),Number(endDate.slice(5,7)),0,12)).toISOString().slice(0,10),comparisonEnd=monthEnd<today?monthEnd:shiftServiceDate(today,-1);
 const through=comparisonEnd>monthStart?comparisonEnd:monthStart;
 const comparisonDates=Array.from({length:Math.round((Date.parse(through)-Date.parse(monthStart))/86400000)+1},(_,i)=>shiftServiceDate(monthStart,i));
 // Bound to at most two calendar months, including the next-date overnight fence.
 const dates=[...new Set([...comparisonDates,...selected])].sort();let archives=new Map<string,ArchivedParrotDay>(),archiveRead:'AVAILABLE'|'UNAVAILABLE'='AVAILABLE';
 try{archives=await getArchivedParrotDays(dates[0],shiftServiceDate(dates.at(-1)!,1),true)}catch{archiveRead='UNAVAILABLE';}
 const boundaries=dates.filter(date=>archives.has(date)).map(date=>shiftServiceDate(date,1)).filter(date=>date<=today&&!archives.has(date));
 const saved=boundaries.length ? await readSharedDocumentFieldsMany(boundaries.map(parrotLiveScope),['overnightSales']).catch(()=>new Map()) : new Map();
 let all=dates.map(date=>{
  const boundary=shiftServiceDate(date,1);
  const overnight=readOvernightSales(saved.get(parrotLiveScope(boundary))?.state?.overnightSales,boundary);
  const retained=retainedBarDay(date,reference);
  // An actual missing/partial archive is visible, never silently filled from the study.
  // On a failed read only, the explicitly labelled historical reference remains useful.
  return archiveRead==='UNAVAILABLE'&&retained?retained:archivedBarReportDay(date,archives,retained??undefined,reference,overnight);
 });
 const weekdays=new Set(selected.map(barWeekday));
 const relevant=all.filter(d=>weekdays.has(barWeekday(d.date))&&!retainedBarDay(d.date,reference));
 const [detail,games,history]=await Promise.all([additionalBarContext(relevant),savedBarGame(relevant).catch(()=>relevant),archiveRead==='AVAILABLE'?counterHistory(selected,monthStart,reference):[]]);
 const later=detail.map((day,i)=>{
  const game=games[i];
  if(!game?.gameTeams||day.date!==game.date)return day;
  const teams=new Map(game.gameTeams.map(t=>[t.code,t.taps]));
  return {...day,taps:game.taps,gameTeams:game.gameTeams,gameRevision:game.gameRevision,
   countries:day.countries?.map(c=>({...c,taps:teams.get(c.code)??0}))??null,
   hours:day.hours.map((h,j)=>({...h,taps:game.hours[j].taps,teams:game.hours[j].teams}))};
 });
 const additional=new Map(later.map(d=>[d.date,d]));all=all.map(d=>additional.get(d.date)??d);
 const {days:_,propertyId:__,...metadata}=reference;
 const days=all.filter(d=>selected.includes(d.date));
 return{counter:assessCounter(days,[...history,...all]),propertyId:BAR_REPORT_PROPERTY,propertyName:'Apapacho',currency:'MXN',startDate,endDate,generatedAt:new Date().toISOString(),reference:metadata,days,comparisons:all.filter(d=>!selected.includes(d.date)).map(d=>({...d,countries:null,roster:null,events:null,hours:d.hours.map(h=>({...h,products:null,bar:null,fd:null,weather:null}))})),archiveRead,target:{amount:BAR_DAILY_AVERAGE_TARGET_MXN,basis:'CURRENT_RULE_CALENDAR_DAY',historicalEffectiveDatesVerified:false}};
}
