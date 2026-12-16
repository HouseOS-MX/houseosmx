import {getRetainedParrotDaySnapshot} from './parrot-today-fast';
import {getArchivedParrotDays} from './parrot-history-read';
import {isClosedParrotSnapshot} from './parrot-date-coverage';
import {sourceAge} from './live-source-policy';

/** Overview uses retained finished-order truth, never an on-demand provider sync. */
export async function readOverviewParrotYesterday(){
 const now=new Date(),today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(now),date=new Date(Date.parse(today+'T12:00:00Z')-86400000).toISOString().slice(0,10);
 const saved=await getRetainedParrotDaySnapshot(date);
 if(saved&&Number.isFinite(sourceAge(saved.asOf))&&isClosedParrotSnapshot(date,saved.asOf,now))return saved;
 const archived=(await getArchivedParrotDays(date,date)).get(date);
 if(!archived?.lastSyncAt||!Number.isFinite(sourceAge(archived.lastSyncAt))||!isClosedParrotSnapshot(date,archived.lastSyncAt,now))throw new Error('Saved closed-day Bar sales are unavailable. No provider refresh was started.');
 return {ok:true as const,source:'parrot' as const,date,asOf:archived.lastSyncAt,freshness:'LIVE' as const,
  summary:{revenue:archived.revenue,grossSales:archived.grossSales,discounts:archived.discounts,finishedOrders:archived.orders,itemsSold:archived.itemsSold,averageOrder:archived.averageOrder,customers:archived.customers},coverage:{truncated:false}};
}
