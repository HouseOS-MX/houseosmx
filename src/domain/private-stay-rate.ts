import {reportingDates,validServiceDate} from './reporting-period';
import type {AccommodationPerformance} from './accommodation-performance';

export const privateProperty='8335835769864192';
export type StayCharges={sold:number;cents:number};
export type PrivateLedger=ReadonlyMap<string,StayCharges>;
const natural=(x:unknown):x is number=>Number.isSafeInteger(x)&&Number(x)>=0;
const valid=(s:StayCharges)=>natural(s.sold)&&natural(s.cents)&&(s.sold>0||s.cents===0);

// Only service-date room charges (1000), before tax and after embedded discounts.
// Neither the old net ADR nor a rounded daily rate is a valid numerator.
export function privateLedger(input:unknown,today:string):PrivateLedger|null{
  const v=input as {propertyId:string;currency:string;version:number;basis:string;days:unknown[]};
  if(v?.propertyId!==privateProperty||v.currency!=='MXN'||v.version!==1||v.basis!=='CLOUDBEDS_1000_STAY_DATE'||
     !Array.isArray(v.days)||!v.days.length||Object.keys(v).length!==5)return null;
  const rows=new Map<string,StayCharges>();
  for(const entry of v.days){
    if(!Array.isArray(entry)||entry.length!==3)return null;
    const [date,sold,cents]=entry;
    if(typeof date!=='string'||!validServiceDate(date)||date>=today||rows.has(date)||
      !Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||!valid({sold,cents}))return null;
    rows.set(date,{sold,cents});
  }
  return rows;
}

export function stayTotal(rows:(StayCharges|null|undefined)[]):StayCharges|null{
  let sold=0,cents=0;
  if(!rows.length)return null;
  for(const row of rows){
    if(!row||!valid(row))return null;
    sold+=row.sold;cents+=row.cents;
  }
  return valid({sold,cents})?{sold,cents}:null;
}
export const stayAdr=(s:StayCharges|null|undefined)=>s&&valid(s)&&s.sold>0?Math.round(s.cents/s.sold)/100:null;

export function applyStayCharges(m:AccommodationPerformance,charges:StayCharges|null):AccommodationPerformance{
  if(m.propertyId!==privateProperty)return m;
  const stay=m.currency==='MXN'&&m.serviceState==='CLOSED'&&charges&&valid(charges)&&
    (m.private.roomsSold==null||m.private.roomsSold===charges.sold)?charges:null;
  return {...m,private:{...m.private,stay,adr:stayAdr(stay)}};
}

export function pricedAccommodation(m:AccommodationPerformance,ledger:PrivateLedger|null){
  const charges=ledger?stayTotal(reportingDates(m.startDate,m.endDate).map(date=>ledger.get(date))):null;
  return applyStayCharges(m,charges);
}
