import {birthdayCalendarDate} from './birthday-activation';
import type {CurrentDobCoverage} from '@/server/cloudbeds-dob-population';
import type {BirthdaySnapshot} from './front-desk-birthdays';
import {BIRTHDAY_FRESH_MS} from './front-desk-birthdays';

export type DobCoverageSnapshot=Pick<BirthdaySnapshot,'date'|'guestDataCoverage'>;
export type FrontDeskDobCoverageView={
 phase:'CURRENT'|'LAST_CONFIRMED'|'INCOMPLETE'|'UNAVAILABLE'|'EXPIRED'|'RESTRICTED';
 value:CurrentDobCoverage|null;
 historical?:CurrentDobCoverage;
 message:string;
};

/** Consume the canonical current-population projection, never the birthday list. */
export function frontDeskDobCoverage(snapshot:DobCoverageSnapshot|null,date:string,now:number,refreshFailed=false):FrontDeskDobCoverageView{
 const unavailable=(message:string,phase:FrontDeskDobCoverageView['phase']='UNAVAILABLE'):FrontDeskDobCoverageView=>({phase,value:null,message});
 if(!snapshot||snapshot.date!==date)return unavailable('DOB coverage unavailable for the current calendar date.');
 const c=snapshot.guestDataCoverage?.dobCoverage;
 if(!c?.populationAvailable||c.dobCoverageStatus!=='AVAILABLE')return unavailable(c?.dobCoverageStatus==='PARTIAL'?'Incomplete current in-house population; DOB coverage unavailable.':'Authoritative current in-house population unavailable.');
 const age=now-Date.parse(c.populationAsOf??'');
 if(!Number.isFinite(age)||age<0)return unavailable('Current in-house population confirmation unavailable.');
 const counts=[c.expectedGuests,c.dobKnown,c.dobUnknown,c.dobIdentifiedMissing,c.dobUnresolved];
 if(counts.some(n=>typeof n!=='number'||!Number.isInteger(n)||n<0)||c.dobKnown+(c.dobUnknown??0)!==c.expectedGuests||c.dobIdentifiedMissing+(c.dobUnresolved??0)!==c.dobUnknown||c.coveragePct===null||!Number.isFinite(c.coveragePct)||Math.abs(c.coveragePct-(c.expectedGuests?c.dobKnown/c.expectedGuests*100:0))>.0001)return unavailable('Canonical DOB coverage is incomplete or inconsistent.');
 if(age>BIRTHDAY_FRESH_MS){
  const historical=c.populationAsOf&&birthdayCalendarDate(c.populationAsOf)===date&&birthdayCalendarDate(new Date(now).toISOString())===date?c:undefined;
  return {...unavailable('Current in-house population confirmation expired.','EXPIRED'),historical};
 }
 const incomplete=!c.populationComplete||c.sourceStatus!=='COMPLETE';
 return{phase:refreshFailed?'LAST_CONFIRMED':incomplete?'INCOMPLETE':'CURRENT',value:c,message:refreshFailed?'Last confirmed coverage · latest refresh unavailable.':incomplete?'Incomplete profile evidence; missing guest profiles have unknown DOB status.':'Confirmed current in-house DOB coverage.'};
}
