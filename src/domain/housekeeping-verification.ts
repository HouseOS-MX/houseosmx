import type {CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {createTurnoverAcceptanceRecord,type TurnoverAcceptanceCriterionId} from "@/domain/turnover-acceptance";

export type TurnoverVerificationAction="VERIFY"|"REJECT";

const sameActor=(a?:string,b?:string)=>Boolean(a?.trim()&&b?.trim()&&a.trim().toLocaleLowerCase()===b.trim().toLocaleLowerCase());

/**
 * Independent turnover release gate.
 * Cleaning may submit work, but the submitter may never release the same bed READY.
 * VERIFIED READY additionally requires the complete physical acceptance standard.
 * Rejection is conservative: it keeps the same work item open for rework and records why.
 */
export function applyTurnoverVerification(
 current:CloudbedsWorkState,
 action:TurnoverVerificationAction,
 actorName:string,
 reason?:string,
 at=new Date().toISOString(),
 acceptanceCriteria?:readonly TurnoverAcceptanceCriterionId[],
 actorId?:string,
):CloudbedsWorkState{
 if(current.status!=="SUBMITTED")throw new Error(`Turnover cannot be ${action==="VERIFY"?"verified":"rejected"} from ${current.status.replaceAll("_"," ")}. It must be SUBMITTED by Cleaning first.`);
 const verifier=actorName.trim();if(!verifier)throw new Error("Verifier identity is required.");
 if(action==="VERIFY"){
  if(actorId&&!current.submittedById)throw new Error("Legacy submitter identity is not verified. Reject for rework and submit through the canonical path.");
  if(actorId?(current.submittedById===actorId||current.startedById===actorId):sameActor(current.updatedBy,verifier))throw new Error("Independent verification required. The person who submitted this turnover cannot release it VERIFIED READY.");
  const acceptance=createTurnoverAcceptanceRecord(acceptanceCriteria,verifier,at);
  return{...current,status:"VERIFIED",verifiedById:actorId,verifier,acceptance,rejectionReason:undefined,updatedAt:at,updatedBy:verifier};
 }
 const cleanReason=reason?.trim();if(!cleanReason)throw new Error("Rejection requires the failed acceptance criterion or reason.");
 return{...current,status:"REJECTED",verifiedById:actorId,verifier,acceptance:undefined,rejectionReason:cleanReason,updatedAt:at,updatedBy:verifier};
}
