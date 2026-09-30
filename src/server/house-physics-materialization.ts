import "server-only";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import type {PhysicsLearningCandidate} from "@/domain/house-physics-learning";
import {assertPhysicsMaterializationCandidate,compilePhysicsLearningDraft,physicsDatabaseRowBasis,physicsCandidateTimestampKeys,physicsEvidenceTimestampKeys,physicsVersionTimestampKeys,type PhysicsNewDescriptors} from "@/domain/house-physics-materialization";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import {sessionUser} from "@/server/house-store";
import {candidateFromRow,validateLearningCandidateForPersistence,type CandidateRow} from "@/server/house-physics-learning-store";
import {evidenceFromRow,versionFromRow,projectPhysicsRegistryRows,type EvidenceRow,type VersionRow} from "@/server/house-physics-store";
import {governedPhysicsSourceFingerprint,governedPhysicsSourceView} from "@/server/governed-physics-snapshot";

export type PhysicsMaterializationResult={ok:true;candidateId:string;draftVersionId:string;draftCreatedEventId:string;proposedAction:"NEW"|"REVISE"|"RETIRE";reviewState:"APPROVED_FOR_DRAFT"};

function storage(){const url=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||"").trim().replace(/\/$/,""),key=(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||"").trim();if(!url||!key)throw new Error("Atomic Physics materialization requires managed PostgreSQL storage.");return{url,key}}
async function request<T>(path:string,init:RequestInit={}){
 const {url,key}=storage(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8_000);
 try{const response=await fetch(`${url}/rest/v1/${path}`,{...init,cache:"no-store",signal:controller.signal,headers:{apikey:key,...(!key.startsWith("sb_secret_")?{Authorization:`Bearer ${key}`} : {}),"content-type":"application/json"}});
  const body=await response.json();if(!response.ok)throw new Error(body?.message||"Atomic Physics materialization failed.");return body as T;
 }finally{clearTimeout(timer)}
}

export function materializationSourcePrecondition(candidate:PhysicsLearningCandidate,versions:VersionRow[],evidence:EvidenceRow[]){
 const entries=projectPhysicsRegistryRows(versions.map(versionFromRow),evidence.map(evidenceFromRow));
 const relevant=candidate.proposedAction==="NEW"?entries.filter(entry=>entry.current.governanceState==="PUBLISHED").sort((a,b)=>a.propositionId.localeCompare(b.propositionId)):entries.filter(entry=>entry.propositionId===candidate.targetPropositionId);
 if(candidate.proposedAction!=="NEW"&&(relevant.length!==1||relevant[0].current.id!==candidate.targetVersionId||relevant[0].current.governanceState!=="PUBLISHED"))throw new Error("Learning candidate target is stale or mismatched.");
 const times=relevant.flatMap(entry=>[entry.current.publishedAt,...entry.classifications.filter(item=>item.propositionVersion===entry.current.version).map(item=>item.classifiedAt)]).filter((time):time is string=>Boolean(time));
 if(!times.length)throw new Error("Canonical Physics source is unavailable.");
 const cutoff=new Date(Math.max(...times.map(time=>Date.parse(time)))).toISOString();
 const source= relevant.map(entry=>governedPhysicsSourceView(entry,entry.current,cutoff));
 const fingerprint=governedPhysicsSourceFingerprint(candidate.propertyId,candidate.targetPropositionId,candidate.targetVersionId,source);
 if(Date.parse(candidate.sourceCutoff)!==Date.parse(cutoff)||candidate.sourceFingerprint!==fingerprint)throw new Error("Learning candidate source is stale; provenance cannot be refreshed during materialization.");
 return{entries,basis:{versions:versions.map(row=>physicsDatabaseRowBasis(row,physicsVersionTimestampKeys)).sort((a,b)=>String(a.id).localeCompare(String(b.id))),evidence:evidence.map(row=>physicsDatabaseRowBasis(row,physicsEvidenceTimestampKeys)).sort((a,b)=>String(a.id).localeCompare(String(b.id)))}};
}

export async function materializePhysicsLearningCandidate(propertyId:string,candidateId:string,sessionToken:string|undefined,descriptors?:PhysicsNewDescriptors):Promise<PhysicsMaterializationResult>{
 if(!sessionToken)throw new Error("Authentication required.");
 const user=await sessionUser(sessionToken),profile=user?await resolvedAccessProfileForUser(user):null;
 if(!user||!profile||!hasPropertyAccess(profile,propertyId)||!hasPermission(profile,"PHYSICS_GOVERN")||!hasPermission(profile,"PHYSICS_PROPOSE"))throw new Error("Materialization requires property access, PHYSICS_GOVERN and PHYSICS_PROPOSE.");
 const property=encodeURIComponent(propertyId);
 const rows=await request<CandidateRow[]>(`houseos_physics_learning_candidates?select=*&id=eq.${encodeURIComponent(candidateId)}&property_id=eq.${property}&limit=1`);
 if(rows.length!==1)throw new Error("Learning candidate not found.");
 const candidate=candidateFromRow(rows[0]);assertPhysicsMaterializationCandidate(candidate);
 // Preserve the established registry ordering when timestamps tie: its source
 // fingerprint includes evidence order. The separate DB basis still sorts IDs.
 const [versions,evidence]=await Promise.all([request<VersionRow[]>(`houseos_physics_proposition_versions?select=*&property_id=eq.${property}&order=id.asc`),request<EvidenceRow[]>(`houseos_physics_evidence_classifications?select=*&property_id=eq.${property}&order=classified_at.asc`)]);
 const source=materializationSourcePrecondition(candidate,versions,evidence);
 const dry=await validateLearningCandidateForPersistence({...candidate,reviewState:"PROPOSED",actor:{id:candidate.createdBy,name:candidate.createdByName,role:candidate.createdByRole}});
 if(dry.candidateFingerprint!==candidate.candidateFingerprint)throw new Error("Learning candidate fingerprint does not match its immutable content.");
 compilePhysicsLearningDraft(candidate,source.entries,{id:user.id,name:user.displayName,role:user.role},descriptors);
 // No separate draft/link/event persistence and no memory approximation of a DB
 // transaction. Source equality is rechecked under the RPC's canonical locks.
 const result=await request<PhysicsMaterializationResult>("rpc/houseos_materialize_physics_learning_candidate_draft",{method:"POST",body:JSON.stringify({p_candidate_id:candidate.id,p_property_id:propertyId,p_session_token:sessionToken,p_expected_candidate_fingerprint:candidate.candidateFingerprint,p_expected_source_fingerprint:candidate.sourceFingerprint,p_expected_candidate_basis:physicsDatabaseRowBasis(rows[0],physicsCandidateTimestampKeys),p_expected_source_basis:source.basis,p_new_descriptors:descriptors??null})});
 if(!result?.ok||result.candidateId!==candidate.id||result.proposedAction!==candidate.proposedAction||!result.draftVersionId||!result.draftCreatedEventId||result.reviewState!=="APPROVED_FOR_DRAFT")throw new Error("Materialization returned an invalid canonical result. Reload before retrying.");
 return result;
}
