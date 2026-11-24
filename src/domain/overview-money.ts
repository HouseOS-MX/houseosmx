export const OVERVIEW_MONEY_PROPERTY='8335835769864192';
export const CURRENT_MONEY_RETAIN_MS=30*60_000;
export type MoneyBasis='TRANSACTION_WINDOW'|'SERVICE_DATE_LEDGER'|'DATED_ROOM_FORECAST';
export type CollectionTotals={currency:string;collected:number;refunds:number;netCollected:number};
export type MoneyField<T>={basis:MoneyBasis;value:T|null;confirmedAt:string|null;lastAttemptAt:string;outcome:'CONFIRMED'|'UNAVAILABLE';reason:string};
export type MoneyFact={schemaVersion:1;propertyId:string;date:string;currency:string;cash:MoneyField<CollectionTotals>|null;ledger:MoneyField<CollectionTotals>|null;forecast:MoneyField<number>|null};
export type MoneyFieldView<T>=MoneyField<T>&{date:string;state:'CURRENT'|'LAST_CONFIRMED'|'UNAVAILABLE'};
export type OverviewFinance={ok:true;schemaVersion:1;propertyId:string;date:string;currency:string;collections:MoneyFieldView<CollectionTotals>;forecast:MoneyFieldView<number>;comparison:{adr:number|null;revpar:number|null;confirmedAt:string|null}};
export const moneyCalendarDate=(now=Date.now())=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
export const priorMoneyDate=(date:string)=>new Date(Date.parse(date+'T00:00:00Z')-86400000).toISOString().slice(0,10);
export const moneyDomain=(date:string)=>`overview-money-v1-${date}`;
export const finiteMoney=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
export const validCollections=(value:unknown,currency:string):value is CollectionTotals=>{
 const row=value as CollectionTotals|null;return Boolean(row&&row.currency===currency&&[row.collected,row.refunds,row.netCollected].every(finiteMoney));
};
export function unavailableMoneyField<T>(basis:MoneyBasis,date:string,reason='No complete dated source confirmation is available.'):MoneyFieldView<T>{
 return{basis,date,value:null,confirmedAt:null,lastAttemptAt:'',outcome:'UNAVAILABLE',reason,state:'UNAVAILABLE'};
}
export function moneyFieldView<T>(field:MoneyField<T>|null|undefined,basis:MoneyBasis,date:string,valid:(value:unknown)=>value is T,closed=false,now=Date.now()):MoneyFieldView<T>{
 const result=unavailableMoneyField<T>(basis,date),at=Date.parse(field?.confirmedAt??'');
 if(!field||field.basis!==basis||!valid(field.value)||!Number.isFinite(at)||at>now)return{...result,reason:field?.reason||result.reason,lastAttemptAt:field?.lastAttemptAt||''};
 const postClose=Date.parse(date+'T00:00:00-06:00')+86400000;
 if(closed&&at<postClose)return{...result,reason:'The Accounting read was not confirmed after this service date closed.'};
 if(!closed&&now-at>CURRENT_MONEY_RETAIN_MS)return{...result,confirmedAt:field.confirmedAt,lastAttemptAt:field.lastAttemptAt,reason:'The original current-day confirmation expired; the scheduled refresh must confirm it.'};
 return{...field,date,state:closed||field.outcome!=='CONFIRMED'||now-at>5*60_000?'LAST_CONFIRMED':'CURRENT'};
}
export function validateOverviewFinance(value:unknown,date:string):OverviewFinance{
 const row=value as OverviewFinance|null;
 if(!row||row.ok!==true||row.schemaVersion!==1||row.propertyId!==OVERVIEW_MONEY_PROPERTY||row.date!==date||date!==moneyCalendarDate()||row.currency!=='MXN'||row.collections?.date!==date||row.forecast?.date!==date)throw Error('Saved Overview Money source has a different property or operating date.');
 return row;
}
export function moneyFieldLabel(field:MoneyFieldView<unknown>){
 const clock=field.confirmedAt?new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit'}).format(new Date(field.confirmedAt)):null;
 return `${field.state==='CURRENT'?'CURRENT':field.state==='LAST_CONFIRMED'?'LAST CONFIRMED':'UNAVAILABLE'}${clock?` · read confirmed ${clock}`:''}${field.reason?` · ${field.reason}`:''}`;
}
