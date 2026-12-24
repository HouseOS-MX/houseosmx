import {birthdayCalendarDate} from './birthday-activation';
import type {StaffDobCoverage} from './staff-overview';

// Presentation threshold only. Readers and actions keep their own confirmation rules.
export const CLOUDBEDS_DISPLAY_MS=5*60_000;
export function staleTime(asOf:string|null|undefined,now=Date.now()){
 const stamp=Date.parse(asOf??'');
 if(!Number.isFinite(stamp)||now-stamp<=CLOUDBEDS_DISPLAY_MS)return null;
 return new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit'}).format(stamp);
}

/** An expired roster may supply numbers only. Never return names, IDs or a live cohort. */
export function historicalDob(c:StaffDobCoverage|undefined,date:string,now:number):StaffDobCoverage|undefined{
 if(!c?.populationAsOf||c.dobCoverageStatus!=='AVAILABLE'||!staleTime(c.populationAsOf,now)||
    birthdayCalendarDate(c.populationAsOf)!==date||birthdayCalendarDate(new Date(now).toISOString())!==date)return;
 const {expectedGuests,dobKnown,dobUnknown,dobIdentifiedMissing,dobUnresolved,coveragePct,populationComplete,populationAsOf,dobEvidenceAsOf}=c;
 if([expectedGuests,dobKnown,dobUnknown,dobIdentifiedMissing,dobUnresolved].some(n=>typeof n!=='number'||!Number.isSafeInteger(n)||n<0)||
    dobUnknown==null||dobIdentifiedMissing==null||dobUnresolved==null||dobKnown+dobUnknown!==expectedGuests||
    dobIdentifiedMissing+dobUnresolved!==dobUnknown||typeof populationComplete!=='boolean'||coveragePct==null||
    !Number.isFinite(coveragePct)||Math.abs(coveragePct-(expectedGuests?dobKnown/expectedGuests*100:0))>.0001)return;
 return {expectedGuests,dobKnown,dobUnknown,dobIdentifiedMissing,dobUnresolved,coveragePct,populationComplete,populationAsOf,dobEvidenceAsOf,dobCoverageStatus:'AVAILABLE'};
}

export type HistoricalFlows={date:string;asOf:string;arrivals:number;departures:number;pendingArrivalUnits:number;pendingDepartureUnits:number};
