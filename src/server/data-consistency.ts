import {getCanonicalCloudbedsFinance,getCanonicalCloudbedsGuests,getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {getCloudbedsOperationsQueue} from "@/server/cloudbeds-operations";

export type ConsistencyCheck={key:string;ok:boolean;expected:string;actual:string;consumers:string[]};
export type DataConsistencyReport={ok:true;consistent:boolean;asOf:string;checks:ConsistencyCheck[];summary:{passed:number;failed:number}};
const sameNumber=(a:number|null|undefined,b:number|null|undefined)=>a===b||(a!=null&&b!=null&&Math.abs(a-b)<0.01);

export function verifyCanonicalConsistency(input:{
  pms:{date:string;asOf:string;counts:{occupancyPct:number;bookedUnits:number;availableUnits:number;arrivals:number;departures:number}};
  finance:{date:string;operations:{occupancyPct:number;bookedUnits:number;availableUnits:number}};
  guests:{date:string};
  operations:{date:string;asOf:string;counts:{arrivals:number;departures:number}};
}){
  const checks:ConsistencyCheck[]=[
    {key:"service_date.finance",ok:input.pms.date===input.finance.date,expected:input.pms.date,actual:input.finance.date,consumers:["Financial health","Financial pulse","Daily briefing"]},
    {key:"service_date.guests",ok:input.pms.date===input.guests.date,expected:input.pms.date,actual:input.guests.date,consumers:["Guest intelligence","Daily briefing"]},
    {key:"service_date.operations",ok:input.pms.date===input.operations.date,expected:input.pms.date,actual:input.operations.date,consumers:["Housekeeping","Command center","Daily briefing"]},
    {key:"occupancy",ok:sameNumber(input.pms.counts.occupancyPct,input.finance.operations.occupancyPct),expected:String(input.pms.counts.occupancyPct),actual:String(input.finance.operations.occupancyPct),consumers:["House overview","Financial health","Financial pulse","Daily briefing","Command center"]},
    {key:"booked_units",ok:input.pms.counts.bookedUnits===input.finance.operations.bookedUnits,expected:String(input.pms.counts.bookedUnits),actual:String(input.finance.operations.bookedUnits),consumers:["House overview","Financial health","Financial pulse","Daily briefing"]},
    {key:"available_units",ok:input.pms.counts.availableUnits===input.finance.operations.availableUnits,expected:String(input.pms.counts.availableUnits),actual:String(input.finance.operations.availableUnits),consumers:["House overview","Financial pulse","Daily briefing"]},
    {key:"arrivals",ok:input.pms.counts.arrivals===input.operations.counts.arrivals,expected:String(input.pms.counts.arrivals),actual:String(input.operations.counts.arrivals),consumers:["House overview","Housekeeping","Command center","Daily briefing"]},
    {key:"departures",ok:input.pms.counts.departures===input.operations.counts.departures,expected:String(input.pms.counts.departures),actual:String(input.operations.counts.departures),consumers:["House overview","Housekeeping","Command center","Daily briefing"]},
    {key:"operations_snapshot",ok:input.pms.asOf===input.operations.asOf,expected:input.pms.asOf,actual:input.operations.asOf,consumers:["Housekeeping","Command center","Daily briefing"]},
  ];
  return{consistent:checks.every(check=>check.ok),checks,summary:{passed:checks.filter(check=>check.ok).length,failed:checks.filter(check=>!check.ok).length}};
}

export async function getDataConsistencyReport():Promise<DataConsistencyReport>{
  const [pmsResult,financeResult,guestResult,operations]=await Promise.all([getCanonicalCloudbedsToday(),getCanonicalCloudbedsFinance(),getCanonicalCloudbedsGuests(),getCloudbedsOperationsQueue()]);
  const result=verifyCanonicalConsistency({pms:pmsResult.data,finance:financeResult.data,guests:guestResult.data,operations});
  return{ok:true,consistent:result.consistent,asOf:new Date().toISOString(),checks:result.checks,summary:result.summary};
}
