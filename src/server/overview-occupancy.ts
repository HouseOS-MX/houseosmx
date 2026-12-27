import {getSharedDocumentRaw} from './house-store';
import type {CloudbedsManagementView} from './cloudbeds-management';
import {STAFF_OVERVIEW_PROPERTY} from '@/domain/staff-overview';
import {operatingDateFor} from '@/domain/operating-day';
import {occupancyDays,type OccupancyReading,type OverviewOccupancy} from '@/domain/overview-occupancy';

const count=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;

// A viewer only reads the scheduled snapshot. Never send the financial view to the client.
export async function readOverviewOccupancy(now=new Date()):Promise<OverviewOccupancy|null>{
 const scope='canonical:'+STAFF_OVERVIEW_PROPERTY+':management';
 const doc=await getSharedDocumentRaw(scope);
 const saved=doc?.state as {schemaVersion:number;propertyId:string;domain:string;data:CloudbedsManagementView;source:string;serviceDate:string;syncedAt:string}|undefined;
 const view=saved?.data;
 if(doc?.scope!==scope||saved?.schemaVersion!==1||saved.domain!=='management'||saved.propertyId!==STAFF_OVERVIEW_PROPERTY||
    !view?.ok||view.source!=='CLOUDBEDS_MANAGEMENT'||saved.source!==view.source||
    !view.today?.date||saved.serviceDate!==view.today.date||!Array.isArray(view.forward14))return null;
 const stamp=Math.min(Date.parse(view.asOf),Date.parse(saved.syncedAt));
 if(!Number.isFinite(stamp)||stamp>now.getTime())return null;
 const days:OccupancyReading[]=[];
 for(const {date} of occupancyDays(operatingDateFor(now))){
  // Between midnight and 07:00 CDMX, Cloudbeds' yesterday is still the operating day.
  if(date===view.yesterday?.date){
   const percent=view.yesterday.occupancyPct;
   if(view.yesterday.status!=='UNAVAILABLE'&&typeof percent==='number'&&percent>=0&&percent<=100)
    days.push({date,percent,booked:null,capacity:null});
   continue;
  }
  const today=date===view.today.date;
  const forward=view.forward14.find(day=>day.date===date);
  const day=today?view.today:forward;
  if(!day||day.status==='UNAVAILABLE'||(!today&&day.status!=='LIVE'))continue;
  const booked=day.bookedUnits,capacity=today?view.livePhysicalUnits:forward?.livePhysicalUnits??view.livePhysicalUnits;
  if(!count(booked)||!count(capacity)||!capacity||booked>capacity)continue;
  days.push({date,booked,capacity,percent:Math.round(booked*10000/capacity)/100});
 }
 return days.length?{ok:true,asOf:new Date(stamp).toISOString(),days}:null;
}
