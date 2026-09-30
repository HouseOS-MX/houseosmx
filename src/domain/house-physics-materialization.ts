import {createPhysicsProposal,createPhysicsVersion,type PhysicsActor,type PhysicsPropositionVersion,type PhysicsRegistryEntry} from "@/domain/house-physics";
import type {PhysicsLearningCandidate} from "@/domain/house-physics-learning";

export type PhysicsNewDescriptors={key:string;domain:string;title:string};
export const physicsMaterializationActions=["NEW","REVISE","RETIRE"] as const;

// Approval is a review decision. Only these three actions have a later draft.
export function assertPhysicsMaterializationCandidate(candidate:PhysicsLearningCandidate){
 if(!physicsMaterializationActions.includes(candidate.proposedAction as typeof physicsMaterializationActions[number]))throw new Error("CHALLENGE and NO_CHANGE are review resolutions and cannot be materialized.");
 if(candidate.reviewState!=="APPROVED_FOR_DRAFT")throw new Error("Materialization requires an approved candidate.");
 if(candidate.resultingDraftVersionId)throw new Error("Learning candidate is already materialized.");
 if(!candidate.reviewerActorId||!candidate.reviewedAt||!candidate.reviewDecisionReason?.trim())throw new Error("Candidate approval provenance is incomplete.");
 if(candidate.proposedAction!=="RETIRE"&&candidate.proposedStatus==="RETIRED")throw new Error("RETIRED output is reserved for RETIRE.");
}

export function validatePhysicsNewDescriptors(value:unknown):PhysicsNewDescriptors{
 if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("NEW requires human-reviewed key, domain and title.");
 const row=value as Record<string,unknown>;
 if(Object.keys(row).some(key=>!["key","domain","title"].includes(key)))throw new Error("Unsupported NEW descriptor.");
 const result={} as PhysicsNewDescriptors;
 for(const key of ["key","domain","title"] as const){if(typeof row[key]!=="string"||!row[key].trim())throw new Error(`NEW ${key} is required.`);result[key]=(row[key] as string).trim()}
 // Existing Physics constructors require trimmed nonempty text, not a key regex.
 return result;
}

// Pure constructor parity for the DB compiler. Never persists or calls Atlas.
export function compilePhysicsLearningDraft(candidate:PhysicsLearningCandidate,entries:PhysicsRegistryEntry[],actor:PhysicsActor,descriptors?:PhysicsNewDescriptors,at?:string):PhysicsPropositionVersion{
 assertPhysicsMaterializationCandidate(candidate);
 const source={sourceType:"LEARNING_CANDIDATE",sourceRef:candidate.id,actor,at};
 if(candidate.proposedAction==="NEW"){
  if(candidate.targetPropositionId||candidate.targetVersionId)throw new Error("NEW cannot target existing Physics.");
  const metadata=validatePhysicsNewDescriptors(descriptors);
  if(entries.some(entry=>entry.versions.some(version=>version.propertyId===candidate.propertyId&&version.propositionKey===metadata.key)))throw new Error("Physics proposition key already exists in this property.");
  return createPhysicsProposal({...source,propertyId:candidate.propertyId,propositionKey:metadata.key,domain:metadata.domain,title:metadata.title,statement:candidate.proposedStatement!,conditions:candidate.proposedConditions,status:candidate.proposedStatus||"PROPOSED",confidence:candidate.proposedConfidence||"UNESTABLISHED"});
 }
 if(descriptors!==undefined)throw new Error("Descriptors are permitted only for NEW.");
 const entry=entries.find(item=>item.propositionId===candidate.targetPropositionId),target=entry?.versions.find(item=>item.id===candidate.targetVersionId);
 const latest=entry?.versions.filter(item=>item.governanceState==="PUBLISHED").sort((a,b)=>b.version-a.version)[0];
 if(!target||target.propertyId!==candidate.propertyId||target.governanceState!=="PUBLISHED"||latest?.id!==target.id)throw new Error("Learning candidate target is stale or mismatched.");
 if(target.status==="RETIRED")throw new Error("D3 cannot reactivate or retire an already retired proposition.");
 if(entry!.versions.some(item=>item.governanceState==="DRAFT"))throw new Error("This proposition already has a pending draft version.");
 if(candidate.proposedAction==="RETIRE")return{...createPhysicsVersion(target,{...source,statement:target.statement,conditions:target.conditions,status:"RETIRED",confidence:target.confidence}),retiredReason:candidate.reviewDecisionReason};
 return createPhysicsVersion(target,{...source,statement:candidate.proposedStatement!,conditions:candidate.proposedConditions,status:candidate.proposedStatus||"PROPOSED",confidence:candidate.proposedConfidence||"UNESTABLISHED"});
}

// Lossless equality for database preconditions, independent of the established
// JavaScript fingerprint serializer. Timestamp spellings compare by instant.
export function physicsDatabaseRowBasis(row:Record<string,unknown>,timestampKeys:readonly string[]){
 return Object.fromEntries(Object.entries(row).map(([key,value])=>{
  if(!timestampKeys.includes(key)||value===null)return[key,value];
  const raw=String(value),date=new Date(raw);
  if(!Number.isFinite(date.getTime()))throw new Error("Canonical timestamp is invalid.");
  const fraction=(raw.match(/\.(\d+)/)?.[1]||"").padEnd(6,"0");
  if(fraction.length>6)throw new Error("Canonical timestamp precision is unsupported.");
  return[key,date.toISOString().replace(/\.\d{3}Z$/,`.${fraction}Z`)];
 }));
}
export const physicsVersionTimestampKeys=["created_at","published_at"] as const;
export const physicsEvidenceTimestampKeys=["observed_at","scheduled_at","actual_observed_at","classified_at"] as const;
export const physicsCandidateTimestampKeys=["source_cutoff","reviewed_at","created_at","updated_at"] as const;
