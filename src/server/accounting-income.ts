import type {IncomeDay,BusinessIncomeDay} from '@/domain/accounting-expenses';
import type {SharedDocument} from './house-store';
import {getArchivedParrotDays,type ArchivedParrotDay} from './parrot-history-read';
import {matchingParrotPopulation,parrotLiveIdentity,parrotLiveScope} from './parrot-live-population';
import {LIVE_REFRESH_MS,LIVE_RETAIN_MS} from './live-source-policy';
import {financialCalendarDate} from '@/domain/payment-reporting';

type Component={amount:number|null;observedAmount:number|null;confirmedAt:string|null;state:'CLOSED'|'INTRADAY'|'LAST CONFIRMED'|'UNAVAILABLE';source:string;revision:number|null;reason?:'EXPIRED'};
export type AccountingIncomeEvidence={days:Array<{date:string;hostel:Component;bar:Component}>;archiveReadFailed:boolean};
const PROPERTY='8335835769864192';
const missing=(source:string):Component=>({amount:null,observedAmount:null,confirmedAt:null,state:'UNAVAILABLE',source,revision:null});
const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
const object=(v:unknown):Record<string,any>|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,any>:null;
const closeAt=(date:string)=>Date.parse(`${date}T00:00:00-06:00`)+86_400_000;
const scope=(property:string,domain:string)=>`canonical:${property}:${domain}`;
export function accountingIncomeScopes(dates:string[],property:string){
 return [...dates.flatMap(date=>[scope(property,`reporting-${date}`),scope(property,`financial-daily-${date}`)]),...(dates.includes(financialCalendarDate(new Date().toISOString())!)?[parrotLiveScope(dates.at(-1)!)]:[])];
}
function observation(value:unknown,at:unknown,date:string,source:string,revision:number|null,now:Date,live=true):Component{
 const stamp=typeof at==='string'?Date.parse(at):NaN,age=now.getTime()-stamp,today=financialCalendarDate(now.toISOString())!;
 if(!finite(value)||!Number.isFinite(age)||age<0||date>today||date<today&&stamp<closeAt(date))return missing(source);
 if(date===today&&age>LIVE_RETAIN_MS)return{...missing(source),confirmedAt:at as string,reason:'EXPIRED'};
 const current=date<today||live&&age<=LIVE_REFRESH_MS;
 return{amount:current?value:null,observedAmount:value,confirmedAt:at as string,state:current?(date<today?'CLOSED':'INTRADAY'):'LAST CONFIRMED',source,revision};
}
/** An unavailable result is not generally permission to restore older income.
 * This receipt proves all four report reads were deferred, not authoritative
 * corrections/withdrawals. Forecast diagnostics alone cannot prove room data. */
function entirelyDeferredReport(doc:SharedDocument,date:string,property:string,now:Date){
 const saved=object(doc.state),data=object(saved?.data),diagnostics=object(data?.forecastDiagnostics),at=Date.parse(saved?.syncedAt??'');
 const deferred='Cloudbeds refresh deferred; authoritative confirmation is unavailable.';
 const message='Cloudbeds Daily Financial revenue reporting returned no usable revenue values. '+Array(4).fill(deferred).join(' | ');
 const empty=(period:unknown)=>{const p=object(period);return p&&['roomRevenue','totalRevenue','itemsAndServicesRevenue','adjustments','adr','revpar','occupancyPct'].every(key=>p[key]===null);};
 return saved?.schemaVersion===1&&saved.domain===`reporting-${date}`&&saved.source==='CLOUDBEDS_REPORTING'&&saved.propertyId===property&&saved.serviceDate===date&&Number.isFinite(at)&&at<=now.getTime()
  &&data?.date===date&&data.source==='CLOUDBEDS_DAILY_FINANCIAL'&&(data.currency===undefined||data.currency==='MXN')&&data.asOf===undefined
  &&data.status==='UNAVAILABLE'&&data.message===message&&empty(data.today)&&empty(data.monthToDate)&&empty(data.forecastToday)
  &&diagnostics?.requestOutcome==='DEFERRED'&&diagnostics.admission==='NO_ATTEMPT_REPORTED'&&diagnostics.attemptCount===0&&diagnostics.httpStatus===null&&diagnostics.providerSuccess===null&&diagnostics.providerErrorPresent===false
  &&['BUDGET_EXHAUSTED','DEADLINE_EXCEEDED','CANCELLED','COORDINATION_FAILED'].includes(diagnostics.errorReason);
}
function room(date:string,docs:Map<string,SharedDocument>,property:string,now:Date):Component{
 const report=docs.get(scope(property,`reporting-${date}`)),legacy=docs.get(scope(property,`financial-daily-${date}`));
 const retained=object(legacy?.state),retainedData=object(retained?.data);
 const deferred=Boolean(report&&legacy&&date<financialCalendarDate(now.toISOString())!&&entirelyDeferredReport(report,date,property,now)
  &&retained?.schemaVersion===1&&retained.domain===`financial-daily-${date}`&&retained.source==='CLOUDBEDS_DAILY_FINANCIAL+PARROT_POS'&&retainedData?.schemaVersion===1
  &&typeof retainedData.asOf==='string'&&Date.parse(retainedData.asOf)<=Date.parse((report.state as {syncedAt:string}).syncedAt));
 const doc=deferred?legacy:report??legacy;
 const saved=object(doc?.state),data=object(saved?.data),at=saved?.syncedAt;
 if(!saved||saved.propertyId!==property||saved.serviceDate!==date||data?.date!==date||data.currency!==undefined&&data.currency!=='MXN'||!Number.isFinite(Date.parse(at))||Date.parse(at)>now.getTime()||typeof data.asOf==='string'&&(!Number.isFinite(Date.parse(data.asOf))||Date.parse(data.asOf)>Date.parse(at)))return missing('Cloudbeds saved daily room revenue');
 const original=typeof data.asOf==='string'?data.asOf:at;
 if(report&&!deferred){if(saved.schemaVersion!==1||data.source!=='CLOUDBEDS_DAILY_FINANCIAL'||data.status!=='LIVE')return missing('Cloudbeds saved daily room revenue');return observation(data.today?.roomRevenue,original,date,'Cloudbeds saved daily room revenue',doc!.revision,now);}
 // A retained room observation is eligible when no selected-date report exists
 // or its replacement is proven entirely deferred. Bar still needs its archive.
 if(data.property?.id!==property||data.currency!=='MXN'||data.sources?.cloudbeds?.status!=='LIVE')return missing('Retained Cloudbeds room observation');
 return observation(data.revenue?.roomRevenue,data.asOf,date,deferred?'Retained Cloudbeds room observation · primary read deferred':'Retained Cloudbeds room observation',doc!.revision,now);
}
/** Saved sources only: no canonical loaders, provider calls, retries, writes or
 * timestamps minted on read. The archive reader retains its count/sync fences. */
export async function readAccountingIncome(dates:string[],docs:Map<string,SharedDocument>,property:string,now=new Date()){
 const today=financialCalendarDate(now.toISOString())!,completed=dates.filter(date=>date<today);
 let archives=new Map<string,ArchivedParrotDay>(),archiveReadFailed=false;
 const allowed=property===PROPERTY&&(process.env.CLOUDBEDS_PROPERTY_ID||PROPERTY)===property&&((process.env.HOUSEOS_PROPERTY_CURRENCY||'MXN').trim().toUpperCase()||'MXN')==='MXN';
 if(allowed&&completed.length){try{archives=await getArchivedParrotDays(completed[0],completed.at(-1)!,false,{reuseConfirmed:true});}catch{archiveReadFailed=true;}}
 const evidence:AccountingIncomeEvidence={archiveReadFailed,days:dates.map(date=>{
  const hostel=allowed?room(date,docs,property,now):missing('Cloudbeds saved daily room revenue');let bar=missing('Parrot verified archive');
  if(allowed&&date<today){const day=archives.get(date);if(day?.date===date)bar=observation(day.revenue,day.lastSyncAt,date,'Parrot verified archive',null,now);}
  else if(allowed&&date===today){
   const doc=docs.get(parrotLiveScope(date)),value=object(doc?.state),sales=object(value?.liveSales);
   if(parrotLiveIdentity(value,date)&&matchingParrotPopulation(date,value,sales,value?.liveDrinkGame)&&value?.coverage?.itemsComplete===true&&!value.coverage.truncated&&value.propertyId===property)bar=observation(sales?.summary?.revenue,sales?.asOf,date,'Parrot shared saved net sales',doc!.revision,now,value.freshness==='LIVE'&&sales?.freshness==='LIVE');
  }
  return{date,hostel,bar};
 })};
 const income:IncomeDay[]=evidence.days.map(({date,hostel,bar})=>({date,amount:hostel.amount!==null&&bar.amount!==null?Math.round((hostel.amount+bar.amount)*100)/100:null,revision:hostel.revision,confirmedAt:hostel.confirmedAt&&bar.confirmedAt?[hostel.confirmedAt,bar.confirmedAt].sort((a,b)=>Date.parse(a)-Date.parse(b))[0]:null}));
 const businessIncome:BusinessIncomeDay[]=evidence.days.map(({date,hostel,bar})=>({date,hostel:hostel.amount,bar:bar.amount}));
 return{income,businessIncome,evidence};
}
