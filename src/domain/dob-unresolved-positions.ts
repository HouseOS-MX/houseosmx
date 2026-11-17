export type UnresolvedReservation = {
 reservationID:string;
 expectedGuests:number;
 matchedGuests:number;
 unresolvedGuests:number;
 reason:'CONFLICTING_RECORDS'|'UNIDENTIFIED_PROFILES'|'MISSING_PROFILES'|'EVIDENCE_UNAVAILABLE'|'UNKNOWN';
 explanation:string;
};
export type DobUnresolvedBreakdown = {
 status:'AVAILABLE'|'PARTIAL'|'UNAVAILABLE';
 total:number|null;
 attributed:number;
 unattributed:number|null;
 reservations:UnresolvedReservation[];
 explanation:string|null;
};
const count=(n:unknown):n is number=>Number.isSafeInteger(n)&&Number(n)>=0;
const reference=(s:unknown):s is string=>typeof s==='string'&&Boolean(s.trim())&&s!=='unknown';

/** An identity gap is not a confirmed missing DOB. Old/inconsistent responses
 * retain an explicit unknown breakdown instead of relabelling the whole gap. */
export function dobGapSummary(coverage:{dobUnknown:number|null;dobIdentifiedMissing?:number;dobUnresolved?:number|null}){
 const missing=coverage.dobIdentifiedMissing,profiles=coverage.dobUnresolved;
 return count(missing)&&count(profiles)&&missing+profiles===coverage.dobUnknown
  ?`${missing} missing DOBs · ${profiles} missing guest profiles`
  :`${coverage.dobUnknown??'Unknown'} coverage gaps · breakdown unavailable`;
}

/** Diagnostic allocation only. Membership, DOB availability and the headline total
 * are inputs from the existing coverage calculation, never recomputed here. */
export function buildDobUnresolvedBreakdown(input:{
 total:number|null;expectedGuests:number;
 stays:Array<{reservationID:string;guestCount:number;guestCountEstimated?:boolean}>;
 accepted:Array<{reservationID:string;state:'PRESENT'|'MISSING'|'UNKNOWN'}>;
 candidates:Array<{reservationID:string}>;
 identityEvidenceAvailable:boolean;
}):DobUnresolvedBreakdown{
 const {total}=input;
 const unknown=(explanation:string):DobUnresolvedBreakdown=>({status:total===null?'UNAVAILABLE':'PARTIAL',total,attributed:0,unattributed:total,reservations:[],explanation});
 if(!count(total)||!count(input.expectedGuests))return {...unknown('Current saved population evidence is unavailable.'),status:'UNAVAILABLE',total:null,unattributed:null};
 const multiplicity=new Map<string,number>();
 for(const stay of input.stays)multiplicity.set(stay.reservationID,(multiplicity.get(stay.reservationID)??0)+1);
 const reliable=input.stays.filter(stay=>reference(stay.reservationID)&&multiplicity.get(stay.reservationID)===1&&count(stay.guestCount)&&!stay.guestCountEstimated);
 if(reliable.reduce((sum,row)=>sum+row.guestCount,0)>input.expectedGuests)return unknown('Saved reservation counts conflict with the current population. Attribution is not established; the reason is unknown.');
 const reservations:UnresolvedReservation[]=[];
 for(const stay of reliable){
  const accepted=input.accepted.filter(row=>row.reservationID===stay.reservationID);
  const matchedGuests=accepted.filter(row=>row.state!=='UNKNOWN').length;
  if(matchedGuests>stay.guestCount)return unknown('Saved identity counts conflict with reservation positions. Attribution is not established.');
  const unresolvedGuests=stay.guestCount-matchedGuests;
  if(!unresolvedGuests)continue;
  const candidates=input.candidates.filter(row=>row.reservationID===stay.reservationID).length;
  const unnamed=accepted.filter(row=>row.state==='UNKNOWN').length;
  let reason:UnresolvedReservation['reason']='UNKNOWN';
  let explanation='Remaining positions have no reliably matched saved identity. The reason is unknown.';
  if(candidates>stay.guestCount){reason='CONFLICTING_RECORDS';explanation=`${candidates} saved current identity records exceed ${stay.guestCount} expected positions. The current projection cannot safely choose which records belong.`;}
  else if(unnamed){reason='UNIDENTIFIED_PROFILES';explanation=`${unnamed} saved profile${unnamed===1?' has':'s have'} no usable guest name. The reason for any other unmatched positions is unknown.`;}
  else if(!input.identityEvidenceAvailable){reason='EVIDENCE_UNAVAILABLE';explanation='Saved identity evidence is unavailable. The cause of the remaining unmatched positions is unknown.';}
  else {reason='MISSING_PROFILES';explanation='Additional current guest profiles are missing from House OS saved evidence. Their identities and DOBs remain unknown.';}
  reservations.push({reservationID:stay.reservationID,expectedGuests:stay.guestCount,matchedGuests,unresolvedGuests,reason,explanation});
 }
 reservations.sort((a,b)=>a.reservationID.localeCompare(b.reservationID));
 const attributed=reservations.reduce((sum,row)=>sum+row.unresolvedGuests,0);
 if(attributed>total)return unknown('Saved reservation gaps do not reconcile with the coverage total. Attribution is not established; the reason is unknown.');
 const unattributed=total-attributed;
 return {status:unattributed?'PARTIAL':'AVAILABLE',total,attributed,unattributed,reservations,explanation:unattributed?'These positions cannot be safely attributed to a saved reservation from the available population and identity evidence. The reason is unknown.':null};
}

/** Reject an incompatible/old detail projection without turning unknown into zero. */
export function validDobUnresolvedBreakdown(value:DobUnresolvedBreakdown|undefined,total:number):value is DobUnresolvedBreakdown{
 if(!value||!['AVAILABLE','PARTIAL'].includes(value.status)||value.total!==total||!count(value.attributed)||!count(value.unattributed)||!Array.isArray(value.reservations))return false;
 const ids=new Set<string>();let sum=0;
 for(const row of value.reservations){
  if(!row||!reference(row.reservationID)||ids.has(row.reservationID)||!count(row.expectedGuests)||!count(row.matchedGuests)||!count(row.unresolvedGuests)||row.unresolvedGuests<1||row.matchedGuests+row.unresolvedGuests!==row.expectedGuests||typeof row.explanation!=='string')return false;
  ids.add(row.reservationID);sum+=row.unresolvedGuests;
 }
 return sum===value.attributed&&sum+value.unattributed===total;
}
