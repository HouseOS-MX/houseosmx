import type {StaffOverview} from './staff-overview';
import {staffContextSourceState} from './staff-overview';
import {OVERVIEW_DOB_REFRESH_MS} from '@/lib/overview-guest-intelligence-client';

/** Retention never extends birthday authority across midnight or ten minutes. */
export function currentOverviewGuestFacts(data:StaffOverview,calendarDate:string,now:number):StaffOverview{
 const context=data.context.data,evidence=context?.birthdayEvidence,date=context?.birthdayDate??data.calendarDate;
 const age=evidence?.asOf?now-Date.parse(evidence.asOf):NaN;
 const expired=Boolean(date&&date!==calendarDate||evidence?.asOf&&(!Number.isFinite(age)||age<0||age>OVERVIEW_DOB_REFRESH_MS));
 const countryAge=now-Date.parse(data.countries.asOf||'');
 const countries=data.countries.date&&data.countries.date!==calendarDate&&data.countries.state!=='RESTRICTED'?{...data.countries,state:'UNAVAILABLE' as const,data:null}:data.countries.state==='CURRENT'&&Number.isFinite(countryAge)&&countryAge>120_000?{...data.countries,state:'LAST_CONFIRMED' as const}:data.countries;
 if(!expired||!context||evidence?.state==='RESTRICTED')return countries===data.countries?data:{...data,countries};
 return {...data,countries,context:{...data.context,state:staffContextSourceState([data.context.state,'UNAVAILABLE']),data:{...context,birthdays:null,birthdaysTomorrow:null,laterBirthdays:null,birthdayActive:false,dobCoverage:undefined,birthdayEvidence:{state:'UNAVAILABLE',asOf:null,detail:date!==calendarDate?'Birthday calendar date changed; current confirmation unavailable.':'Birthday confirmation expired; current count unavailable.'}}},tomorrow:data.tomorrow?{...data.tomorrow,data:data.tomorrow.data?{...data.tomorrow.data,birthdays:null}:null}:undefined};
}
