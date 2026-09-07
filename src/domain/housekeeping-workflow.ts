import type {CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {applyTurnoverVerification} from "@/domain/housekeeping-verification";
import type {TurnoverAcceptanceCriterionId} from "@/domain/turnover-acceptance";

export type HousekeepingWorkAction="START"|"SUBMIT"|"VERIFY"|"REJECT";

/**
 * Canonical Housekeeping turnover state machine.
 * All human status transitions use this contract whether invoked by Cleaning,
 * Front Desk, or a future client. Persistence/permissions remain server-owned.
 */
export function applyHousekeepingWorkAction(
 current:CloudbedsWorkState,
 action:HousekeepingWorkAction,
 actorName:string,
 reason?:string,
 at=new Date().toISOString(),
 acceptanceCriteria?:readonly TurnoverAcceptanceCriterionId[],
 actorId?:string,
):CloudbedsWorkState{
 const actor=actorName.trim();
 if(!actor)throw new Error("Actor identity is required.");
 if(action==="VERIFY"||action==="REJECT")return applyTurnoverVerification(current,action,actor,reason,at,acceptanceCriteria,actorId);
 if(action==="START"){
  if(current.status!=="OPEN"&&current.status!=="REJECTED")throw new Error(`Turnover cannot start from ${current.status.replaceAll("_"," ")}.`);
  return{...current,status:"IN_PROGRESS",startedById:actorId,submittedById:undefined,verifiedById:undefined,rejectionReason:undefined,verifier:undefined,acceptance:undefined,updatedAt:at,updatedBy:actor};
 }
 if(current.status!=="IN_PROGRESS")throw new Error(`Turnover cannot be submitted from ${current.status.replaceAll("_"," ")}. Start the work first.`);
 return{...current,status:"SUBMITTED",submittedById:actorId,verifiedById:undefined,rejectionReason:undefined,verifier:undefined,acceptance:undefined,updatedAt:at,updatedBy:actor};
}
