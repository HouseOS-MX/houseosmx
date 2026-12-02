import {safetyReview} from './guest-case-lifecycle';
import {LATE_CHECKOUT_STANDARD_ID,resolvedRoutineLateCheckout} from './late-checkout-workflow';
import type {Requirement} from './requirement';
import type {GuestCase} from './types';
import {commissioningRoomMoveHistory} from './commissioning-room-move';
import {roomMoveGuestHistory} from './room-move-presentation';
import {retainedNoShowFollowUp,type NoShowCurrentContext} from './no-show-current';

export type GuestCareQueueTreatment='ACTIVE'|'RETAINED_NO_SHOW'|'NEEDS_OBLIGATION_REVIEW'|'CLOSED'|'COMMISSIONING_HISTORY'|'ROOM_MOVE_HISTORY';
/** Projection only: UNKNOWN never becomes cleared, and source status is immutable.
 * Review remains visible and does not affect Requirement or domain protection. */
export function guestCareQueueTreatment(row:GuestCase,linked:Requirement[]=[],context:NoShowCurrentContext={operatingDate:null}):{treatment:GuestCareQueueTreatment;reason:string}{
 if(linked.some(r=>['ASSIGNED','IN_PROGRESS','WAITING_EVIDENCE','WAITING_DEPENDENCY','BLOCKED','DISPUTED','REJECTED'].includes(r.status)))return{treatment:'ACTIVE',reason:'A linked canonical Requirement still records current execution or an unresolved operational blocker.'};
 if(commissioningRoomMoveHistory(row)&&linked.every(r=>r.status==='OPEN'&&!r.assignedPersonId&&!r.evidenceIds.length&&!r.verification&&!r.satisfiedAt&&!r.relatedRequirementIds?.length))return{treatment:'COMMISSIONING_HISTORY',reason:'Owner-retired pre-launch automatic alert. Original case and Requirement history remain unchanged; physical readiness is unconfirmed.'};
 if(roomMoveGuestHistory(row)&&linked.every(r=>r.status==='OPEN'&&!r.assignedPersonId&&!r.evidenceIds.length&&!r.verification&&!r.satisfiedAt&&!r.relatedRequirementIds?.length))return{treatment:'ROOM_MOVE_HISTORY',reason:'Routine recorded assignment move. Original case and physical holds remain unchanged; current bed readiness and Cleaning work are separate, not a duplicate guest acknowledgment.'};
 if(retainedNoShowFollowUp(row,context))return{treatment:'RETAINED_NO_SHOW',reason:'Retained arrival outcome follow-up, not a current physical no-show. The original open case, actions and independent verification remain unchanged.'};
 if(row.status!=='RESOLVED')return{treatment:'ACTIVE',reason:'Guest-care lifecycle remains open.'};
 if(row.containment||row.blockedUnitIds?.length)return{treatment:'ACTIVE',reason:'Physical containment or blocked units remain recorded.'};
 if(row.guestOutcome==='NOT_RECOVERED'||row.followUpStatus==='DUE')return{treatment:'ACTIVE',reason:'Guest recovery or follow-up remains outstanding.'};
 if(row.noShow?.paymentOutcome==='APPROVED_CHARGE_FAILED')return{treatment:'ACTIVE',reason:'Failed no-show payment remains a financial obligation.'};
 if(row.noShow?.inventoryOutcome==='HELD')return{treatment:'ACTIVE',reason:'No-show inventory remains held.'};
 if(safetyReview(row))return{treatment:'NEEDS_OBLIGATION_REVIEW',reason:'Safety classification remains subject to management evidence review; no certainty is inferred from legacy wording.'};
 // A proven routine Late Checkout outcome belongs in history. This does not
 // rewrite UNKNOWN outcomes or clear any independent/current obligation.
 if(resolvedRoutineLateCheckout(row)&&linked.every(requirement=>
  requirement.policy.standardId===LATE_CHECKOUT_STANDARD_ID
  &&['VERIFIED','SUPERSEDED'].includes(requirement.status)
  &&!requirement.policy.independentVerification&&!requirement.relatedRequirementIds?.length
  &&!['HIGH','CRITICAL'].includes(requirement.priority)))
  return{treatment:'CLOSED',reason:'Routine late checkout resolved under the existing Front Desk policy. Outcome and original history retained; no further routine verification is required.'};
 return{treatment:'NEEDS_OBLIGATION_REVIEW',reason:'Source is resolved; complete current-obligation clearance is not established. Original verification and domain protections remain unchanged.'};
}
