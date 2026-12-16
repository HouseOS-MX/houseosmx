import {getSharedDocument} from './house-store';
import type {ParrotSoldItemsReport} from './parrot-report-items';
import {getRetainedParrotDaySnapshot} from './parrot-today-fast';
import {getArchivedParrotDays} from './parrot-history-read';
import {isClosedParrotSnapshot} from './parrot-date-coverage';
import {sourceAge} from './live-source-policy';

/** Overview uses retained finished-order truth, never an on-demand provider sync. */
export async function readOverviewParrotYesterday(){
 const now=new Date(),today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(now),date=new Date(Date.parse(today+'T12:00:00Z')-86400000).toISOString().slice(0,10);
 const saved=await getRetainedParrotDaySnapshot(date);
 if(saved&&Number.isFinite(sourceAge(saved.asOf))&&isClosedParrotSnapshot(date,saved.asOf,now))return saved;
 // A missing archive and a failed archive read both leave the result unconfirmed.
 // Neither invalidates an independently saved, complete post-midnight report.
 const archived=await getArchivedParrotDays(date,date).then(rows=>rows.get(date)).catch(()=>undefined);
 if(!archived?.lastSyncAt||!Number.isFinite(sourceAge(archived.lastSyncAt))||!isClosedParrotSnapshot(date,archived.lastSyncAt,now)){
  const day=(await getSharedDocument('parrot-report-items-'+date))?.state as ParrotSoldItemsReport|undefined;
  const f=day?.financial;
  if(day?.ok&&day.schemaVersion===5&&day.date===date&&day.source==='parrot'&&day.freshness==='LIVE'&&day.sourceState==='PROVISIONAL'&&day.coverage?.source==='PROVIDER'&&day.coverage.truncated===false&&day.coverage.itemsComplete&&day.coverage.hourlyComplete&&Number.isFinite(sourceAge(day.asOf))&&isClosedParrotSnapshot(date,day.asOf,now)&&f&&Number.isFinite(f.netSales)&&Number.isSafeInteger(f.finishedOrders)&&f.finishedOrders>=0){
   return {ok:true as const,source:'parrot' as const,date,asOf:day.asOf,freshness:'STALE' as const,provisional:true,
    summary:{revenue:f.netSales,finishedOrders:f.finishedOrders},coverage:{truncated:false}};
  }
  throw new Error('Saved closed-day Bar sales are unavailable. No provider refresh was started.');
 }
 return {ok:true as const,source:'parrot' as const,date,asOf:archived.lastSyncAt,freshness:'LIVE' as const,
  summary:{revenue:archived.revenue,grossSales:archived.grossSales,discounts:archived.discounts,finishedOrders:archived.orders,itemsSold:archived.itemsSold,averageOrder:archived.averageOrder,customers:archived.customers},coverage:{truncated:false}};
}
