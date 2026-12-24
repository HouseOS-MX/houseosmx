import type {AccessProfile,Permission} from '@/config/access/permissions';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import type {OverviewHouseConditionResult,OverviewRequirementSummary} from './overview-house-condition';
import type {WorldGuestMapSummary} from '@/components/WorldGuestMap';
import type {GuestReputationPulse,GuestSignalsPulse} from './guest-experience-pulse';
import type {RoomMapRow} from './overview-room-map';
import type {HouseControlInput} from './house-control';
import type {OverviewOperatingMetric} from './overview-operating-metrics';
import type {TurnoverProgressStats} from './turnover-progress';
import type {BirthdayLastConfirmed} from './birthday-source';

export const STAFF_OVERVIEW_PROPERTY='8335835769864192';
export const STAFF_OVERVIEW_PATH='/operations/staff-overview';
export const isStaffOverviewPath=(path:string)=>path===STAFF_OVERVIEW_PATH||path.startsWith(STAFF_OVERVIEW_PATH+'/');
export type StaffSourceState='CURRENT'|'LAST_CONFIRMED'|'INCOMPLETE'|'UNAVAILABLE'|'RESTRICTED';
export type StaffSection<T>={state:StaffSourceState;asOf:string|null;source:string;data:T|null;date?:string};
export type DailyInspectionSummary={date:string;completed:StaffSection<number>;awaiting:StaffSection<number>};
export type StaffContextEvidence={verifiedEmptyToday?:boolean;state:StaffSourceState;asOf:string|null;detail:string};
export type StaffDobCoverage={expectedGuests:number;dobKnown:number;dobUnknown:number|null;dobIdentifiedMissing?:number;dobUnresolved?:number|null;reservationGuestPositions?:number;duplicateGuestPositions?:number;dobCoverageStatus:'AVAILABLE'|'PARTIAL'|'UNAVAILABLE';coveragePct:number|null;populationComplete:boolean;populationAsOf:string|null;dobEvidenceAsOf:string|null};
export type StaffContext={
 historicalDob?:StaffDobCoverage;
 historicalTurnover?:{date:string;asOf:string;count:number};
 birthdayVerification?:string[]|null;bookedBirthdays?:import('./booked-birthdays').BookedBirthday[];birthdayDate?:string;birthdayCheckAttemptAt?:string;birthdayNames?:string[];birthdayTomorrowNames?:string[];birthdayLastConfirmedNames?:string[];birthdayHistory?:Array<{name:string;reason:string}>;turnovers:number|null;awaitingVerification:number|null;birthdays:number|null;birthdayLastConfirmed?:BirthdayLastConfirmed;verifiedTurnovers?:number|null;remainingTurnovers?:number|null;atRiskTurnovers?:number|null;birthdaysTomorrow?:number|null;laterBirthdays?:number|null;dobCoverage?:StaffDobCoverage;birthdayActive?:boolean;turnoverEvidence?:StaffContextEvidence;verificationEvidence?:StaffContextEvidence;birthdayEvidence?:StaffContextEvidence};
/** Only a complete set of authorized current metric evidence earns CURRENT. */
export function staffContextSourceState(states:StaffSourceState[]):StaffSourceState{
 const relevant=states.filter(s=>s!=='RESTRICTED');
 if(!relevant.length)return 'RESTRICTED';
 if(relevant.every(s=>s==='CURRENT'))return 'CURRENT';
 if(relevant.every(s=>s==='UNAVAILABLE'))return 'UNAVAILABLE';
 if(relevant.every(s=>s==='CURRENT'||s==='LAST_CONFIRMED'))return 'LAST_CONFIRMED';
 return 'INCOMPLETE';
}
export type OperatingPicture={date:string;occupancyPct:number|null;occupiedUnits:number|null;guests:number|null;arrivals:number|null;departures:number|null;metrics?:OverviewOperatingMetric[]};
export type StaffProgramming={id:string;type:'ACTIVITY'|'EVENT';title:string;start:string;end:string;location:string;owner:string;readiness:string;activityBrief?:{source:'PUBLISHED_DATED_BRIEF';propertyId:string;eventId:string;date:string;status:'PUBLISHED';owner:string;personId?:string}};
export type CoverageShift={id:string;personId:string|null;person:string;function:string;position:string;date?:string;start:string;end:string;endDate?:string;activityId?:string;templateSlotId?:string;support?:boolean;active:boolean};
export type StaffCoverage={openings?:import('./schedule-timed-openings').TimedOpening[];scope:'PROPERTY'|'DEPARTMENT'|'OWN';scheduleStatus?:string;shifts:CoverageShift[];weekShifts?:CoverageShift[];cleaningPositions?:Array<{id:string;name:string}>};
export type StaffOverview={
 preflights?:import('./house-preflights').PreflightList;
 /** Only present on an initial progressive read; unresolved sections are loading, never confirmed absence. */
 pendingSections?:Array<keyof Omit<StaffOverview,'pendingSections'>>;
 ok:true;propertyId:string;operatingDate:string;operatingDateConfirmed:boolean;calendarDate?:string;asOf:string;weatherAllowed:boolean;
 condition:StaffSection<OverviewHouseConditionResult&{controls?:HouseControlInput;tone?:'CLEAR'|'WATCH'|'CRITICAL'|'INCOMPLETE';signalCount?:number}>&{guestJourneys?:import('./guest-journeys').GuestJourneys|null;guestJourneysPending?:boolean};
 context:StaffSection<StaffContext>;
 programming:StaffSection<StaffProgramming[]>;tomorrow?:StaffSection<{date:string;birthdayDate?:string;items:StaffProgramming[];birthdays:number|null;birthdayNames?:string[];lastConfirmedBirthdays?:number|null;birthdayEvidence?:StaffContextEvidence}>;coverage:StaffSection<StaffCoverage>;
 countries:StaffSection<WorldGuestMapSummary>;map:StaffSection<RoomMapRow[]>&{inventory?:import('./house-inventory-map').InventoryMap;readinessUnavailable?:boolean;workRevision?:number;verificationPending?:boolean};
 rooftop?:StaffSection<Array<{id:string;name:string;status:string;note:string}>>;
 today:StaffSection<OperatingPicture>;yesterday:StaffSection<OperatingPicture>;
 categoryOccupancy?:{today:StaffSection<OverviewOperatingMetric[]>;yesterday:StaffSection<OverviewOperatingMetric[]>};
 turnoverProgress?:StaffSection<{date:string;stats:TurnoverProgressStats;invalidatedVerified:number}>;
 inspections?:DailyInspectionSummary;
 experience:StaffSection<{reputation:Pick<GuestReputationPulse,'hostelworld'|'reviewCountChange'>|null;signals:GuestSignalsPulse['signals']|null}>;
 priorities:StaffSection<OverviewRequirementSummary>;
};
/** Staff admission grants operational viewing only; House capabilities and all actions stay separate. */
export function staffOverviewAccess(profile:AccessProfile|null,surface:'house'|'staff'='house'){
 const any=(...permissions:Permission[])=>Boolean(profile&&hasPropertyAccess(profile,STAFF_OVERVIEW_PROPERTY)&&permissions.some(p=>hasPermission(profile,p)));
 const operational=surface==='staff'&&any('STAFF_OVERVIEW_VIEW');
 const view=(...permissions:Permission[])=>operational||any(...permissions);
 return {page:any('STAFF_OVERVIEW_VIEW'),condition:view('HOUSE_STATE_VIEW'),weather:view('TODAY_CONTEXT_VIEW'),
  pms:view('HOUSE_OVERVIEW_VIEW','FRONT_DESK_VIEW','LIVING_HOUSE_VIEW','HOUSEKEEPING_VIEW'),
  picture:view('HOUSE_OVERVIEW_VIEW'),turnover:view('TURNOVER_VIEW','HOUSEKEEPING_VIEW'),
  programming:view('EVENTS_VIEW','TOOLS_CALENDAR'),coverage:view('HOUSE_COVERAGE_VIEW'),
  schedule:view('TOOLS','TOOLS_SCHEDULE','SCHEDULE_PROPERTY_VIEW','SCHEDULE_DEPARTMENT_VIEW','SCHEDULE_OWN_VIEW'),
  countries:view('GUEST_VIEW'),birthdays:operational||any('GUEST_VIEW')&&any('GUEST_MOMENTS_VIEW'),map:view('HOUSE_MAP_VIEW'),
  experience:view('HOUSE_OVERVIEW_VIEW'),priorities:view('OPERATIONS_VIEW')};
}
