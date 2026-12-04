import {paymentLedgerDays,paymentLedgerScopes} from './pnl-payment-ledger';
import type {IncomeDay,BusinessIncomeDay} from '@/domain/accounting-expenses';
import type {SharedDocument} from './house-store';
import {getArchivedParrotDays,type ArchivedParrotDay} from './parrot-history-read';
import {matchingParrotPopulation,parrotLiveIdentity,parrotLiveScope} from './parrot-live-population';
import {LIVE_REFRESH_MS,LIVE_RETAIN_MS} from './live-source-policy';
import {moneyDomain,validCollections} from '@/domain/overview-money';
import {savedMoneyFact} from './overview-money';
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
 return [...paymentLedgerScopes(dates,property),...dates.map(date=>scope(property,moneyDomain(date))),...(dates.includes(financialCalendarDate(new Date().toISOString())!)?[parrotLiveScope(dates.at(-1)!)]:[])];
}
function observation(value:unknown,at:unknown,date:string,source:string,revision:number|null,now:Date,live=true):Component{
 const stamp=typeof at==='string'?Date.parse(at):NaN,age=now.getTime()-stamp,today=financialCalendarDate(now.toISOString())!;
 if(!finite(value)||!Number.isFinite(age)||age<0||date>today||date<today&&stamp<closeAt(date))return missing(source);
 if(date===today&&age>LIVE_RETAIN_MS)return{...missing(source),confirmedAt:at as string,reason:'EXPIRED'};
 const current=date<today||live&&age<=LIVE_REFRESH_MS;
 return{amount:current?value:null,observedAmount:value,confirmedAt:at as string,state:current?(date<today?'CLOSED':'INTRADAY'):'LAST CONFIRMED',source,revision};
}
const collectionSource='Cloudbeds payments less refunds by collection date (Mexico City)';
function room(date:string,docs:Map<string,SharedDocument>,property:string,now:Date):Component{
 const document=docs.get(scope(property,moneyDomain(date)));
 const cash=savedMoneyFact(document,date)?.cash;
 const savedAt=Date.parse(object(document?.state)?.syncedAt??'');
 if(!document||cash?.basis!=='TRANSACTION_WINDOW'||!validCollections(cash.value,'MXN')||
    !Number.isFinite(savedAt)||savedAt>now.getTime()||Date.parse(cash.confirmedAt??'')>savedAt||
    (cash.outcome!=='CONFIRMED'&&cash.outcome!=='UNAVAILABLE'))return missing(collectionSource);
 return observation(cash.value.netCollected,cash.confirmedAt,date,collectionSource,document.revision,now,cash.outcome==='CONFIRMED');
}
/** Saved sources only: no canonical loaders, provider calls, retries, writes or
 * timestamps minted on read. The archive reader retains its count/sync fences. */
export async function readAccountingIncome(dates:string[],docs:Map<string,SharedDocument>,property:string,now=new Date()){
 const today=financialCalendarDate(now.toISOString())!,completed=dates.filter(date=>date<today);
 let archives=new Map<string,ArchivedParrotDay>(),archiveReadFailed=false;
 const allowed=property===PROPERTY&&(process.env.CLOUDBEDS_PROPERTY_ID||PROPERTY)===property&&((process.env.HOUSEOS_PROPERTY_CURRENCY||'MXN').trim().toUpperCase()||'MXN')==='MXN';
 if(allowed&&completed.length){try{archives=await getArchivedParrotDays(completed[0],completed.at(-1)!,false,{reuseConfirmed:true});}catch{archiveReadFailed=true;}}
 const ledgerDays=allowed?paymentLedgerDays(dates,docs,property,now):new Map();
 const evidence:AccountingIncomeEvidence={archiveReadFailed,days:dates.map(date=>{
  let hostel=allowed?room(date,docs,property,now):missing(collectionSource);
  const ledger=ledgerDays.get(date);
  if(ledger&&(hostel.amount===null||Date.parse(ledger.confirmedAt)>Date.parse(hostel.confirmedAt!)))
   hostel=observation(ledger.amount,ledger.confirmedAt,date,'Cloudbeds Payment Ledger by collection date (Mexico City)',ledger.revision,now);
  let bar=missing('Parrot verified archive');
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
