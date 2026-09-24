import {activeRequirement,type Requirement} from "@/domain/requirement";

export const OPERATING_DATE_SUPERSEDED="OPERATING_DATE_SUPERSEDED" as const;
const GUEST_DATA=/^guest-data-completeness:(\d{4}-\d{2}-\d{2})$/;

export type DatedControlIdentity={controlType:"GUEST_DATA_COMPLETENESS";operatingDate:string};
export type DatedControlProposal={requirement:Requirement;identity:DatedControlIdentity;successorEvidence:string;reason:typeof OPERATING_DATE_SUPERSEDED};

export function datedOperatingControlIdentity(row:Requirement):DatedControlIdentity|null{
 if(row.source!=="SYSTEM"||row.subjectType!=="HOUSE")return null;
 const match=GUEST_DATA.exec(row.sourceRef);if(!match||row.subjectId!==row.sourceRef)return null;
 return{controlType:"GUEST_DATA_COMPLETENESS",operatingDate:match[1]};
}

function downstreamReason(row:Requirement){
 if(row.status!=="OPEN")return`Status ${row.status} may represent unresolved operator work.`;
 if(row.assignedPersonId)return"An operator assignment is still attached.";
 if(row.evidenceIds.length)return"Requirement evidence is attached.";
 if((row.relatedRequirementIds||[]).length)return"Related Requirement history is attached.";
 if(row.eventId||row.maintenanceId||row.guestCaseId||row.roomId)return"A downstream operational record is attached.";
 if(row.policy.source!=="SOURCE_TRUTH")return"The control is not bound to current source truth.";
 return null;
}

export function planDatedRequirementControlRollover(requirements:Requirement[],input:{operatingDate:string;successorEvidence?:string}){
 const active=requirements.filter(activeRequirement),prefixed=active.filter(row=>row.source==="SYSTEM"&&row.sourceRef.startsWith("guest-data-completeness:"));
 const identified=prefixed.map(requirement=>({requirement,identity:datedOperatingControlIdentity(requirement)}));
 const malformed=identified.filter(row=>!row.identity).map(row=>({requirement:row.requirement,reason:"Canonical operating-date identity is malformed or inconsistent."}));
 const dated=identified.filter((row):row is {requirement:Requirement;identity:DatedControlIdentity}=>Boolean(row.identity));
 const current=dated.filter(row=>row.identity.operatingDate===input.operatingDate),previous=dated.filter(row=>row.identity.operatingDate<input.operatingDate),future=dated.filter(row=>row.identity.operatingDate>input.operatingDate);
 const currentEvidence=current.length===1?`Current canonical Requirement ${current[0].requirement.id} (${current[0].requirement.sourceRef})`:current.length===0&&input.successorEvidence?input.successorEvidence:null;
 const successorAmbiguous=current.length>1;
 const proposedClosures:DatedControlProposal[]=[],blocked=[...malformed];
 for(const row of previous){const consequence=downstreamReason(row.requirement);if(!currentEvidence||successorAmbiguous||consequence){blocked.push({requirement:row.requirement,reason:successorAmbiguous?"Multiple current-date controls make successor authority ambiguous.":consequence||"No current-date successor or authoritative current source state is established."});continue;}proposedClosures.push({requirement:row.requirement,identity:row.identity,successorEvidence:currentEvidence,reason:OPERATING_DATE_SUPERSEDED});}
 return{
  safe:!successorAmbiguous&&Boolean(currentEvidence),
  reason:successorAmbiguous?"Multiple active controls exist for the current House date.":currentEvidence?"A single current-date control or authoritative current source state is established.":"No current-date control or authoritative current source state is established.",
  operatingDate:input.operatingDate,
  activeDateScoped:dated.length,
  currentDate:current,
  previousDate:previous,
  futureDate:future,
  proposedClosures,
  blocked,
  excludedActive:active.filter(row=>!prefixed.includes(row)),
 };
}

