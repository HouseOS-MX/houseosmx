import type {BarPerformanceReport,BarReportDay,BarReportHour,BarProduct} from '@/domain/bar-performance-report';
import {BAR_REPORT_PROPERTY,barReportDates,barRound,barTotal,emptyBarDay} from '@/domain/bar-performance-report';
import {getArchivedParrotDays,type ArchivedParrotDay} from '@/server/parrot-history-read';
import {shiftServiceDate} from '@/domain/reporting-period';
import {BAR_DAILY_AVERAGE_TARGET_MXN} from '@/domain/bar-performance';
import {additionalBarContext} from '@/server/bar-performance-context';
import {EMPTY_BAR_REFERENCE,readBarReference,type BarReference} from '@/server/bar-performance-reference';

const local=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hour12:false});
const number=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:typeof v==='string'&&v.trim()&&Number.isFinite(Number(v))?Number(v):null;
type TimedOrder={id:string;date:string;hour:number;net:number};
function timedOrders(day:ArchivedParrotDay):TimedOrder[]|null{
 const rows=day.itemDetail?.orders;if(!rows)return null;const out:TimedOrder[]=[];
 for(const row of rows.filter(x=>x.status==='FINISHED')){
  if(typeof row.uuid!=='string'||typeof row.createdAt!=='string'||!Number.isFinite(Date.parse(row.createdAt))||number(row.total)===null||!['fff7b098-dea1-435b-9e98-0fbe4ca677df','3bb8bf9f-36b0-4a54-8263-e59c44424013'].includes(String(row.storeUuid)))return null;
  const items=day.itemDetail!.items.filter(i=>i.orderUuid===row.uuid&&i.itemStatus==='ACTIVE');
  if(items.some(i=>i.currencyCode!=='MXN')||(number(row.total)!==0&&!items.length))return null;
  const parts=local.format(new Date(row.createdAt)),date=parts.slice(0,10),hour=Number(parts.slice(11,13));
  if(date!==day.date||!Number.isInteger(hour)||hour<0||hour>23)return null;
  out.push({id:row.uuid,date,hour,net:number(row.total)!});
 }
 return out.length===day.orders?out:null;
}
export function archivedBarReportDay(date:string,archives:Map<string,ArchivedParrotDay>,retained?:BarReportDay,reference=EMPTY_BAR_REFERENCE):BarReportDay{
 const result=emptyBarDay(date),calendar=archives.get(date);result.calendarNet=calendar&&timedOrders(calendar)?calendar.revenue:null;
 let sourceAt:string|null=null;
 result.hours=result.hours.map(empty=>{
  const archive=archives.get(empty.calendarDate),orders=archive?timedOrders(archive):null;
  if(!archive||!orders)return empty;
  if(archive.lastSyncAt&&(!sourceAt||archive.lastSyncAt<sourceAt))sourceAt=archive.lastSyncAt;
  const selected=orders.filter(x=>x.hour===empty.hour),ids=new Set(selected.map(x=>x.id)),lines=archive.itemDetail!.items.filter(x=>x.itemStatus==='ACTIVE'&&ids.has(String(x.orderUuid)));
  const validItems=lines.every(x=>number(x.quantity)!==null&&number(x.total)!==null);
  const products=new Map<string,BarProduct>();
  if(validItems)for(const line of lines){const name=typeof line.itemName==='string'?line.itemName:'Unnamed saved product',category=typeof line.categoryName==='string'?line.categoryName:null,key=JSON.stringify([name,category]);const p=products.get(key)??{name,category,units:0,net:0,zeroUnits:0};p.units+=number(line.quantity)!;p.net=barRound(p.net+number(line.total)!);if(number(line.total)===0)p.zeroUnits+=number(line.quantity)!;products.set(key,p);}
  return{...empty,net:barRound(selected.reduce((n,x)=>n+x.net,0)),checks:selected.length,positiveChecks:selected.filter(x=>x.net>0).length,zeroChecks:selected.filter(x=>x.net===0).length,units:validItems?lines.reduce((n,x)=>n+number(x.quantity)!,0):null,zeroUnits:validItems?lines.filter(x=>number(x.total)===0).reduce((n,x)=>n+number(x.quantity)!,0):null,discounts:null,products:validItems?[...products.values()]:null};
 });
 const hasCoverage=result.hours.some(x=>x.net!==null);
 result.basis=hasCoverage?'SAVED_ARCHIVE':'UNAVAILABLE';result.sourceAt=sourceAt;
 result.net=barTotal(result.hours,h=>h.net);result.checks=barTotal(result.hours,h=>h.checks);result.units=barTotal(result.hours,h=>h.units);
 result.limitation='Saved finished checks in the configured Apapacho stores, MXN confirmed from active item currency, assigned by creation time in CDMX. Each 07:00 service night needs two certified calendar archives; the newest overnight boundary can remain unavailable until its next calendar archive closes. Missing hours or unconfirmed store/currency remain unknown. No provider request or refresh. Separate refunds/settlement are not established.';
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
 let all=dates.map(date=>{
  const retained=retainedBarDay(date,reference);
  // An actual missing/partial archive is visible, never silently filled from the study.
  // On a failed read only, the explicitly labelled historical reference remains useful.
  return archiveRead==='UNAVAILABLE'&&retained?retained:archivedBarReportDay(date,archives,retained??undefined,reference);
 });
 const later=await additionalBarContext(all.filter(d=>selected.includes(d.date)&&!retainedBarDay(d.date,reference)));
 const additional=new Map(later.map(d=>[d.date,d]));all=all.map(d=>additional.get(d.date)??d);
 const {days:_,propertyId:__,...metadata}=reference;
 return{propertyId:BAR_REPORT_PROPERTY,propertyName:'Apapacho',currency:'MXN',startDate,endDate,generatedAt:new Date().toISOString(),reference:metadata,days:all.filter(d=>selected.includes(d.date)),comparisons:all.filter(d=>!selected.includes(d.date)).map(d=>({...d,countries:null,roster:null,events:null,hours:d.hours.map(h=>({...h,products:null,bar:null,fd:null,weather:null}))})),archiveRead,target:{amount:BAR_DAILY_AVERAGE_TARGET_MXN,basis:'CURRENT_RULE_CALENDAR_DAY',historicalEffectiveDatesVerified:false}};
}
