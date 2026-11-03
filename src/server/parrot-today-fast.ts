import {getSharedDocument} from '@/server/house-store';
import type {ParrotTodaySnapshot} from '@/server/parrot';
import {retainedLiveValue} from './live-source-policy';

function cached(value:unknown,date:string):ParrotTodaySnapshot|null{
 const row=value as Partial<ParrotTodaySnapshot>|null;
 return row?.ok===true&&row.source==='parrot'&&row.date===date?row as ParrotTodaySnapshot:null;
}
/** Closed-day fallback remains separate from current live confirmation. */
export async function getRetainedParrotDaySnapshot(date:string):Promise<ParrotTodaySnapshot|null>{
 const snapshot=cached((await getSharedDocument(`parrot-sales-${date}`))?.state,date);
 if(!snapshot||snapshot.coverage.truncated)return null;
 const summary=snapshot.summary;
 return [summary.revenue,summary.grossSales,summary.discounts,summary.finishedOrders,summary.itemsSold,summary.averageOrder].every(v=>typeof v==='number'&&Number.isFinite(v))?snapshot:null;
}
/** Fast means a saved read, never a second truncated provider fetch. */
export async function getFastParrotTodaySnapshot():Promise<ParrotTodaySnapshot>{
 const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const report=(await getSharedDocument(`parrot-report-items-${date}`))?.state as {asOf?:string;liveSales?:ParrotTodaySnapshot}|undefined;
 const sales=report?.liveSales?.asOf===report?.asOf?cached(report?.liveSales,date):null;
 return retainedLiveValue(sales,'Parrot coordinated live orders');
}
