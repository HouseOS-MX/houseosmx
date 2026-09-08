import {hasPermission,type AccessProfile} from "@/config/access/permissions";
import type {Requirement} from "@/domain/requirement";
import type {TaskInstance,UiRole} from "@/domain/types";

export function recoveryVerificationPolicyDenial(policy:string,role:string,ownerFunction:string):string|null{
 if(["SELF","PEER","INDEPENDENT"].includes(policy))return null;
 if(policy==="OWNER")return role==="Owner"?null:"This recovery work requires Owner verification.";
 // A named operational role alone does not prove an active MOD assignment.
 if(policy==="MOD"||policy==="SYSTEM")return `This recovery work requires its dedicated ${policy} verification authority.`;
 if(policy==="FUNCTIONAL_LEAD"||policy==="MANAGER"){
  if(role==="Owner"||role==="General Manager"||role==="Operations Manager")return null;
  const leads:Record<string,UiRole>={"Front Desk":"Front Desk Lead",Cleaning:"Cleaning Lead",Bar:"Bar Manager"};
  return leads[ownerFunction]===role?null:"This recovery work requires the governing functional lead.";
 }
 return "The governing recovery verification policy cannot be safely evaluated.";
}

/** Both policies apply. GUEST_CASE_CLOSE never overrides a stricter policy. */
export function recoveryChecklistVerificationDenial(task:TaskInstance,requirement:Requirement,profile:AccessProfile,userId:string,role:string):string|null{
 if(!hasPermission(profile,"GUEST_CASE_CLOSE"))return "Permission required: GUEST_CASE_CLOSE.";
 if(requirement.source!=="GUEST"||requirement.subjectType!=="GUEST_CASE"||requirement.policy.source!=="PUBLISHED_STANDARD"||!requirement.policy.standardId||!requirement.policy.standardVersion||!requirement.policy.checklistId||task.source!=="REQUIREMENT"||task.requirementId!==requirement.id||task.sourceRef!==requirement.id||task.checklistId!==requirement.policy.checklistId||!task.checklistItemId||task.id!==`requirement:${requirement.id}:${task.checklistItemId}`)return "Canonical recovery Requirement and checklist provenance are required.";
 if(["VERIFIED","CANCELLED","SUPERSEDED","BLOCKED","DEFERRED","DISPUTED"].includes(requirement.status))return "This recovery Requirement is not available for verification.";
 if(task.status!=="SUBMITTED")return "Only submitted recovery work can be verified.";
 if(!task.submittedByUserId||!task.performedByUserIds?.length)return "Server-established performer and submitter history is required. Resume and resubmit this work.";
 if(task.submittedByUserId===userId||task.performedByUserIds.includes(userId))return "An independent verifier is required. You performed or submitted this work.";
 for(const policy of [requirement.policy.verificationPolicy,task.verificationPolicy]){
  const denied=recoveryVerificationPolicyDenial(policy,role,requirement.ownerFunction);if(denied)return denied;
 }
 const evidencePolicies=[task.evidencePolicy,...requirement.policy.evidencePolicy];
 if(evidencePolicies.some(policy=>!["NONE","PHOTO","VIDEO","FUNCTIONAL_TEST","INSPECTION"].includes(policy)))return "The governing evidence policy cannot be safely evaluated.";
 if(evidencePolicies.some(policy=>policy!=="NONE")&&!task.evidence?.some(value=>value.trim()))return "Required recovery evidence is missing.";
 return null;
}
