import type {TurnoverStandard} from "@/domain/turnover-acceptance";
import type {CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {createTurnoverAcceptanceRecord,type TurnoverAcceptanceCriterionId} from "@/domain/turnover-acceptance";
import {trainingInspectionAllowed, type TurnoverTrainingContext} from './turnover-training';
import type {CloudbedsWorkItem} from './cloudbeds-work';

export type TurnoverVerificationAction="VERIFY"|"REJECT";

const sameActor=(a?:string,b?:string)=>Boolean(a?.trim()&&b?.trim()&&a.trim().toLocaleLowerCase()===b.trim().toLocaleLowerCase());

export function requiresIndependentInspector(current:CloudbedsWorkState,inspector?:string){
 return (current.status==='SUBMITTED'||current.status==='IN_PROGRESS')&&sameActor(current.updatedBy,inspector);
}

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
 training?:{item:CloudbedsWorkItem;context:TurnoverTrainingContext},
 standard?:TurnoverStandard,
):CloudbedsWorkState{
 const trainingInspection=Boolean(training&&trainingInspectionAllowed(training.item,current,training.context,new Date(at)));
 if(current.status!=="SUBMITTED"&&!trainingInspection)throw new Error(`Turnover cannot be ${action==="VERIFY"?"verified":"rejected"} from ${current.status.replaceAll("_"," ")}. It must be SUBMITTED by Cleaning first, or eligible for the scheduled training inspection.`);
 const verifier=actorName.trim();if(!verifier)throw new Error("Verifier identity is required.");
 if(action==="VERIFY"){
  if(requiresIndependentInspector(current,verifier))throw new Error("Independent verification required. The person who submitted or started this turnover cannot release it VERIFIED READY.");
  const acceptance=createTurnoverAcceptanceRecord(acceptanceCriteria,verifier,at,standard);
  return{...current,status:"VERIFIED",verifier,acceptance,rejectionReason:undefined,updatedAt:at,updatedBy:verifier};
 }
 const cleanReason=reason?.trim();if(!cleanReason)throw new Error("Rejection requires the failed acceptance criterion or reason.");
 return{...current,status:"REJECTED",verifier,acceptance:undefined,rejectionReason:cleanReason,updatedAt:at,updatedBy:verifier};
}
