import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import {operatingDateFor} from './operating-day';
import {reportingDates,shiftServiceDate} from './reporting-period';

export const inspectionProperty='8335835769864192';
export function canReadBedInspections(profile:AccessProfile|null){
  return !!profile && hasPropertyAccess(profile,inspectionProperty) &&
    hasPermission(profile,'TOOLS_REPORTS') && hasPermission(profile,'REPORT_HOUSEKEEPING_VIEW');
}
export function inspectionDays(start:string,end:string,now:Date){
  if(![start,end].every(date=>/^20\d\d-\d\d-\d\d$/.test(date)&&shiftServiceDate(date,0)===date)
    ||end>operatingDateFor(now)||end<start)throw Error('Choose valid operating dates through today.');
  return reportingDates(start,end,7);
}
export type InspectionEntry={time:string;unit:string;verifier:string;checks:number;nextMorning:boolean};
export type InspectionReport={asOf:string;days:{date:string;rows:InspectionEntry[];missing?:string[]|null}[]};
