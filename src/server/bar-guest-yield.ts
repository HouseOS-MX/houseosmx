import type {AccessProfile} from '@/config/access/permissions';
import {staffOverviewAccess,STAFF_OVERVIEW_PROPERTY} from '@/domain/staff-overview';
import {barGuestDate,unavailableBarPopulation,type BarInHousePopulation,type BarGuestYield} from '@/domain/bar-guest-yield';
import {readCanonicalData,type CanonicalResult} from './canonical-data';
import type {CloudbedsTodaySnapshot} from './cloudbeds';
import {dobPopulationFromToday} from './cloudbeds-dob-population';
import {LIVE_REFRESH_MS} from './live-source-policy';
import type {ParrotWeekSnapshot} from './parrot-week';

/** Same canonical people total used by operational population coverage. Not beds,
 * reservations, DOB-known profiles, or a cumulative all-day visitor population. */
export function projectBarInHousePopulation(source:CanonicalResult<CloudbedsTodaySnapshot>|null,now:number):BarInHousePopulation{
 const date=barGuestDate(now),data=source?.data,sync=source?.sync;
 if(!data||!sync||data.property?.id!==STAFF_OVERVIEW_PROPERTY||sync.scope!==`canonical:${STAFF_OVERVIEW_PROPERTY}:pms-today`||sync.domain!=='pms-today'||sync.source!=='CLOUDBEDS_PMS'||data.date!==date||sync.serviceDate!==date)return unavailableBarPopulation(date);
 const observed=Date.parse(data.asOf),confirmed=Date.parse(sync.syncedAt);
 if(!Number.isFinite(observed)||!Number.isFinite(confirmed)||observed>now||confirmed>now)return unavailableBarPopulation(date);
 if(sync.freshness!=='LIVE'||now-observed>LIVE_REFRESH_MS||now-confirmed>LIVE_REFRESH_MS)return unavailableBarPopulation(date,'LAST_CONFIRMED',data.asOf);
 const population=dobPopulationFromToday(data);
 if(!population?.authoritative||!Number.isInteger(population.expectedGuests)||population.expectedGuests<0||data.inHouse.some(stay=>stay.guestCountEstimated!==false)||population.stays.some(stay=>!Number.isInteger(stay.guestCount)||stay.guestCount<=0||stay.guestCountEstimated))return unavailableBarPopulation(date,'INCOMPLETE',data.asOf);
 return{date,count:population.expectedGuests,asOf:data.asOf,validUntil:new Date(Math.min(observed,confirmed)+LIVE_REFRESH_MS).toISOString(),state:'CURRENT'};
}

/** One saved read alongside the existing weekly request; no loader/refresh path.
 * Aggregate access follows the already-released operational-population boundary. */
export async function readBarInHousePopulation(profile:AccessProfile,now=Date.now()):Promise<BarInHousePopulation>{
 const date=barGuestDate(now);
 if((process.env.CLOUDBEDS_PROPERTY_ID||STAFF_OVERVIEW_PROPERTY)!==STAFF_OVERVIEW_PROPERTY||!staffOverviewAccess(profile,'staff').pms)return unavailableBarPopulation(date,'RESTRICTED');
 try{return projectBarInHousePopulation(await readCanonicalData<CloudbedsTodaySnapshot>('pms-today',STAFF_OVERVIEW_PROPERTY),now)}catch{return unavailableBarPopulation(date)}
}

export function projectBarGuestYield(week:Pick<ParrotWeekSnapshot,'asOf'|'days'|'coverage'>,population:BarInHousePopulation,now=Date.now()):BarGuestYield{
 const date=barGuestDate(now),day=week.days.find(row=>row.date===date),salesTime=Date.parse(week.asOf);
 const base:BarGuestYield={date,value:null,state:population.state==='RESTRICTED'?'RESTRICTED':'UNAVAILABLE',reason:'Current in-house count unavailable',population,salesAsOf:week.asOf,validUntil:null};
 if(population.state==='RESTRICTED')return{...base,reason:'In-house population access required'};
 const populationExpiry=Date.parse(population.validUntil??'');
 if(population.date!==date||population.state!=='CURRENT'||!Number.isInteger(population.count)||population.count===null||population.count<0||!Number.isFinite(populationExpiry)||populationExpiry<now)return base;
 if(population.count===0)return{...base,reason:'No guests in house; ratio unavailable'};
 if(!day||day.status!=='LIVE'||day.sourceState!=='LIVE'||day.revenue===null||!Number.isFinite(day.revenue)||week.coverage.truncated!==false||!Number.isFinite(salesTime)||salesTime>now||now-salesTime>LIVE_REFRESH_MS||barGuestDate(salesTime)!==date)return{...base,reason:'Current complete net-sales source unavailable'};
 const midnight=Date.parse(`${date}T00:00:00-06:00`)+86_400_000;
 return{...base,value:Math.round((day.revenue/population.count+Number.EPSILON)*100)/100,state:'PROVISIONAL',reason:'Net sales so far ÷ current in-house people',validUntil:new Date(Math.min(salesTime+LIVE_REFRESH_MS,Date.parse(population.validUntil!),midnight-1)).toISOString()};
}
