import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import {STAFF_OVERVIEW_PROPERTY} from './staff-overview';

export function canReadOverviewOccupancy(profile:AccessProfile|null){
 return Boolean(profile&&!profile.frontDeskOnly&&hasPropertyAccess(profile,STAFF_OVERVIEW_PROPERTY)&&
  hasPermission(profile,'HOUSE_OVERVIEW_VIEW')&&hasPermission(profile,'HOUSE_MANAGER_DAILY'));
}

export type OccupancyReading={date:string;percent:number;booked:number|null;capacity:number|null};
export type OverviewOccupancy={ok:true;asOf:string;days:OccupancyReading[]};

// Display targets only. The future occupancy standard owns actual Requirements.
export function occupancyDays(operatingDate:string){
 const start=Date.parse(operatingDate+'T00:00:00Z');
 return ['Today','Tomorrow','+2 days','+3 days'].map((label,index)=>{
  const day=new Date(start+index*86400000),weekday=day.getUTCDay();
  const target=index===3?(weekday>=1&&weekday<=4?65:75):90-index*5;
  return {date:day.toISOString().slice(0,10),label,target};
 });
}

export function occupancyIndicator(reading:OccupancyReading,target:number){
 const {percent,booked,capacity}=reading;
 const short=booked===null||capacity===null?null:Math.max(0,Math.ceil(capacity*target/100)-booked);
 const tone=percent>=target?'met':target-percent<=5?'watch':'risk';
 return {short,tone};
}
