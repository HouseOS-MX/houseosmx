import {getSharedDocument} from './house-store';
import {LIVE_REFRESH_MS,sourceAge} from './live-source-policy';
import type {ParrotSoldItemsReport} from './parrot-report-items';
import type {ParrotTodaySnapshot} from './parrot';
import type {ParrotDrinkGameSnapshot} from './parrot-drink-game';

const PROPERTY=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
/** Older deployments only know parrot-report-items-<date>. Never dual-write or
 * fall back to that incompatible population during bootstrap/promotion. */
export const parrotLiveScope=(date:string)=>`parrot-live-population-v1:${PROPERTY}:${date}`;
export const parrotLiveIdentity=(value:unknown,date:string)=>{
 const row=value as {coordinatedVersion?:number;propertyId?:string;date?:string}|null;
 return row?.coordinatedVersion===1&&row.propertyId===PROPERTY&&row.date===date;
};
const row=(value:unknown):Record<string,any>|null=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,any>:null;
const numbers=(value:unknown,keys:string[])=>{const r=row(value);return Boolean(r&&keys.every(k=>typeof r[k]==='number'&&Number.isFinite(r[k])));};
/** Cross-reader coherence, not a replacement calculation or a new definition of
 * drinks/revenue. Preserve each normalizer's existing integer rounding. */
export function matchingParrotPopulation(date:string,report:unknown,sales:unknown,drinks:unknown){
 const r=row(report),s=row(sales),d=row(drinks);
 if(!r||!s||!d||[r,s,d].some(v=>v.ok!==true||v.source!=='parrot'||v.date!==date||typeof v.asOf!=='string'||!['LIVE','STALE'].includes(v.freshness))||r.asOf!==s.asOf||r.asOf!==d.asOf)return false;
 if(r.schemaVersion!==5||d.classification!=='DRINK_CATEGORY_FILTER'||!Array.isArray(r.items)||!Array.isArray(r.hourlyMix)||!Array.isArray(s.hourly)||!Array.isArray(s.topItems)||!Array.isArray(s.stores)||!Array.isArray(d.hourly))return false;
 if(!numbers(r.summary,['quantity','lineRevenue'])||!numbers(r.financial,['netSales','grossSales','discounts','finishedOrders','itemsSold','averageOrder'])||!numbers(s.summary,['revenue','grossSales','discounts','finishedOrders','itemsSold','averageOrder'])||!numbers(d.summary,['drinks','excludedItems','drinkOrders']))return false;
 if([r,s,d].some(v=>!numbers(v.coverage,['ordersFetched','itemsFetched'])||typeof v.coverage.truncated!=='boolean')||!numbers(d.coverage,['drinkItemsFetched']))return false;
 if(typeof r.coverage.itemsComplete!=='boolean'||typeof r.coverage.hourlyComplete!=='boolean')return false;
 if([s,d].some(v=>v.coverage.ordersFetched!==r.coverage.ordersFetched||v.coverage.itemsFetched!==r.coverage.itemsFetched||v.coverage.truncated!==r.coverage.truncated))return false;
 return r.financial.itemsSold===r.summary.quantity&&s.summary.itemsSold===Math.round(r.summary.quantity)
  &&s.summary.revenue===r.financial.netSales&&s.summary.grossSales===r.financial.grossSales&&s.summary.discounts===r.financial.discounts&&s.summary.finishedOrders===r.financial.finishedOrders&&s.summary.averageOrder===r.financial.averageOrder
  &&d.summary.drinks+d.summary.excludedItems===s.summary.itemsSold&&d.summary.drinkOrders<=s.summary.finishedOrders&&d.coverage.drinkItemsFetched<=r.coverage.itemsFetched;
}
export async function readParrotLivePopulation(date:string){
 const value=(await getSharedDocument(parrotLiveScope(date)))?.state as (ParrotSoldItemsReport&{liveSales:ParrotTodaySnapshot;liveDrinkGame:ParrotDrinkGameSnapshot})|undefined;
 if(!parrotLiveIdentity(value,date)||!matchingParrotPopulation(date,value,value?.liveSales,value?.liveDrinkGame))throw new Error('Coordinated Parrot population is unavailable or inconsistent. Current state is unknown.');
 return{sales:value!.liveSales,drinks:value!.liveDrinkGame};
}
/** Readiness must evaluate the actual saved-only consumer responses, including
 * complete populations and genuine source clocks, never just a producer marker. */
export function parrotLiveReadersReady(date:string,report:ParrotSoldItemsReport,sales:ParrotTodaySnapshot,drinks:ParrotDrinkGameSnapshot){
 return matchingParrotPopulation(date,report,sales,drinks)&&[report,sales,drinks].every(v=>v.freshness==='LIVE'&&sourceAge(v.asOf)<=LIVE_REFRESH_MS)
  &&report.coverage.itemsComplete===true&&report.coverage.hourlyComplete===true&&[report,sales,drinks].every(v=>v.coverage.truncated===false)
  &&sales.hourly.every(h=>numbers(h,['items','orders']))&&drinks.hourly.every(h=>numbers(h,['drinks']))&&report.hourlyMix.every(h=>numbers(h,['beer','other']))
  &&sales.hourly.reduce((n,h)=>n+h.items,0)===sales.summary.itemsSold&&sales.hourly.reduce((n,h)=>n+h.orders,0)===sales.summary.finishedOrders
  &&drinks.hourly.reduce((n,h)=>n+h.drinks,0)===drinks.summary.drinks&&Math.round(report.hourlyMix.reduce((n,h)=>n+h.beer+h.other,0))===sales.summary.itemsSold;
}
