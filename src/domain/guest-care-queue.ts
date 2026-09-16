import {safetyReview} from './guest-case-lifecycle';
import type {Requirement} from './requirement';
import type {GuestCase} from './types';

export type GuestCareQueueTreatment='ACTIVE'|'NEEDS_OBLIGATION_REVIEW';
/** Projection only: UNKNOWN never becomes cleared, and source status is immutable.
 * Review remains visible and does not affect Requirement or domain protection. */
export function guestCareQueueTreatment(row:GuestCase,linked:Requirement[]=[]):{treatment:GuestCareQueueTreatment;reason:string}{
 if(linked.some(r=>['ASSIGNED','IN_PROGRESS','WAITING_EVIDENCE','WAITING_DEPENDENCY','BLOCKED','DISPUTED','REJECTED'].includes(r.status)))return{treatment:'ACTIVE',reason:'A linked canonical Requirement still records current execution or an unresolved operational blocker.'};
 if(row.status!=='RESOLVED')return{treatment:'ACTIVE',reason:'Guest-care lifecycle remains open.'};
 if(row.containment||row.blockedUnitIds?.length)return{treatment:'ACTIVE',reason:'Physical containment or blocked units remain recorded.'};
 if(row.guestOutcome==='NOT_RECOVERED'||row.followUpStatus==='DUE')return{treatment:'ACTIVE',reason:'Guest recovery or follow-up remains outstanding.'};
 if(row.noShow?.paymentOutcome==='APPROVED_CHARGE_FAILED')return{treatment:'ACTIVE',reason:'Failed no-show payment remains a financial obligation.'};
 if(row.noShow?.inventoryOutcome==='HELD')return{treatment:'ACTIVE',reason:'No-show inventory remains held.'};
 if(safetyReview(row))return{treatment:'NEEDS_OBLIGATION_REVIEW',reason:'Safety classification remains subject to management evidence review; no certainty is inferred from legacy wording.'};
 return{treatment:'NEEDS_OBLIGATION_REVIEW',reason:'Source is resolved; complete current-obligation clearance is not established. Original verification and domain protections remain unchanged.'};
}
