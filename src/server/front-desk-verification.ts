import {hasPermission,type AccessProfile} from "@/config/access/permissions";
import type {TaskInstance} from "@/domain/types";

export function frontDeskVerificationDenial(task:TaskInstance,profile:AccessProfile,userId:string):string|null{
 if(!hasPermission(profile,"FRONT_DESK_VERIFY"))return "Permission required: FRONT_DESK_VERIFY.";
 if(task.role!=="RECEPTION"||!["SEED","MANUAL","PUBLISHED_ROSTER","GENERATED_PLAN"].includes(task.source||"")||task.requirementId||!["SELF","PEER","FUNCTIONAL_LEAD","INDEPENDENT"].includes(task.verificationPolicy))return "This work requires its own stricter verification workflow.";
 if(task.status!=="SUBMITTED")return "Only submitted work can be verified.";
 if(!task.submittedByUserId||!task.performedByUserIds?.length)return "The performer and submitter must be established by the server before verification. Resume and resubmit this work.";
 if(task.submittedByUserId===userId||task.performedByUserIds.includes(userId))return "An independent verifier is required. You performed or submitted this work.";
 if(task.evidencePolicy!=="NONE"&&!task.evidence?.some(value=>value.trim()))return "Required evidence is missing.";
 return null;
}
