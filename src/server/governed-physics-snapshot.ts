import "server-only";
import {createHash} from "node:crypto";
import type {PhysicsPropositionVersion,PhysicsRegistryEntry} from "@/domain/house-physics";
import {stablePhysicsLearningValue} from "@/domain/house-physics-learning";
import {projectAtlasEvidenceState,projectAtlasPhysicsRegistry,deriveAtlasClaimSupportEligibility,deriveAtlasRequiredFindings,type AtlasBoundedClaim,type AtlasClaimSupportEligibility,type AtlasRequiredFinding,type AtlasPhysicsEvidenceView} from "@/domain/atlas-physics-reasoning";

export type GovernedPhysicsSelector={propertyId:string;propositionId:string;versionRowId:string;versionNumber:number;publishedState:"PUBLISHED";cutoff:string;sourceFingerprint:string};
export type GovernedPhysicsSnapshot=GovernedPhysicsSelector&{
 proposition:PhysicsPropositionVersion;
 evidence:Array<AtlasPhysicsEvidenceView&{supersededBy:string[];eligibility:AtlasClaimSupportEligibility}>;
 canonicalClaims:AtlasBoundedClaim[];
 epistemicEligibility:AtlasClaimSupportEligibility[];
 requiredFindings:AtlasRequiredFinding[];
};

// Keep the existing inspection/frozen-package fingerprint representation intact.
// Both inspection and the independent reload derive it from canonical storage.
export function governedPhysicsSourceView(entry:PhysicsRegistryEntry,version:PhysicsPropositionVersion,cutoff:string){
 return{
  propositionId:entry.propositionId,propositionKey:entry.propositionKey,
  current:{id:version.id,propositionId:entry.propositionId,propositionKey:entry.propositionKey,version:version.version,governanceState:version.governanceState,title:version.title,status:version.status,confidence:version.confidence,statement:version.statement,conditions:version.conditions,publishedAt:version.publishedAt,causalConclusion:false},
  evidence:projectAtlasEvidenceState(entry.classifications.filter(item=>item.propositionVersion===version.version),Date.parse(cutoff)).map(item=>({id:item.classification.id,classificationId:item.classification.id,propositionId:entry.propositionId,propositionVersion:version.version,evidenceId:item.classification.evidenceId,relation:item.classification.relation,sourceType:item.classification.sourceType,sourceRef:item.classification.sourceRef,sourceTruth:item.classification.sourceTruth,freshness:item.classification.freshness,classifiedAt:item.classification.classifiedAt,supersedesClassificationId:item.classification.supersedesClassificationId,active:item.active,provenanceState:item.provenanceState,usableAsCurrentFact:item.usableAsCurrentFact,causalConclusion:false})),
 };
}

export function governedPhysicsSourceFingerprint(propertyId:string,propositionId:string|null,versionRowId:string|null,publishedPhysics:ReturnType<typeof governedPhysicsSourceView>[]){
 return createHash("sha256").update(stablePhysicsLearningValue({propertyId,targetPropositionId:propositionId,targetVersionId:versionRowId,publishedPhysics})).digest("hex");
}

export function governedPhysicsSelectorFromInspection(inspection:Record<string,unknown>,expectedPropertyId:string):GovernedPhysicsSelector{
 const published=Array.isArray(inspection.publishedPhysics)?inspection.publishedPhysics as Array<ReturnType<typeof governedPhysicsSourceView>>:undefined;
 const current=published?.length===1?published[0].current:null;
 if(inspection.matchStatus!=="MATCHED"||inspection.evidencePackageComplete!==true||inspection.propertyId!==expectedPropertyId||typeof inspection.resolvedPropositionId!=="string"||!inspection.resolvedPropositionId||typeof inspection.resolvedVersionId!=="string"||!inspection.resolvedVersionId||!current||current.governanceState!=="PUBLISHED"||current.id!==inspection.resolvedVersionId||current.propositionId!==inspection.resolvedPropositionId||published![0].propositionId!==inspection.resolvedPropositionId||!Number.isInteger(current.version)||current.version<1||typeof inspection.sourceCutoff!=="string"||!Number.isFinite(Date.parse(inspection.sourceCutoff))||typeof inspection.sourceFingerprint!=="string"||!/^[a-f0-9]{64}$/.test(inspection.sourceFingerprint))throw new Error("Governed Physics inspection selector is incomplete or mismatched.");
 return Object.freeze({propertyId:expectedPropertyId,propositionId:current.propositionId,versionRowId:current.id,versionNumber:current.version,publishedState:"PUBLISHED",cutoff:inspection.sourceCutoff,sourceFingerprint:inspection.sourceFingerprint});
}

// This is also the provider-preflight entry point: use registry-shaped fixtures,
// never a separately hand-built approximation of canonical claims.
export function buildGovernedPhysicsSnapshot(entries:PhysicsRegistryEntry[],selector:GovernedPhysicsSelector,userRequest:string):GovernedPhysicsSnapshot{
 const fail=(reason:string):never=>{throw new Error(`Governed Physics snapshot rejected: ${reason}.`)};
 if(selector.publishedState!=="PUBLISHED"||!Number.isInteger(selector.versionNumber)||selector.versionNumber<1||!Number.isFinite(Date.parse(selector.cutoff)))fail("invalid publication/version/cutoff selector");
 const matched=entries.filter(entry=>entry.propositionId===selector.propositionId);
 if(matched.length!==1)fail("exact proposition missing or ambiguous");
 const entry=matched[0],versions=entry.versions.filter(version=>version.id===selector.versionRowId);
 if(versions.length!==1)fail("exact version row missing or ambiguous");
 const proposition=versions[0];
 if(proposition.propertyId!==selector.propertyId||proposition.propositionId!==selector.propositionId||proposition.version!==selector.versionNumber)fail("property/proposition/version identity mismatch");
 if(proposition.governanceState!==selector.publishedState||!proposition.publishedAt||!Number.isFinite(Date.parse(proposition.publishedAt)))fail("version is not published");
 const classifications=entry.classifications.filter(item=>item.propositionVersion===selector.versionNumber);
 if(classifications.some(item=>item.propertyId!==selector.propertyId||item.propositionId!==selector.propositionId||!Number.isFinite(Date.parse(item.classifiedAt))))fail("evidence scope or timestamp mismatch");
 if(new Set(classifications.map(item=>item.id)).size!==classifications.length)fail("duplicate evidence identity");
 const cutoff=new Date(Math.max(Date.parse(proposition.publishedAt!),...classifications.map(item=>Date.parse(item.classifiedAt)))).toISOString();
 if(cutoff!==selector.cutoff)fail("source cutoff changed");
 const publishedPhysics=[governedPhysicsSourceView(entry,proposition,cutoff)];
 const fingerprint=governedPhysicsSourceFingerprint(selector.propertyId,selector.propositionId,selector.versionRowId,publishedPhysics);
 if(fingerprint!==selector.sourceFingerprint)fail("source fingerprint changed");
 const projection=projectAtlasPhysicsRegistry([{...entry,current:proposition,versions:[proposition],classifications}],{mode:"CURRENT",now:cutoff});
 const exact=projection.propositions[0];
 if(projection.propositions.length!==1||exact?.selectedVersion.id!==selector.versionRowId||projection.asOf!==selector.cutoff)fail("canonical projection incomplete");
 if(exact.evidenceHistory.length!==classifications.length||!exact.evidenceHistory.some(item=>item.classification.relation==="SUPPORTS"))fail("required governed evidence missing");
 const canonicalClaims=projection.claims,epistemicEligibility=deriveAtlasClaimSupportEligibility(canonicalClaims);
 const evidence=exact.evidenceHistory.map(item=>{
  const eligibility=epistemicEligibility.find(rule=>rule.claimId===item.claimId);
  if(!eligibility)fail("evidence eligibility missing");
  return{...item,supersededBy:classifications.filter(successor=>successor.supersedesClassificationId===item.classification.id).map(successor=>successor.id),eligibility:eligibility!};
 });
 return{...selector,proposition,evidence,canonicalClaims,epistemicEligibility,requiredFindings:deriveAtlasRequiredFindings(userRequest,canonicalClaims)};
}

export function governedPhysicsReasoningBasis(snapshot:GovernedPhysicsSnapshot){
 return{propertyId:snapshot.propertyId,propositionId:snapshot.propositionId,versionRowId:snapshot.versionRowId,versionNumber:snapshot.versionNumber,publishedState:snapshot.publishedState,cutoff:snapshot.cutoff,sourceFingerprint:snapshot.sourceFingerprint,claims:snapshot.canonicalClaims,claimSupportEligibility:snapshot.epistemicEligibility,requiredFindings:snapshot.requiredFindings};
}
