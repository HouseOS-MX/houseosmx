import type {GuestCase} from "@/domain/types";

const preciseCreation=(value:string)=>/^\d{4}-\d{2}-\d{2}T/.test(value)&&Number.isFinite(Date.parse(value));

/**
 * Presentation-only separation. It never mutates source status, verifies an
 * original Requirement, or clears any current domain obligation.
 */
export function guestCareQueues(cases:readonly GuestCase[]){
 const active:GuestCase[]=[],needsObligationReview:GuestCase[]=[],completed:GuestCase[]=[];
 for(const row of cases){
  if(row.status!=="RESOLVED"){active.push(row);continue}
  if(!preciseCreation(row.time||""))needsObligationReview.push(row);
  else completed.push(row);
 }
 return{active,needsObligationReview,completed};
}
