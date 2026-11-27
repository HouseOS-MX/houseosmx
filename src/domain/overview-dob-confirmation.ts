import type {StaffOverview} from './staff-overview';
import {frontDeskDobCoverage} from './front-desk-dob-coverage';
import {chooseDobCoverage} from '@/lib/overview-guest-intelligence-client';
import type {CurrentDobCoverage} from '@/server/cloudbeds-dob-population';

export const OVERVIEW_DOB_CONFIRMED='houseos:overview-dob-confirmed';
export type OverviewDobConfirmation={identity:string;propertyId:string;date:string;coverage:CurrentDobCoverage};
/** Display-only confirmation from the existing validated Details request. It
 * grants no action authority, renews no clock and carries no guest records. */
export function confirmedOverviewDob(value:unknown,identity:string,date:string,now:number):CurrentDobCoverage|null{
 if(!value||typeof value!=='object')return null;
 const row=value as OverviewDobConfirmation,c=row.coverage;
 if(row.identity!==identity||row.propertyId!=='8335835769864192'||row.date!==date||!c||c.populationAvailable!==true||typeof c.populationComplete!=='boolean'||!['COMPLETE','PARTIAL','UNAVAILABLE'].includes(c.sourceStatus))return null;
 return frontDeskDobCoverage({date,guestDataCoverage:{dobCoverage:c}} as Parameters<typeof frontDeskDobCoverage>[0],date,now).value;
}
export function withConfirmedOverviewDob(current:StaffOverview|null,confirmation:unknown,identity:string,date:string,now:number):StaffOverview|null{
 const coverage=confirmedOverviewDob(confirmation,identity,date,now);
 if(!current||!coverage||current.propertyId!=='8335835769864192'||(current.calendarDate??current.context.data?.birthdayDate)!==date||current.context.state==='RESTRICTED'||!current.context.data)return current;
 const previous=current.context.data.dobCoverage;
 if(previous&&chooseDobCoverage({dobCoverage:previous},{dobCoverage:coverage}).dobCoverage!==coverage)return current;
 return {...current,context:{...current.context,data:{...current.context.data,dobCoverage:coverage}}};
}
