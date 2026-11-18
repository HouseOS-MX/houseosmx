import {dobGuestKey} from "@/server/cloudbeds-dob";
import type {GuestSignal} from "@/server/cloudbeds-guest-intelligence";
import type {CloudbedsTodaySnapshot} from '@/server/cloudbeds';
import type {DobEvidence} from '@/server/cloudbeds-dob';
import {buildDobUnresolvedBreakdown,type DobUnresolvedBreakdown} from '@/domain/dob-unresolved-positions';
import {buildDobReservationContexts,type DobReservationContext} from '@/domain/dob-reservation-context';

/** DOB capture follows authoritative guest state, not scheduled stay boundaries. */
export function isCurrentDobGuest(guest:Pick<GuestSignal,"status">){
 const status=guest.status.trim().toLowerCase().replaceAll("-","_").replaceAll(" ","_");
 return ["checked_in","in_house","inhouse"].includes(status);
}

export function reconcileCurrentDobProfiles(guests:GuestSignal[]):GuestSignal[]{
 const profiles=new Map<string,GuestSignal>();
 for(const guest of guests){
  if(!isCurrentDobGuest(guest))continue;
  const key=dobGuestKey(guest),prior=profiles.get(key);
  if(!prior){profiles.set(key,guest);continue}
  // The latest observed stay segment supplies context; duplicate/extension rows
  // cannot erase a confirmed DOB. Guest ID remains the strongest identity.
  const current=(guest.checkIn??"")>=(prior.checkIn??"")?guest:prior;
  profiles.set(key,{...current,birthDate:current.birthDate||guest.birthDate||prior.birthDate});
 }
 return [...profiles.values()];
}

export type DobPopulation={date:string;asOf:string;expectedGuests:number;authoritative:boolean;stays:Array<{reservationID:string;guestCount:number;guestCountEstimated?:boolean}>};
export type CurrentDobCoverage={
 reservationGuestPositions?:number;duplicateGuestPositions?:number;
 expectedGuests:number;populationAvailable:boolean;populationComplete:boolean;profileRecords:number;profileMissing:number;
 dobKnown:number;dobUnknown:number|null;dobIdentifiedMissing:number;dobUnresolved:number|null;
 dobCoverageStatus:'AVAILABLE'|'PARTIAL'|'UNAVAILABLE';coveragePct:number|null;birthdayAlertsComplete:boolean|null;
 sourceStatus:'COMPLETE'|'PARTIAL'|'UNAVAILABLE';populationAsOf:string|null;dobEvidenceAsOf:string|null;dobAttemptAsOf:string|null;
 sourceObservedPopulation:number|null;reconciliation:'CURRENT_PMS_MEMBERSHIP_WITH_RETAINED_DOB_EVIDENCE';
};
export type CurrentDobProjection={coverage:CurrentDobCoverage;guests:GuestSignal[];missingGuests:GuestSignal[];states:Record<string,'PRESENT'|'MISSING'|'UNKNOWN'>;unresolvedReservations?:DobUnresolvedBreakdown;reservationContexts?:Record<string,DobReservationContext>};

/** The PMS current reservation population supplies the only live denominator.
 * Profile omission is not departure evidence; a complete PMS membership set is. */
export function dobPopulationFromToday(today:CloudbedsTodaySnapshot|null|undefined):DobPopulation|null{
 if(!today||!Array.isArray(today.inHouse)||!Number.isFinite(today.counts?.inHouseGuests)||!today.asOf)return null;
 const stays=today.inHouse.filter(row=>isCurrentDobGuest(row)&&(!row.checkIn||row.checkIn.slice(0,10)<=today.date));
 const ids=new Set(stays.map(row=>row.reservationID));
 const expectedGuests=Math.max(0,today.counts.inHouseGuests);
 const authoritative=ids.size===stays.length&&stays.every(row=>row.reservationID&&row.reservationID!=='unknown'&&!row.guestCountEstimated)&&stays.reduce((sum,row)=>sum+row.guestCount,0)===expectedGuests;
 return{date:today.date,asOf:today.asOf,expectedGuests,authoritative,stays:stays.map(row=>({reservationID:row.reservationID,guestCount:row.guestCount,...(row.guestCountEstimated?{guestCountEstimated:true}:{})}))};
}

/** Reconcile durable DOB evidence against authoritative current PMS membership.
 * Unresolved positions are not captured, but never become invented guest rows. */
export function reconcileCurrentDobCoverage(input:{population:DobPopulation|null;guests:GuestSignal[];evidence?:Record<string,DobEvidence>;source?:{status:'COMPLETE'|'PARTIAL'|'UNAVAILABLE';populationComplete:boolean;observedPopulation:number|null;lastAttemptAt:string;evidenceAsOf?:string|null}}):CurrentDobProjection{
 const {population,source}=input;
 const expectedGuests=population?.expectedGuests??0;
 const sourceStatus=source?.status??'UNAVAILABLE';
 const coverage:CurrentDobCoverage={expectedGuests,populationAvailable:Boolean(population),populationComplete:false,profileRecords:0,profileMissing:expectedGuests,dobKnown:0,dobUnknown:null,dobIdentifiedMissing:0,dobUnresolved:population?expectedGuests:null,dobCoverageStatus:population?'PARTIAL':'UNAVAILABLE',coveragePct:null,birthdayAlertsComplete:null,sourceStatus,populationAsOf:population?.asOf??null,dobEvidenceAsOf:source?.evidenceAsOf??source?.lastAttemptAt??null,dobAttemptAsOf:source?.lastAttemptAt??null,sourceObservedPopulation:source?.observedPopulation??null,reconciliation:'CURRENT_PMS_MEMBERSHIP_WITH_RETAINED_DOB_EVIDENCE'};
 if(!population)return{coverage,guests:[],missingGuests:[],states:{},unresolvedReservations:buildDobUnresolvedBreakdown({total:null,expectedGuests:0,stays:[],accepted:[],candidates:[],identityEvidenceAvailable:false})};
 const memberships=new Map(population.stays.map(stay=>[stay.reservationID,stay.guestCount]));
 const candidates=reconcileCurrentDobProfiles(input.guests).filter(guest=>memberships.has(guest.reservationID)&&(!guest.checkIn||guest.checkIn.slice(0,10)<=population.date));
 const byReservation=new Map<string,GuestSignal[]>();
 for(const guest of candidates){const rows=byReservation.get(guest.reservationID)??[];rows.push(guest);byReservation.set(guest.reservationID,rows);}
 // An overfull reservation does not establish which retained identities remain.
 // Keep its slots unresolved rather than arbitrarily choosing people or clamping a numerator.
 const guests=candidates.filter(guest=>(byReservation.get(guest.reservationID)?.length??0)<=(memberships.get(guest.reservationID)??0));
 const states:CurrentDobProjection['states']={};
 const missingGuests:GuestSignal[]=[];
 for(const guest of guests){
  const key=dobGuestKey(guest);
  const identifiable=Boolean(guest.reservationID&&guest.guestName.trim()&&guest.guestName!=='Guest'&&!/^Guest \d+$/.test(guest.guestName));
  // The operator contract asks whether House OS has a DOB for this named
  // current guest, independently of the latest provider lookup's completeness.
  const state=guest.birthDate?'PRESENT':identifiable?'MISSING':'UNKNOWN';
  states[key]=state;
  if(state==='PRESENT')coverage.dobKnown++;
  if(state==='MISSING')missingGuests.push(guest);
 }
 coverage.profileRecords=guests.length;
 coverage.profileMissing=Math.max(0,expectedGuests-guests.length);
 coverage.dobIdentifiedMissing=missingGuests.length;
 coverage.dobUnresolved=Math.max(0,expectedGuests-coverage.dobKnown-missingGuests.length);
 coverage.populationComplete=population.authoritative&&guests.length===expectedGuests&&guests.every(guest=>guest.guestName.trim()&&guest.guestName!=='Guest'&&!/^Guest \d+$/.test(guest.guestName));
 coverage.dobCoverageStatus=population.authoritative?'AVAILABLE':'PARTIAL';
 coverage.dobUnknown=population.authoritative?expectedGuests-coverage.dobKnown:null;
 coverage.coveragePct=population.authoritative?(expectedGuests?coverage.dobKnown/expectedGuests*100:0):null;
 coverage.birthdayAlertsComplete=coverage.populationComplete&&coverage.dobUnresolved===0?missingGuests.length===0:false;
 const unresolvedReservations=buildDobUnresolvedBreakdown({total:coverage.dobUnresolved,expectedGuests,stays:population.stays,accepted:guests.map(guest=>({reservationID:guest.reservationID,state:states[dobGuestKey(guest)]})),candidates,identityEvidenceAvailable:sourceStatus!=='UNAVAILABLE'});
 const reservationContexts=buildDobReservationContexts({expectedGuests,stays:population.stays,accepted:guests.map(guest=>({reservationID:guest.reservationID,state:states[dobGuestKey(guest)]}))});
 return{coverage,guests,missingGuests,states,unresolvedReservations,reservationContexts};
}
