import {historicalDob} from './cloudbeds-display';
import type {StaffOverview} from './staff-overview';
import {STAFF_OVERVIEW_PROPERTY,staffContextSourceState} from './staff-overview';
import {OVERVIEW_DOB_REFRESH_MS} from '@/lib/overview-guest-intelligence-client';

/** AVAILABLE is projected only from authoritative current PMS membership.
 * Like Front Desk, retained profile evidence does not expire that population. */
function currentDobCoverage(data:StaffOverview,calendarDate:string,now:number){
 const context=data.context.data,c=context?.dobCoverage;
 if(!c||data.propertyId!==STAFF_OVERVIEW_PROPERTY||data.context.state==='RESTRICTED'||context.birthdayEvidence?.state==='RESTRICTED')return undefined;
 if((data.calendarDate??context.birthdayDate)!==calendarDate||context.birthdayDate&&context.birthdayDate!==calendarDate)return undefined;
 const age=now-Date.parse(c.populationAsOf??''),counts=[c.expectedGuests,c.dobKnown,c.dobUnknown];
 if(c.dobCoverageStatus!=='AVAILABLE'||!Number.isFinite(age)||age<0||age>OVERVIEW_DOB_REFRESH_MS||counts.some(n=>typeof n!=='number'||!Number.isInteger(n)||n<0)||c.dobUnknown===null||c.dobKnown+c.dobUnknown!==c.expectedGuests||typeof c.populationComplete!=='boolean')return undefined;
 if(c.coveragePct===null||!Number.isFinite(c.coveragePct)||Math.abs(c.coveragePct-(c.expectedGuests?c.dobKnown/c.expectedGuests*100:0))>.0001)return undefined;
 return c;
}

/** Birthday-list and current-population confirmations have independent lifetimes. */
export function currentOverviewGuestFacts(data:StaffOverview,calendarDate:string,now:number):StaffOverview{
 const context=data.context.data,evidence=context?.birthdayEvidence,date=context?.birthdayDate??data.calendarDate;
 const age=evidence?.asOf?now-Date.parse(evidence.asOf):NaN;
 const expired=Boolean(date&&date!==calendarDate||evidence?.asOf&&(!Number.isFinite(age)||age<0||age>OVERVIEW_DOB_REFRESH_MS));
 const countryAge=now-Date.parse(data.countries.asOf||'');
 const countries=data.countries.date&&data.countries.date!==calendarDate&&data.countries.state!=='RESTRICTED'?{...data.countries,state:'UNAVAILABLE' as const,data:null}:data.countries.state==='CURRENT'&&Number.isFinite(countryAge)&&countryAge>120_000?{...data.countries,state:'LAST_CONFIRMED' as const}:data.countries;
 const coverage=currentDobCoverage(data,calendarDate,now),coverageChanged=coverage!==context?.dobCoverage;
 const past=!coverage&&data.propertyId===STAFF_OVERVIEW_PROPERTY&&data.context.state!=='RESTRICTED'&&evidence?.state!=='RESTRICTED'&&date===calendarDate
  ?historicalDob(context?.dobCoverage??context?.historicalDob,calendarDate,now):undefined;
 const birthdayExpired=expired&&evidence?.state!=='RESTRICTED';
 if(!context||!birthdayExpired&&!coverageChanged)return countries===data.countries?data:{...data,countries};
 const sameDate=date===calendarDate&&Number.isFinite(age)&&age>=0;
 const positive=(context.birthdays??0)>0||(context.birthdaysTomorrow??0)>0||(context.laterBirthdays??0)>0;
 const birthdayLastConfirmed=sameDate?context.birthdayLastConfirmed??(positive&&evidence?.asOf?{date:calendarDate,asOf:evidence.asOf,today:context.birthdays,tomorrow:context.birthdaysTomorrow??null,later:context.laterBirthdays??null,upcoming:null}:undefined):undefined;
 const birthdayEvidence={state:birthdayLastConfirmed?'LAST_CONFIRMED' as const:'UNAVAILABLE' as const,asOf:sameDate?evidence?.asOf??null:null,detail:sameDate?'Birthday confirmation expired; last confirmed birthdays only. Current counts are unknown.':'Birthday calendar date changed; current confirmation unavailable.'};
 return {...data,countries,context:{...data.context,state:staffContextSourceState([data.context.state,birthdayExpired?birthdayEvidence.state:'UNAVAILABLE']),data:{...context,dobCoverage:coverage,historicalDob:past,...(birthdayExpired?{birthdays:null,birthdaysTomorrow:null,laterBirthdays:null,birthdayActive:false,birthdayNames:undefined,birthdayLastConfirmedNames:sameDate?context.birthdayLastConfirmedNames??context.birthdayNames:undefined,birthdayLastConfirmed,birthdayEvidence}:{})}},tomorrow:birthdayExpired&&data.tomorrow?{...data.tomorrow,data:data.tomorrow.data?{...data.tomorrow.data,birthdays:null,lastConfirmedBirthdays:birthdayLastConfirmed?.tomorrow??null,birthdayEvidence}:null}:data.tomorrow};
}
