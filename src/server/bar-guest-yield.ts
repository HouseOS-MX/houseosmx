import type {AccessProfile} from '@/config/access/permissions';
import {staffOverviewAccess,STAFF_OVERVIEW_PROPERTY} from '@/domain/staff-overview';
import {yesterdayBarGuestDate,unavailableBarGuestYield,type BarGuestYield} from '@/domain/bar-guest-yield';
import type {BarDashboardDayResult} from '@/domain/bar-dashboard-day';
import {readCanonicalData,type CanonicalResult} from './canonical-data';

/** Certified closed-day population, not a DOB archive, checkpoint or incomplete
 * observation union. No collector is enabled here. Keys must identify the same
 * person across extensions/duplicate stays; names and reservation IDs are not
 * person identity. No identities leave this server boundary. */
export type ClosedDayGuestPopulation={schemaVersion:1;propertyId:string;date:string;status:'COMPLETE'|'INCOMPLETE';basis:'UNIQUE_PHYSICALLY_PRESENT_GUESTS_CDMX_DAY_V1';confirmedAt:string;coverage:{complete:boolean;identityBasis:'EXPLICIT_PROVIDER_PERSON_ID';membershipBasis:'CONFIRMED_PHYSICAL_STAY_OVERLAP'};guestKeys:string[]};
export const closedGuestPopulationDomain=(date:string)=>`guest-presence-daily-${date}-v1`;

function closedSales(day:BarDashboardDayResult|null|undefined,date:string,now:number):day is Extract<BarDashboardDayResult,{ok:true}>{
 const end=Date.parse(`${date}T00:00:00-06:00`)+86_400_000;
 return Boolean(day?.ok&&day.date===date&&day.salesSourceState==='CLOSED'&&Number.isFinite(day.sales.netSales)&&day.sourceDays.length===1&&day.sourceDays[0].date===date&&day.sourceDays[0].source==='ARCHIVE'&&day.sourceDays[0].asOf===day.asOf&&Number.isFinite(Date.parse(day.asOf))&&Date.parse(day.asOf)>=end&&Date.parse(day.asOf)<=now);
}
export function projectYesterdayBarGuestYield(day:BarDashboardDayResult|null|undefined,source:CanonicalResult<ClosedDayGuestPopulation>|null,now=Date.now()):BarGuestYield{
 const date=yesterdayBarGuestDate(now),base=unavailableBarGuestYield(date);
 if(!closedSales(day,date,now))return{...base,reason:'Yesterday’s net sales are not confirmed closed'};
 const data=source?.data,sync=source?.sync,domain=closedGuestPopulationDomain(date),end=Date.parse(`${date}T00:00:00-06:00`)+86_400_000;
 if(!data||!sync||data.schemaVersion!==1||data.propertyId!==STAFF_OVERVIEW_PROPERTY||data.date!==date||sync.domain!==domain||sync.scope!==`canonical:${STAFF_OVERVIEW_PROPERTY}:${domain}`||sync.source!=='CLOUDBEDS_PMS'||sync.serviceDate!==date)return base;
 if(data.status!=='COMPLETE'||data.basis!=='UNIQUE_PHYSICALLY_PRESENT_GUESTS_CDMX_DAY_V1'||data.coverage?.complete!==true||data.coverage.identityBasis!=='EXPLICIT_PROVIDER_PERSON_ID'||data.coverage.membershipBasis!=='CONFIRMED_PHYSICAL_STAY_OVERLAP')return{...base,reason:'Closed-day unique guest coverage is incomplete'};
 const stamp=Date.parse(data.confirmedAt);
 if(!Number.isFinite(stamp)||stamp<end||stamp>now||sync.syncedAt!==data.confirmedAt||!Array.isArray(data.guestKeys)||data.guestKeys.some(key=>typeof key!=='string'||!key.trim()||key!==key.trim()))return{...base,reason:'Closed-day guest identity or confirmation is unverified'};
 const uniqueGuests=new Set(data.guestKeys).size;
 if(!uniqueGuests)return{...base,reason:'Closed-day guest population is zero; ratio unavailable'};
 const value=Math.round((day.sales.netSales/uniqueGuests+Number.EPSILON)*100)/100;
 if(!Number.isFinite(value))return base;
 return{date,value,state:'AVAILABLE',reason:'Closed net Bar sales ÷ unique hostel guests present that day',uniqueGuests,populationConfirmedAt:data.confirmedAt,salesConfirmedAt:day.asOf};
}

/** One saved read inside the existing request, only after sales close.
 * Missing evidence remains unknown: no upstream fallback, refresh or write. */
export async function getYesterdayBarGuestYield(day:BarDashboardDayResult|null,profile:AccessProfile,now=Date.now()):Promise<BarGuestYield>{
 const date=yesterdayBarGuestDate(now);
 if((process.env.CLOUDBEDS_PROPERTY_ID||STAFF_OVERVIEW_PROPERTY)!==STAFF_OVERVIEW_PROPERTY||!staffOverviewAccess(profile,'staff').pms)return unavailableBarGuestYield(date,'Guest population access required',true);
 if(!closedSales(day,date,now))return projectYesterdayBarGuestYield(day,null,now);
 try{return projectYesterdayBarGuestYield(day,await readCanonicalData<ClosedDayGuestPopulation>(closedGuestPopulationDomain(date),STAFF_OVERVIEW_PROPERTY),now)}catch{return unavailableBarGuestYield(date,'Saved closed-day guest population read failed')}
}
