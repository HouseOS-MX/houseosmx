export type DobReservationContext={
 type:'SINGLE'|'SHARED'|'UNKNOWN';
 expectedGuests:number|null;
 matchedGuests:number|null;
 unresolvedGuests:number|null;
 explanation:string;
};
const count=(n:unknown):n is number=>Number.isSafeInteger(n)&&Number(n)>=0;
export const unknownDobReservation=():DobReservationContext=>({type:'UNKNOWN',expectedGuests:null,matchedGuests:null,unresolvedGuests:null,explanation:'Saved reservation party size is unavailable. The reason is unknown.'});

/** Presentation metadata from the already accepted PMS membership and identities.
 * Never infer party size from visible names or the unresolved-only reservation list. */
export function buildDobReservationContexts(input:{expectedGuests:number;stays:Array<{reservationID:string;guestCount:number;guestCountEstimated?:boolean}>;accepted:Array<{reservationID:string;state:'PRESENT'|'MISSING'|'UNKNOWN'}>}):Record<string,DobReservationContext>{
 const rows=new Map<string,typeof input.stays>();
 for(const stay of input.stays){if(!stay.reservationID?.trim()||stay.reservationID==='unknown')continue;rows.set(stay.reservationID,[...(rows.get(stay.reservationID)??[]),stay]);}
 const reliable=[...rows.values()].filter(stays=>stays.length===1&&count(stays[0].guestCount)&&stays[0].guestCount>0&&!stays[0].guestCountEstimated);
 const conflict=!count(input.expectedGuests)||reliable.reduce((sum,stays)=>sum+stays[0].guestCount,0)>input.expectedGuests;
 const matched=new Map<string,number>();
 for(const guest of input.accepted)if(guest.state!=='UNKNOWN')matched.set(guest.reservationID,(matched.get(guest.reservationID)??0)+1);
 return Object.fromEntries([...rows].map(([id,stays]):[string,DobReservationContext]=>{
  const matchedGuests=matched.get(id)??0;
  if(conflict||stays.length!==1||!count(stays[0].guestCount)||stays[0].guestCount<1||stays[0].guestCountEstimated)return[id,{...unknownDobReservation(),matchedGuests,explanation:conflict||stays.length!==1?'Saved reservation counts conflict; party size and unresolved allocation are unknown.':stays[0].guestCountEstimated?'Saved party size is estimated; Single or Shared is not established.':'Saved reservation party size is unavailable.'}];
  const expectedGuests=stays[0].guestCount,identityConflict=matchedGuests>expectedGuests;
  return[id,{type:expectedGuests===1?'SINGLE':'SHARED',expectedGuests,matchedGuests:identityConflict?null:matchedGuests,unresolvedGuests:identityConflict?null:expectedGuests-matchedGuests,explanation:identityConflict?'Saved identity counts conflict with party size; matched and unresolved counts are unknown.':'Party size comes from the saved current PMS reservation. Shared does not imply a formal group booking.'}];
 }));
}

/** Old or incompatible detail responses retain an explicit unknown type. */
export function readDobReservationContext(value:DobReservationContext|undefined):DobReservationContext{
 if(!value||!['SINGLE','SHARED','UNKNOWN'].includes(value.type)||typeof value.explanation!=='string')return unknownDobReservation();
 if(value.type==='UNKNOWN')return value.expectedGuests===null&&(value.matchedGuests===null||count(value.matchedGuests))&&value.unresolvedGuests===null?value:unknownDobReservation();
 if(!count(value.expectedGuests)||value.expectedGuests<1||(value.type==='SINGLE')!==(value.expectedGuests===1))return unknownDobReservation();
 if(value.matchedGuests===null&&value.unresolvedGuests===null)return value;
 return count(value.matchedGuests)&&count(value.unresolvedGuests)&&value.matchedGuests+value.unresolvedGuests===value.expectedGuests?value:unknownDobReservation();
}
