import {reportingDates} from './reporting-period';
import {validNationalityDate} from './nationality-history';

export type DobCounts = {guests:number; captured:number; missing:number; unknown:number};
export type HouseDob = DobCounts & {
  observedAt:string; partial:boolean; source:'BRIEF'|'CURRENT';
};
export type DobDay = DobCounts & {
  date:string; observedAt:string|null; bookings:number|null; unmatched:number|null;
  partial:boolean; inHouse:HouseDob|null; auditUnavailable?:boolean;
};
export function dobDates(start:string,end:string,today:string){
  if(!validNationalityDate(start)||!validNationalityDate(end)||start>end||end>today)
    throw Error('Choose valid dates in order, through today.');
  return reportingDates(start,end,31);
}
export function captureRate(captured:number,guests:number){
  return guests ? (100*captured/guests).toFixed(1)+'%' : '—';
}
export function dobTotals(days:DobCounts[]){
  return days.reduce((sum,d)=>({
    guests:sum.guests+d.guests,captured:sum.captured+d.captured,
    missing:sum.missing+d.missing,unknown:sum.unknown+d.unknown
  }),{guests:0,captured:0,missing:0,unknown:0});
}
