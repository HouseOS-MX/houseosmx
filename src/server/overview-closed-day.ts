import type {CanonicalResult} from './canonical-data';
import type {OperatingPicture,StaffSection} from '@/domain/staff-overview';
import {assessAccommodationKpi,assessUntargetedOverviewMetric,type KpiEvidence} from '@/domain/overview-kpi-performance';

export const guestDayDomain=(date:string)=>'overview-guest-day-v1-'+date;
export const guestDaySource='CLOUDBEDS_ROOM_STAYS';
type Counts={date:string;propertyId:string;guests:number;arrivals:number;departures:number};
type Report={date:string;source:string;status:string;today?:{occupancyPct?:number}};

/** House only. Return aggregate evidence, never revenue or individual stays. */
export function closedDayPicture(date:string,property:string,rows:Map<string,CanonicalResult<unknown>>|null,now=new Date()):StaffSection<OperatingPicture>{
 const close=Date.parse(date+'T00:00:00-06:00')+86400000;
 function verified<T>(domain:string,source:string){
  const row=rows?.get(domain),sync=row?.sync,stamp=Date.parse(sync?.syncedAt??'');
  if(!sync||sync.scope!=='canonical:'+property+':'+domain||sync.domain!==domain||sync.source!==source||sync.serviceDate!==date||!(stamp>=close&&stamp<=now.getTime()))return null;
  return {data:row?.data as T,at:sync.syncedAt};
 }
 const report=verified<Report>('reporting-'+date,'CLOUDBEDS_REPORTING');
 const stays=verified<Counts>(guestDayDomain(date),guestDaySource);
 const daily=report?.data,counts=stays?.data,pct=daily?.today?.occupancyPct;
 const occupancyPct=daily?.date===date&&daily.source==='CLOUDBEDS_DAILY_FINANCIAL'&&daily.status==='LIVE'&&typeof pct==='number'&&pct>=0&&pct<=100?pct:null;
 const count=(key:'guests'|'arrivals'|'departures')=>counts?.propertyId===property&&counts.date===date&&Number.isSafeInteger(counts[key])&&counts[key]>=0?counts[key]:null;
 const guests=count('guests'),arrivals=count('arrivals'),departures=count('departures');
 const evidence=(source:string,at:string|null):KpiEvidence=>({source,date,asOf:at,freshness:at?'COMPLETE':'UNAVAILABLE',complete:!!at,phase:'CLOSED'});
 const occupancySource='Cloudbeds Daily Financial · property occupancy';
 const staySource='Cloudbeds · completed calendar day';
 const metrics=[
  {label:'Occupancy',value:occupancyPct===null?'Pending':occupancyPct.toFixed(2)+'%',meta:occupancySource,assessment:assessAccommodationKpi('Occupancy',date,occupancyPct,evidence(occupancySource,occupancyPct!==null?report!.at:null),'YESTERDAY',now)},
  ...([['Guests in house',guests,'Guests staying overnight'],['Arrivals today',arrivals,'Guests checked in'],['Departures today',departures,'Guests checked out']] as const).map(([label,value,meta])=>({
   label:label.replace(' today',''),value:value===null?'Pending':String(value),meta:value===null?'Waiting for Cloudbeds':meta,
   assessment:assessUntargetedOverviewMetric(label,date,value,evidence(staySource,value!==null?stays!.at:null))
  }))
 ];
 const complete=[occupancyPct,guests,arrivals,departures].every(v=>v!==null);
 const timestamps=[occupancyPct!==null?report?.at:null,guests!==null?stays?.at:null].filter((v):v is string=>!!v);
 return {data:{date,occupancyPct,occupiedUnits:null,guests,arrivals,departures,metrics},state:complete?'CURRENT':timestamps.length?'INCOMPLETE':'UNAVAILABLE',source:'Cloudbeds · '+date,asOf:timestamps.sort()[0]??null};
}
