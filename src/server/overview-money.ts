import {paymentLedgerDays,paymentLedgerScopes} from './pnl-payment-ledger';
import {getCanonicalData} from './canonical-data';
import {getSharedDocumentsRaw,type SharedDocument} from './house-store';
import {liveSourceRefreshAllowed} from './live-source-policy';
import {readConfirmedCurrentCash,summarizeCurrentCash} from './cloudbeds-finance';
import {readConfirmedLedgerCollections,summarizeCloudbedsPaymentRows} from './cloudbeds-collections';
import {readConfirmedRoomForecast} from './cloudbeds-reporting-revenue';
import {finiteMoney,moneyCalendarDate,moneyDomain,moneyFieldView,priorMoneyDate,validCollections,type CollectionTotals,type MoneyBasis,type MoneyFact,type MoneyField,type OverviewFinance} from '@/domain/overview-money';

const PROPERTY=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192',CURRENCY=(process.env.HOUSEOS_PROPERTY_CURRENCY||'MXN').toUpperCase(),SOURCE='CLOUDBEDS_OVERVIEW_MONEY';
const scope=(date:string)=>`canonical:${PROPERTY}:${moneyDomain(date)}`;
const empty=(date:string):MoneyFact=>({schemaVersion:1,propertyId:PROPERTY,date,currency:CURRENCY,cash:null,ledger:null,forecast:null});
function fact(value:unknown,date:string):MoneyFact|null{const row=value as MoneyFact|null;return row?.schemaVersion===1&&row.propertyId===PROPERTY&&row.date===date&&row.currency===CURRENCY?row:null;}
export function savedMoneyFact(document:SharedDocument|undefined,date:string){
 const row=document?.state as {schemaVersion?:number;propertyId?:string;domain?:string;source?:string;serviceDate?:string;data?:unknown}|undefined;
 return document?.scope===scope(date)&&row?.schemaVersion===1&&row.propertyId===PROPERTY&&row.domain===moneyDomain(date)&&row.source===SOURCE&&row.serviceDate===date?fact(row.data,date):null;
}
function sourceReason(error:unknown){const value=error as {status?:number;category?:string;reason?:string};if(value.status===401||value.status===403||value.category==='AUTHENTICATION')return'Accounting or forecast source access was denied.';if(value.reason==='DEADLINE_EXCEEDED'||value.reason==='BUDGET_EXHAUSTED'||value.reason==='CANCELLED')return'The scheduled source budget did not confirm this input.';return'A complete dated source read was unavailable; no zero or new confirmation was inferred.';}
async function capture<T>(basis:MoneyBasis,work:()=>Promise<{value:T;confirmedAt:string}>,valid:(value:unknown)=>value is T):Promise<MoneyField<T>>{
 const lastAttemptAt=new Date().toISOString();try{const result=await work();if(!valid(result.value)||!Number.isFinite(Date.parse(result.confirmedAt))||Date.parse(result.confirmedAt)>Date.now())throw Error('Invalid Money evidence');return{basis,...result,lastAttemptAt,outcome:'CONFIRMED',reason:''};}
 catch(error){return{basis,value:null,confirmedAt:null,lastAttemptAt,outcome:'UNAVAILABLE',reason:sourceReason(error)};}
}
function mergeField<T>(previous:MoneyField<T>|null,next:MoneyField<T>|null,valid:(value:unknown)=>value is T):MoneyField<T>|null{
 if(!next)return previous;
 const oldAt=Date.parse(previous?.confirmedAt??''),newAt=Date.parse(next.confirmedAt??'');
 const oldValid=previous&&valid(previous.value)&&Number.isFinite(oldAt)&&oldAt<=Date.now();
 if(oldValid&&(!valid(next.value)||!Number.isFinite(newAt)||newAt<oldAt))return{...previous,lastAttemptAt:next.lastAttemptAt,outcome:'UNAVAILABLE',reason:next.reason||'An older source response did not replace the original confirmation.'};
 return next;
}
async function saveFact(date:string,patch:Partial<Pick<MoneyFact,'cash'|'ledger'|'forecast'>>){
 const value={...empty(date),...patch};
 return getCanonicalData<MoneyFact>({domain:moneyDomain(date),source:SOURCE,propertyId:PROPERTY,liveSource:'CLOUDBEDS',ttlMs:0,force:true,serviceDate:row=>row.date,loader:async()=>value,reconcile:(old,incoming)=>{
  const previous=fact(old,date)??empty(date);return{...incoming,cash:mergeField(previous.cash,incoming.cash,v=>validCollections(v,CURRENCY)),ledger:mergeField(previous.ledger,incoming.ledger,v=>validCollections(v,CURRENCY)),forecast:mergeField(previous.forecast,incoming.forecast,finiteMoney)};
 }});
}
function collectPayments(date:string){
 return capture('TRANSACTION_WINDOW',async()=>{const result=await readConfirmedCurrentCash(date),summary=summarizeCurrentCash(result.rows);return{confirmedAt:result.confirmedAt,value:{currency:summary.currency,collected:Math.round(summary.collected*100)/100,refunds:Math.round(summary.refunds*100)/100,netCollected:Math.round(summary.netCollected*100)/100}};},value=>validCollections(value,CURRENCY));
}

/** One closed date per scheduled pass. Provider reads stay outside the P&L page. */
export async function collectMissingPnlDay(today:string){
 if(!liveSourceRefreshAllowed('CLOUDBEDS',PROPERTY)||today!==moneyCalendarDate())throw Error('Current confirmed producer scope is required.');
 const first=priorMoneyDate(today.slice(0,7)+'-01').slice(0,7)+'-01';
 const dates:string[]=[];
 for(let day=priorMoneyDate(today);day>=first;day=priorMoneyDate(day))dates.push(day);
 const documents=await getSharedDocumentsRaw([...dates.map(scope),...paymentLedgerScopes(dates,PROPERTY)]);
 const ledgerDays=paymentLedgerDays(dates,documents,PROPERTY,new Date());
 const missing=dates.filter(date=>{
  if(ledgerDays.has(date))return false;
  const field=savedMoneyFact(documents.get(scope(date)),date)?.cash;
  return moneyFieldView(field,'TRANSACTION_WINDOW',date,v=>validCollections(v,CURRENCY),true).value===null;
 });
 if(!missing.length)return true;
 const attempted=(date:string)=>Date.parse(savedMoneyFact(documents.get(scope(date)),date)?.cash?.lastAttemptAt??'')||0;
 const [date]=missing.sort((a,b)=>attempted(a)-attempted(b));
 const cash=await collectPayments(date);
 const result=await saveFact(date,{cash});
 return cash.outcome==='CONFIRMED'&&result.sync.freshness==='LIVE';
}

/** Only the existing native interval can collect. Core has already committed.
 * Three flows, at most 10 + 1 + 10 reads, share the existing queue/deadline.
 * The document wrapper clock is bookkeeping; every displayed field owns proof. */
export async function refreshOverviewMoney(date:string){
 if(!liveSourceRefreshAllowed('CLOUDBEDS',PROPERTY)||date!==moneyCalendarDate())throw Error('Current confirmed producer scope is required for Overview Money.');
 const previous=priorMoneyDate(date),collectionsValid=(value:unknown):value is CollectionTotals=>validCollections(value,CURRENCY);
 const cash=collectPayments(date);
 const forecast=capture('DATED_ROOM_FORECAST',()=>readConfirmedRoomForecast(date),finiteMoney);
 const ledger=capture('SERVICE_DATE_LEDGER',async()=>{const result=await readConfirmedLedgerCollections(previous),summary=summarizeCloudbedsPaymentRows(result.rows);const currencies=result.rows.map(row=>row.currency).filter((value):value is string=>typeof value==='string');return{confirmedAt:result.confirmedAt,value:{currency:currencies[0]?.toUpperCase()||CURRENCY,collected:summary.collected,refunds:summary.refunds,netCollected:summary.netCollected}};},collectionsValid);
 const saved=await Promise.allSettled([Promise.all([cash,forecast]).then(([cash,forecast])=>saveFact(date,{cash,forecast})),ledger.then(ledger=>saveFact(previous,{ledger}))]);
 const [currentCash,currentForecast,previousLedger]=await Promise.all([cash,forecast,ledger]);
 const todaySaved=saved[0].status==='fulfilled'&&saved[0].value.sync.freshness==='LIVE',yesterdaySaved=saved[1].status==='fulfilled'&&saved[1].value.sync.freshness==='LIVE';
 return{ok:todaySaved&&yesterdaySaved&&[currentCash,currentForecast,previousLedger].every(field=>field.outcome==='CONFIRMED'),todaySaved,yesterdaySaved};
}
export function savedLedgerView(document:SharedDocument|undefined,date:string){const row=savedMoneyFact(document,date);return row?moneyFieldView(row.ledger,'SERVICE_DATE_LEDGER',date,(value):value is CollectionTotals=>validCollections(value,CURRENCY),true):undefined;}
/** Saved-only, same protected Finance endpoint. No loader or provider fallback. */
export async function getOverviewFinance():Promise<OverviewFinance>{
 const date=moneyCalendarDate(),legacyScope=`canonical:${PROPERTY}:finance-today`,documents=await getSharedDocumentsRaw([scope(date),legacyScope]),row=savedMoneyFact(documents.get(scope(date)),date);
 const legacy=documents.get(legacyScope)?.state as {schemaVersion?:number;domain?:string;source?:string;propertyId?:string;serviceDate?:string;syncedAt?:string;data?:{date?:string;property?:{id?:string};revenueReporting?:{today?:{adr?:unknown;revpar?:unknown}}}}|undefined;
 const stamp=Date.parse(legacy?.syncedAt??''),valid=legacy?.schemaVersion===1&&legacy.domain==='finance-today'&&legacy.source==='CLOUDBEDS_REPORTING+CLOUDBEDS_ACCOUNTING'&&legacy.propertyId===PROPERTY&&legacy.serviceDate===date&&legacy.data?.date===date&&legacy.data.property?.id===PROPERTY&&Number.isFinite(stamp)&&stamp<=Date.now()&&Date.now()-stamp<=30*60_000;
 const comparison={adr:valid&&finiteMoney(legacy.data?.revenueReporting?.today?.adr)?legacy.data.revenueReporting.today.adr:null,revpar:valid&&finiteMoney(legacy.data?.revenueReporting?.today?.revpar)?legacy.data.revenueReporting.today.revpar:null,confirmedAt:valid?legacy.syncedAt!:null};
 return{ok:true,schemaVersion:1,propertyId:PROPERTY,date,currency:CURRENCY,collections:moneyFieldView(row?.cash,'TRANSACTION_WINDOW',date,(value):value is CollectionTotals=>validCollections(value,CURRENCY)),forecast:moneyFieldView(row?.forecast,'DATED_ROOM_FORECAST',date,finiteMoney),comparison};
}
