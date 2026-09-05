import {randomUUID} from "node:crypto";
import {approveApproval,createApproval} from "@/domain/approval";
import type {StoredUser} from "@/server/house-store";
import {approvalPolicy} from "@/server/approval-policy";
import {createApprovalRecord,updateApprovalRecord} from "@/server/approval-store";
import {appendAuditLedger} from "@/server/audit-ledger";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
type LateCheckoutRecord={reservationID?:string;guestName?:string;checkoutTime?:string;approvedAt?:string;note?:string};
const record=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
const late=(value:unknown):LateCheckoutRecord=>record(value) as LateCheckoutRecord;

/**
 * Decision 54 bridge for the legacy Front Desk late-checkout surface.
 * The generic shared-state API already enforces LATE_CHECKOUT_APPROVE on writes.
 * Every newly approved/changed late checkout is additionally written to the
 * central Approval ledger so the existing UI cannot bypass W1 provenance.
 */
export async function mirrorLateCheckoutApprovals(scope:string,beforeState:unknown,afterState:unknown,user:StoredUser){
  if(!scope.startsWith("frontdesk-late-checkout-"))return[];
  const policy=approvalPolicy("LATE_CHECKOUT");if(!policy)return[];
  const before=record(beforeState),after=record(afterState),createdIds:string[]=[];
  for(const [reservationID,value] of Object.entries(after)){
    const next=late(value),prior=late(before[reservationID]);
    if(!next.checkoutTime||next.checkoutTime===prior.checkoutTime)continue;
    const now=next.approvedAt&&Number.isFinite(Date.parse(next.approvedAt))?next.approvedAt:new Date().toISOString();
    const actor={id:user.id,name:user.displayName};
    const approval=createApproval({
      id:randomUUID(),propertyId:PROPERTY_ID,policyKey:"LATE_CHECKOUT",
      dedupeKey:`LATE_CHECKOUT:${scope}:${reservationID}:${next.checkoutTime}`,
      subjectType:"RESERVATION",subjectId:reservationID,
      requiredDecision:`Approve late checkout until ${next.checkoutTime}${next.guestName?` for ${next.guestName}`:""}.`,
      impact:"The guest departure expectation changes while Cloudbeds remains the reservation source of truth.",
      recommendedAction:`Honor the explicitly approved checkout time of ${next.checkoutTime}.`,
      noDecisionConsequence:"The normal checkout expectation remains in force.",
      requestedBy:actor,requestedAt:now,dueAt:null,authorityChain:policy.authorityChain,
      metadata:{scope,guestName:next.guestName||null,checkoutTime:next.checkoutTime,note:next.note||null},
    });
    const created=await createApprovalRecord(approval,user.displayName);
    if(!created.created)continue;
    const approved=await updateApprovalRecord(approval.id,user.displayName,current=>approveApproval(current,actor,now,"Authorized late-checkout decision recorded from Front Desk control."));
    createdIds.push(approval.id);
    await appendAuditLedger({actor:user.displayName,action:"APPROVAL_APPROVED",scope:"approvals-v1",target:approval.id,changedKeys:["status"],source:"HOUSE_OS",beforeRevision:created.revision,afterRevision:approved?.revision??created.revision,note:`LATE_CHECKOUT · reservation ${reservationID} · ${next.checkoutTime}`});
  }
  return createdIds;
}
