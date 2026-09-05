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

export async function recordLateCheckoutApprovalDecision(input:{scope:string;reservationID:string;guestName?:string;checkoutTime:string;approvedAt?:string;note?:string},user:StoredUser){
  const policy=approvalPolicy("LATE_CHECKOUT");if(!policy)throw new Error("Late-checkout approval policy is not configured.");
  const now=input.approvedAt&&Number.isFinite(Date.parse(input.approvedAt))?input.approvedAt:new Date().toISOString();
  const actor={id:user.id,name:user.displayName};
  const approval=createApproval({
    id:randomUUID(),propertyId:PROPERTY_ID,policyKey:"LATE_CHECKOUT",
    dedupeKey:`LATE_CHECKOUT:${input.scope}:${input.reservationID}:${input.checkoutTime}`,
    subjectType:"RESERVATION",subjectId:input.reservationID,
    requiredDecision:`Approve late checkout until ${input.checkoutTime}${input.guestName?` for ${input.guestName}`:""}.`,
    impact:"The authorized departure expectation changes inside House OS while Cloudbeds remains reservation and physical-stay source of truth.",
    recommendedAction:`Honor the approved checkout time of ${input.checkoutTime}; hold Cleaning until Cloudbeds confirms departure, then preserve the same turnover identity through VERIFIED READY.`,
    noDecisionConsequence:"The normal Cloudbeds departure expectation remains in force.",
    requestedBy:actor,requestedAt:now,dueAt:null,authorityChain:policy.authorityChain,
    metadata:{scope:input.scope,guestName:input.guestName||null,checkoutTime:input.checkoutTime,note:input.note||null},
  });
  const created=await createApprovalRecord(approval,user.displayName);
  const approvalId=created.approval.id;
  if(created.created){
    const approved=await updateApprovalRecord(approvalId,user.displayName,current=>approveApproval(current,actor,now,"Authorized late-checkout decision recorded through the canonical Front Desk control."));
    await appendAuditLedger({actor:user.displayName,action:"APPROVAL_APPROVED",scope:"approvals-v1",target:approvalId,changedKeys:["status"],source:"HOUSE_OS",beforeRevision:created.revision,afterRevision:approved?.revision??created.revision,note:`LATE_CHECKOUT · reservation ${input.reservationID} · ${input.checkoutTime}`});
  }
  return approvalId;
}

/** Legacy compatibility bridge. W3.7 makes new late-checkout writes server-owned,
 * but historical clients and migrations can still be mirrored idempotently. */
export async function mirrorLateCheckoutApprovals(scope:string,beforeState:unknown,afterState:unknown,user:StoredUser){
  if(!scope.startsWith("frontdesk-late-checkout-"))return[];
  const before=record(beforeState),after=record(afterState),createdIds:string[]=[];
  for(const [reservationID,value] of Object.entries(after)){
    const next=late(value),prior=late(before[reservationID]);
    if(!next.checkoutTime||next.checkoutTime===prior.checkoutTime)continue;
    createdIds.push(await recordLateCheckoutApprovalDecision({scope,reservationID,guestName:next.guestName,checkoutTime:next.checkoutTime,approvedAt:next.approvedAt,note:next.note},user));
  }
  return createdIds;
}
