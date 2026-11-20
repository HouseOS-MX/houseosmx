import type {AccessProfile} from '@/config/access/permissions';
import {staffOverviewAccess,STAFF_OVERVIEW_PROPERTY} from '@/domain/staff-overview';
import {yesterdayBarGuestDate,unavailableBarGuestYield,type BarGuestYield} from '@/domain/bar-guest-yield';
import type {BarDashboardDayResult} from '@/domain/bar-dashboard-day';
import {readCloudbedsDobSnapshot,type CloudbedsDobSnapshot} from './cloudbeds-dob-snapshot';
import {validDobReportedPopulation} from './dob-reported-population';

type SavedDobReportPopulation=Pick<CloudbedsDobSnapshot,'date'|'reportedPopulation'>;

function closedSales(day:BarDashboardDayResult|null|undefined,date:string,now:number):day is Extract<BarDashboardDayResult,{ok:true}>{
 const end=Date.parse(`${date}T00:00:00-06:00`)+86_400_000;
 return Boolean(day?.ok&&day.date===date&&day.salesSourceState==='CLOSED'&&Number.isFinite(day.sales.netSales)&&day.sourceDays.length===1&&day.sourceDays[0].date===date&&day.sourceDays[0].source==='ARCHIVE'&&day.sourceDays[0].asOf===day.asOf&&Number.isFinite(Date.parse(day.asOf))&&Date.parse(day.asOf)>=end&&Date.parse(day.asOf)<=now);
}
export function projectYesterdayBarGuestYield(day:BarDashboardDayResult|null|undefined,source:SavedDobReportPopulation|null,now=Date.now()):BarGuestYield{
 const date=yesterdayBarGuestDate(now),base=unavailableBarGuestYield(date);
 if(!closedSales(day,date,now))return{...base,reason:'Yesterday’s net sales are not confirmed closed'};
 const population=source?.reportedPopulation;
 if(source?.date!==date||!validDobReportedPopulation(population,date,STAFF_OVERVIEW_PROPERTY,now))return base;
 const guestCount=population.guestCount;
 if(!guestCount)return{...base,reason:'Saved DOB report total guest count is zero; ratio unavailable'};
 const value=Math.round((day.sales.netSales/guestCount+Number.EPSILON)*100)/100;
 if(!Number.isFinite(value))return base;
 return{date,value,state:'AVAILABLE',reason:'Closed net Bar sales ÷ saved DOB report total guest population',guestCount,populationAsOf:population.populationAsOf,salesConfirmedAt:day.asOf};
}

/** Reuse the DOB report total retained by its existing snapshot/archive writer.
 * Includes unresolved guest positions; profile/DOB coverage is independent.
 * Historical snapshots are labelled by their original time, never CURRENT.
 * Missing evidence remains unknown: no upstream fallback, refresh or write. */
export async function getYesterdayBarGuestYield(day:BarDashboardDayResult|null,profile:AccessProfile,now=Date.now()):Promise<BarGuestYield>{
 const date=yesterdayBarGuestDate(now);
 if((process.env.CLOUDBEDS_PROPERTY_ID||STAFF_OVERVIEW_PROPERTY)!==STAFF_OVERVIEW_PROPERTY||!staffOverviewAccess(profile,'staff').pms)return unavailableBarGuestYield(date,'Guest population access required',true);
 if(!closedSales(day,date,now))return projectYesterdayBarGuestYield(day,null,now);
 try{return projectYesterdayBarGuestYield(day,await readCloudbedsDobSnapshot(date),now)}catch{return unavailableBarGuestYield(date,'Saved DOB report population read failed')}
}
