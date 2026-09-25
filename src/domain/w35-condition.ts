import type {Requirement,RequirementPolicySnapshot,RequirementPriority} from "@/domain/requirement";
import {requirementKey} from "@/domain/requirement";
import {bathroomConditionStandardV6,stayoverCleanStandardV1} from "@/config/operations/stayover-bathroom";

export type StayoverDisposition="SERVICE_DECLINED"|"DND"|"LIMITED_BY_GUEST_BELONGINGS";
export type BathroomFailureClass=
 |"CLEANLINESS"
 |"SUPPLIES"
 |"FLOOR_CONDITION"
 |"ODOR"
 |"SANITATION_HAZARD"
 |"DRAINAGE"
 |"WATER_SUPPLY"
 |"ACTIVE_LEAK"
 |"FIXTURE_FUNCTION"
 |"ELECTRICAL_SAFETY"
 |"LOCK_SECURITY"
 |"LIGHTING"
 |"VENTILATION"
 |"COSMETIC";

export type BathroomFailureImpact="SERVICE_RECOVERY"|"BLOCKING_MAINTENANCE"|"NON_BLOCKING_MAINTENANCE";

const maintenanceBlocking=new Set<BathroomFailureClass>(["DRAINAGE","WATER_SUPPLY","ACTIVE_LEAK","FIXTURE_FUNCTION","ELECTRICAL_SAFETY","LOCK_SECURITY"]);
const maintenanceNonBlocking=new Set<BathroomFailureClass>(["LIGHTING","VENTILATION","COSMETIC"]);
const serviceRecovery=new Set<BathroomFailureClass>(["CLEANLINESS","SUPPLIES","FLOOR_CONDITION","ODOR","SANITATION_HAZARD"]);

export function bathroomFailureImpact(problemClass:BathroomFailureClass):BathroomFailureImpact{
 if(maintenanceBlocking.has(problemClass))return"BLOCKING_MAINTENANCE";
 if(maintenanceNonBlocking.has(problemClass))return"NON_BLOCKING_MAINTENANCE";
 if(serviceRecovery.has(problemClass))return"SERVICE_RECOVERY";
 throw new Error("Unknown bathroom failure class.");
}

export function bathroomFailurePriority(problemClass:BathroomFailureClass):RequirementPriority{
 if(["SANITATION_HAZARD","ELECTRICAL_SAFETY","LOCK_SECURITY"].includes(problemClass))return"CRITICAL";
 if(maintenanceBlocking.has(problemClass))return"HIGH";
 return"NORMAL";
}

const clean=(value:string)=>value.trim().replace(/\s+/g," ");
export function validateBathroomFailure(input:{location:string;problemClass:BathroomFailureClass;detail:string}){
 const location=clean(input.location),detail=clean(input.detail);
 if(location.length<2)throw new Error("Bathroom location is required.");
 if(detail.length<6)throw new Error("Bathroom condition failure requires a specific observed detail.");
 return{location,detail,problemClass:input.problemClass,impact:bathroomFailureImpact(input.problemClass),priority:bathroomFailurePriority(input.problemClass)};
}

export function validateStayoverDisposition(input:{disposition:StayoverDisposition;note:string}){
 const note=clean(input.note);
 if(note.length<6)throw new Error("Stayover exception requires a specific note describing what prevented the full Standard.");
 const blocker=input.disposition==="DND"?"DND prevented access":input.disposition==="SERVICE_DECLINED"?"Guest declined stayover service":"Guest belongings limited safe access to the service area";
 const recommendedNext=input.disposition==="LIMITED_BY_GUEST_BELONGINGS"?"Re-attempt only the safely accessible condition and leave restricted belongings untouched; re-check later if access changes.":"Respect the guest decision and re-attempt only when the guest permits access or the published operating rule requires another attempt.";
 return{...input,note,blocker,recommendedNext,countsAsStaffFailure:false};
}

export function validateStayoverIndependentVerification(input:{status:Requirement["status"];evidenceIds:string[];independentVerification:boolean;submittedByUserId?:string;verifierUserId:string}){
 if(input.status!=="WAITING_VERIFICATION")throw new Error("Stayover checklist work and inspection evidence must be submitted before independent verification.");
 if(!input.evidenceIds.length)throw new Error("Inspection evidence is required before stayover verification.");
 if(input.independentVerification&&(!input.submittedByUserId||input.submittedByUserId===input.verifierUserId))throw new Error("Independent verification must be completed by a different authorized person than the person who submitted the stayover work.");
 return{allowed:true as const};
}

export const stayoverAcceptancePolicy:RequirementPolicySnapshot={source:"PUBLISHED_STANDARD",standardId:stayoverCleanStandardV1.id,standardVersion:stayoverCleanStandardV1.version,standardTitle:stayoverCleanStandardV1.title,checklistId:"cl-stayover-clean",evidencePolicy:["INSPECTION"],verificationPolicy:"SELF",independentVerification:false,deadlinePolicy:"NONE",escalationPolicy:[]};
export const bathroomAcceptancePolicy:RequirementPolicySnapshot={source:"PUBLISHED_STANDARD",standardId:bathroomConditionStandardV6.id,standardVersion:bathroomConditionStandardV6.version,standardTitle:bathroomConditionStandardV6.title,checklistId:"cl-bathroom-condition",evidencePolicy:["INSPECTION","FUNCTIONAL_TEST"],verificationPolicy:"SELF",independentVerification:false,deadlinePolicy:"NONE",escalationPolicy:[]};

export function bathroomRequirement(input:{id:string;propertyId:string;observationId:string;location:string;problemClass:BathroomFailureClass;detail:string;roomId?:string;createdAt:string}):Requirement{
 const failure=validateBathroomFailure(input);
 const sourceRef=`bathroom-condition:${input.observationId}`;
 const subjectId=input.roomId||`bathroom:${failure.location.toLowerCase().replace(/[^a-z0-9]+/g,"-")}`;
 return{id:input.id,key:requirementKey({propertyId:input.propertyId,source:"STANDARD",sourceRef,subjectType:input.roomId?"ROOM":"OTHER",subjectId,standardId:bathroomAcceptancePolicy.standardId,standardVersion:bathroomAcceptancePolicy.standardVersion}),propertyId:input.propertyId,source:"STANDARD",sourceRef,subjectType:input.roomId?"ROOM":"OTHER",subjectId,observation:`BATHROOM CONDITION FAILURE · ${failure.location} · ${failure.problemClass.replaceAll("_"," ")} · ${failure.detail}`,requiredOutcome:"Bathroom is physically restored to the published acceptable condition and re-checked after any blocking repair.",priority:failure.priority,status:"OPEN",ownerFunction:"Cleaning",roomId:input.roomId,policy:bathroomAcceptancePolicy,evidenceIds:[],createdAt:input.createdAt,updatedAt:input.createdAt};
}

export function stayoverManualRequirement(input:{id:string;propertyId:string;sourceRef:string;roomId:string;observation:string;createdAt:string}):Requirement{
 return{id:input.id,key:requirementKey({propertyId:input.propertyId,source:"CLOUDBEDS",sourceRef:input.sourceRef,subjectType:"ROOM",subjectId:input.roomId,standardId:stayoverAcceptancePolicy.standardId,standardVersion:stayoverAcceptancePolicy.standardVersion}),propertyId:input.propertyId,source:"CLOUDBEDS",sourceRef:input.sourceRef,subjectType:"ROOM",subjectId:input.roomId,roomId:input.roomId,observation:input.observation,requiredOutcome:"Occupied guest space reaches the published stayover acceptance condition without disturbing guest belongings.",priority:"NORMAL",status:"OPEN",ownerFunction:"Cleaning",policy:stayoverAcceptancePolicy,evidenceIds:[],createdAt:input.createdAt,updatedAt:input.createdAt};
}

export function activeBlockingConditionTickets(requirementId:string,tickets:Array<{sourceRequirementId?:string;defectImpact?:"BLOCKING"|"NON_BLOCKING";status:string}>){
 return tickets.filter(ticket=>ticket.sourceRequirementId===requirementId&&ticket.defectImpact==="BLOCKING"&&!['VERIFIED','CLOSED'].includes(ticket.status));
}
