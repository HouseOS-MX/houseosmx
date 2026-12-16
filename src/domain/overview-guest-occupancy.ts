import type {AccommodationPerformance} from './accommodation-performance';
import {assessAccommodationKpi,kpiCalendarDate,KPI_PROPERTY} from './overview-kpi-performance';
import type {OverviewOperatingMetric} from './overview-operating-metrics';

function category(sold:number|null, capacity:number|null, rate:number|null){
 if(sold==null||capacity==null||rate==null||!Number.isSafeInteger(sold)||!Number.isSafeInteger(capacity)||
    capacity<=0||sold<0||sold>capacity||!Number.isFinite(rate)||rate<0||rate>100)return null;
 // Cloudbeds may round a displayed category to hundredths of a percentage point.
 return Math.abs(sold/capacity*100-rate)<=0.005000001?{sold,capacity}:null;
}

/** One sold dorm bed or one sold private room counts as one guest unit. */
export function guestOccupancy(model:AccommodationPerformance|undefined,date:string,period:'TODAY'|'YESTERDAY',sourceState:string,now=new Date()):OverviewOperatingMetric{
 const open=period==='TODAY';
 const stamp=model?.asOf,local=stamp?kpiCalendarDate(stamp):null;
 const valid=model?.schemaVersion===2&&model.reportId===110&&model.propertyId===KPI_PROPERTY&&model.currency==='MXN'&&
   model.startDate===date&&model.endDate===date&&model.serviceState===(open?'OPEN':'CLOSED')&&
   model.coverage?.days===1&&(model.freshness==='CURRENT'||model.freshness==='LAST_CONFIRMED')&&stamp&&Date.parse(stamp)<=now.getTime()&&
   local&&(open?local===date:local>date);
 const dorm=valid&&model.dorm?category(model.dorm.soldAccommodations,model.dorm.sourceCapacity,model.dorm.occupancyPct):null;
 const rooms=valid&&model.private?category(model.private.roomsSold,model.private.sourceCapacity,model.private.occupancyPct):null;
 const total=dorm&&rooms?{sold:dorm.sold+rooms.sold,capacity:dorm.capacity+rooms.capacity}:null;
 const actual=total?total.sold/total.capacity*100:null;
 const current=sourceState==='CURRENT'&&model?.freshness==='CURRENT';
 const assessment=assessAccommodationKpi('Occupancy',date,actual,{
   source:'Cloudbeds dorm beds and private rooms',date,asOf:valid?stamp:null,
   freshness:current?'CURRENT':'LAST_CONFIRMED',phase:open?'PROVISIONAL':'CLOSED',
   complete:Boolean(total&&model?.completeness==='COMPLETE'&&model.coverage.dormComplete&&model.coverage.privateComplete&&!model.issues?.length)
 },period,now);
 return {label:'Occupancy',value:actual==null?'Pending':actual.toFixed(2)+'%',assessment,
   meta:total?`${total.sold}/${total.capacity} sold · Dorm beds + private rooms${open?' · Provisional':''}${current?'':' · Last confirmed'}`
     :'Awaiting matching dorm and private counts'};
}
