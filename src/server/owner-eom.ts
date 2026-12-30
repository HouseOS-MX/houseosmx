import {canReadOwnerEom} from '@/domain/owner-eom-access';
import {operatingDateFor} from '@/domain/operating-day';
import {monthDates} from '@/domain/accounting-expenses';
import {localDate} from '@/domain/house-scorecard';
import {shiftServiceDate} from '@/domain/reporting-period';
import {missingMetric,type EomContext,type EomSection,type OwnerReportResponse} from '@/domain/owner-eom';
import {getArchivedParrotDays} from './parrot-history-read';
import {closedNightSales} from './activity-night-sales';
import {closedMonths,closedProfit} from './owner-eom-accounting';
import {ownerCommercial} from './owner-eom-commercial';
import {ownerEvents} from './owner-eom-events';
import {ownerOperations} from './owner-eom-operations';

const titles={
  revenue:'House revenue',profit:'Recorded profitability',rooms:'Accommodation',bar:'Bar performance',
  events:'Events and activities',guests:'Guest experience',operations:'Operations and people',learning:'Learning and improvement',
} satisfies Record<EomSection['id'],string>;

async function nights(dates:string[],now:Date){
  try{
    // One saved archive read for Bar and Events. The final service night
    // includes only the following morning before the 07:00 CDMX boundary.
    const archives=await getArchivedParrotDays(dates[0],shiftServiceDate(dates.at(-1)!,1),true);
    return await closedNightSales(archives,dates,operatingDateFor(now));
  }catch{
    // A missing archive is not a zero-sales night. Both sections display
    // coverage and withhold the corresponding figures.
    return new Map<string,number>();
  }
}

export async function readOwnerEom(actor:Pick<EomContext,'profile'|'role'|'userId'>,requested:string|null,now:Date):Promise<OwnerReportResponse>{
  if(!actor.userId||!canReadOwnerEom(actor.role,actor.profile))throw Error('Owner reporting access required.');
  const today=localDate(now);
  const closes=await closedMonths(today);
  const periods=Array.from(closes.keys()).sort().reverse();
  const period=requested??periods[0],close=closes.get(period);
  if(!close)return {ok:true,periods,report:null};
  const profit=closedProfit(close,period,now);
  const dates=monthDates(period,today);
  const ctx:EomContext={...actor,period,dates,from:dates[0],to:dates.at(-1)!,now,nights:nights(dates,now)};
  const groups=await Promise.allSettled([ownerCommercial(ctx),ownerEvents(ctx),ownerOperations(ctx)]);
  const found=[profit,...groups.flatMap(result=>result.status==='fulfilled'?result.value:[])];
  const sections=(Object.keys(titles) as EomSection['id'][]).map(id=>found.find(section=>section.id===id)??{
    id,title:titles[id],headline:missingMetric(titles[id],'Could not verify the saved records. Refresh to try again.'),
    metrics:[],source:'Source unavailable',
  });
  // A concurrent reopen invalidates this selection, even with a slow archive.
  const current=await closedMonths(today);
  if(current.get(period)?.version!==close.version)throw Error('Accounting close changed. Refresh.');
  return {ok:true,periods,report:{period,version:close.version,sections}};
}
