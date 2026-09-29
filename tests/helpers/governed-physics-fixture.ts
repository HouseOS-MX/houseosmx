import {createPhysicsProposal,publishPhysicsVersion,createEvidenceClassification,type PhysicsRegistryEntry} from "@/domain/house-physics";

export const d2Property="8335835769864192";
export const d2Proposition="d2000000-0000-4000-8000-000000000012";
export const d2Version="d2000000-0000-4000-8000-000000000011";
export const d2Cutoff="2026-09-28T18:05:00.000Z";
export const d2Prompt="Are we learning something here about the published House Physics ‘Comparable night pace’, and what argues against that conclusion? Analyze the repeated pattern, supporting evidence, contradiction, ambiguity, missing information, counterexamples, plausible alternative explanations, confounders or bias, whether the observations are truly independent, and the causal boundary. Do not save, submit, persist, record, create, or propose a Learning Candidate. Do not take action.";
export const failedPhysicsQuery="Analyze the published House Physics proposition “Comparable night pace” and its governed evidence, including repeated support, contradiction, ambiguity, missing information, counterexamples, alternative explanations, confounders or bias, observation independence, and causal boundary. Read-only; no action or candidate persistence.";

export function governedPhysicsFixture():PhysicsRegistryEntry[]{
 const actor={id:"fixture-owner",name:"Fixture Owner",role:"Owner"};
 const version=publishPhysicsVersion(createPhysicsProposal({id:d2Version,propositionId:d2Proposition,propertyId:d2Property,propositionKey:"PHYS-D2-001",domain:"Bar",title:"Comparable night pace",statement:"Comparable verified low-pace nights warrant a bounded applicability review.",conditions:{domain:"BAR",metric:"pace",causality:"NOT_ESTABLISHED",independence:"NOT_ESTABLISHED"},status:"SUPPORTED",confidence:"EMERGING",sourceType:"HOSTED_ACCEPTANCE",actor,at:"2026-09-28T18:00:00.000Z"}),actor,"2026-09-28T18:00:00.000Z");
 const classifications=[21,22,23,24,25].map((suffix,index)=>createEvidenceClassification({
  id:`d2000000-0000-4000-8000-0000000000${suffix}`,propertyId:d2Property,version,
  evidenceId:index<3?`d2-comparable-${index}`:"d2-ambiguous",relation:index<2?"SUPPORTS":index===2?"CONTRADICTS":"AMBIGUOUS",
  sourceTruth:index<3?{kind:"NUMBER",value:[12,14,8][index]}:index===3?{kind:"TEXT",value:"initially treated as comparable"}:{kind:"UNKNOWN"},
  sourceType:"HOSTED_ACCEPTANCE",source:"PACKAGE_D2",freshness:index===3?"HISTORICAL":"CURRENT",rationale:"Bounded fixture evidence.",actor,at:`2026-09-28T18:0${index+1}:00.000Z`,
 }));
 classifications[4].supersedesClassificationId=classifications[3].id;
 return[{propositionId:d2Proposition,propositionKey:version.propositionKey,current:version,versions:[version],classifications}];
}
