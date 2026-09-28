import {cookies,headers} from "next/headers";
import {hasPermission,hasPropertyAccess,type AccessProfile,type Permission} from "@/config/access/permissions";
import {physicsConfidenceLevels,physicsStatuses,type PhysicsActor, type PhysicsConfidence,type PhysicsStatus} from "@/domain/house-physics";
import {physicsLearningActions,physicsLearningCausalStates,physicsLearningPatternClasses,physicsLearningProposerTypes,type PhysicsLearningAction,type PhysicsLearningCausalState,type PhysicsLearningEvidenceReference,type PhysicsLearningPatternClass,type PhysicsLearningProposerType,type PhysicsLearningState} from "@/domain/house-physics-learning";
import {permissionDenied,resolvedAccessProfileForUser} from "@/server/access-control";
import {sessionUser,type StoredUser} from "@/server/house-store";
import {createLearningCandidate,getLearningCandidate,listLearningCandidateEvents,listLearningCandidates,transitionLearningCandidate} from "@/server/house-physics-learning-store";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const COOKIE="houseos_session",noStore={"cache-control":"no-store"};
type Body=Record<string,unknown>;type Access={user:StoredUser;profile:AccessProfile};
const text=(value:unknown)=>typeof value==="string"?value:"";
const optional=(value:unknown)=>typeof value==="string"&&value.trim()?value:null;
const object=(value:unknown)=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
const array=(value:unknown)=>Array.isArray(value)?value:[];
function enumValue<T extends readonly string[]>(value:unknown,values:T,label:string):T[number]{if(typeof value!=="string"||!values.includes(value))throw new Error(`${label} is invalid.`);return value as T[number]}
function actor(user:StoredUser):PhysicsActor{return{id:user.id,name:user.displayName,role:user.role}}
async function access(permission:Permission):Promise<Access|Response>{const user=await sessionUser((await cookies()).get(COOKIE)?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:noStore});const profile=await resolvedAccessProfileForUser(user);if(!profile||!hasPropertyAccess(profile,PROPERTY_ID))return Response.json({ok:false,error:"Property access required."},{status:403,headers:noStore});if(!hasPermission(profile,permission))return permissionDenied(permission);return{user,profile}}
async function sameOrigin(){const requestHeaders=await headers(),origin=requestHeaders.get("origin");if(!origin)return true;return new URL(origin).host===requestHeaders.get("host")}
const authority=(profile:AccessProfile)=>({canView:hasPermission(profile,"PHYSICS_VIEW"),canPropose:hasPermission(profile,"PHYSICS_PROPOSE"),canStartReview:hasPermission(profile,"PHYSICS_PROPOSE"),canApprove:hasPermission(profile,"PHYSICS_GOVERN")});
const evidence=(value:unknown)=>array(value).map(item=>{const row=object(item);return{canonicalType:"PHYSICS_EVIDENCE_CLASSIFICATION" as const,classificationId:text(row.classificationId),propertyId:text(row.propertyId)}}) satisfies PhysicsLearningEvidenceReference[];

export async function GET(request:Request){const auth=await access("PHYSICS_VIEW");if(auth instanceof Response)return auth;try{const id=new URL(request.url).searchParams.get("id");if(id){const candidate=await getLearningCandidate(PROPERTY_ID,id);if(!candidate)return Response.json({ok:false,error:"Physics learning candidate not found."},{status:404,headers:noStore});return Response.json({ok:true,data:{candidate,events:await listLearningCandidateEvents(PROPERTY_ID,id)},authority:authority(auth.profile)},{headers:noStore})}return Response.json({ok:true,data:await listLearningCandidates(PROPERTY_ID),authority:authority(auth.profile)},{headers:noStore})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Physics learning candidates unavailable."},{status:503,headers:noStore})}}

export async function POST(request:Request){
 if(!await sameOrigin())return Response.json({ok:false,error:"Cross-origin request denied."},{status:403,headers:noStore});
 let body:Body;try{body=await request.json() as Body}catch{return Response.json({ok:false,error:"Valid JSON is required."},{status:400,headers:noStore})}
 const action=text(body.action),permission:Permission=action==="APPROVE_FOR_DRAFT"||action==="REJECT"?"PHYSICS_GOVERN":"PHYSICS_PROPOSE",auth=await access(permission);if(auth instanceof Response)return auth;
 try{
  const who=actor(auth.user);let data:unknown;
  if(action==="CREATE"){
   const window=object(body.observationWindow),conditions=object(body.proposedConditions);
   data=await createLearningCandidate({propertyId:PROPERTY_ID,proposedAction:enumValue(body.proposedAction,physicsLearningActions,"Proposed action") as PhysicsLearningAction,targetPropositionId:optional(body.targetPropositionId),targetVersionId:optional(body.targetVersionId),proposedStatement:optional(body.proposedStatement),proposedConditions:conditions,proposedConfidence:body.proposedConfidence?enumValue(body.proposedConfidence,physicsConfidenceLevels,"Proposed confidence") as PhysicsConfidence:null,proposedStatus:body.proposedStatus?enumValue(body.proposedStatus,physicsStatuses,"Proposed status") as PhysicsStatus:null,sourceCutoff:text(body.sourceCutoff),sourceFingerprint:text(body.sourceFingerprint),observationWindow:{from:text(window.from),to:text(window.to)},patternClassification:enumValue(body.patternClassification,physicsLearningPatternClasses,"Pattern classification") as PhysicsLearningPatternClass,supportingEvidenceReferences:evidence(body.supportingEvidenceReferences),contradictingEvidenceReferences:evidence(body.contradictingEvidenceReferences),ambiguousEvidenceReferences:evidence(body.ambiguousEvidenceReferences),missingEvidence:array(body.missingEvidence).map(text),alternativeExplanations:array(body.alternativeExplanations).map(text),counterexampleReview:text(body.counterexampleReview),confounders:array(body.confounders).map(text),missingVariables:array(body.missingVariables).map(text),selectionBiasReview:text(body.selectionBiasReview),survivorshipBiasReview:text(body.survivorshipBiasReview),temporalStabilityReview:text(body.temporalStabilityReview),sourceCompletenessReview:text(body.sourceCompletenessReview),causalState:enumValue(body.causalState,physicsLearningCausalStates,"Causal state") as PhysicsLearningCausalState,proposalReason:text(body.proposalReason),proposerType:enumValue(body.proposerType||"HUMAN",physicsLearningProposerTypes,"Proposer type") as PhysicsLearningProposerType,proposerActorId:optional(body.proposerActorId)||who.id,atlasAnalysis:optional(body.atlasAnalysis),atlasCritique:optional(body.atlasCritique),reviewState:body.reviewState==="DETECTED"?"DETECTED":"PROPOSED",actor:who});
  }else{
   const id=text(body.id),candidate=await getLearningCandidate(PROPERTY_ID,id);if(!candidate)throw new Error("Physics learning candidate not found.");
   let next:PhysicsLearningState;
   if(action==="START_REVIEW")next="UNDER_REVIEW";else if(action==="APPROVE_FOR_DRAFT")next="APPROVED_FOR_DRAFT";else if(action==="REJECT")next="REJECTED";else if(action==="WITHDRAW")next="WITHDRAWN";else return Response.json({ok:false,error:"Unsupported Physics learning action."},{status:400,headers:noStore});
   if(action==="WITHDRAW"&&candidate.createdBy!==who.id&&!hasPermission(auth.profile,"PHYSICS_GOVERN"))return Response.json({ok:false,error:"Only the candidate proposer or Physics governor may withdraw it."},{status:403,headers:noStore});
   data=await transitionLearningCandidate(PROPERTY_ID,id,next,who,text(body.rationale));
  }
  return Response.json({ok:true,data},{status:201,headers:noStore});
 }catch(error){const message=error instanceof Error?error.message:"Physics learning action failed.",status=/equivalent open/i.test(message)?409:400;return Response.json({ok:false,error:message},{status,headers:noStore})}
}
