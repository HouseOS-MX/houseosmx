import {activeRequirement,type Requirement} from "@/domain/requirement";

const OPERATIONAL_SOURCE_PREFIXES=["turnover-","arrival-ready-","departure-reconcile-","occupancy-reconcile-"] as const;

export const operationalCloudbedsRequirementSource=(sourceRef:string)=>OPERATIONAL_SOURCE_PREFIXES.some(prefix=>sourceRef.startsWith(prefix));

export type CloudbedsRequirementRefreshEvidence={
 source:"CLOUDBEDS_PMS";
 freshness:"LIVE"|"STALE"|"UNAVAILABLE";
 authoritative:boolean;
 complete:boolean;
 serviceDate:string;
 operatingDate:string;
 refreshedAt:string;
 currentSourceRefs:ReadonlySet<string>;
};

export type CloudbedsRequirementLifecyclePlan={
 safe:boolean;
 reason:string;
 activeCloudbeds:number;
 eligibleOperational:number;
 currentCandidates:number;
 proposedClosures:Requirement[];
 retainedOpen:Requirement[];
 blocked:Requirement[];
 excludedOtherCloudbeds:Requirement[];
 evidence:Omit<CloudbedsRequirementRefreshEvidence,"currentSourceRefs">;
};

export function planCloudbedsRequirementLifecycle(requirements:Requirement[],evidence:CloudbedsRequirementRefreshEvidence):CloudbedsRequirementLifecyclePlan{
 const active=requirements.filter(row=>row.source==="CLOUDBEDS"&&activeRequirement(row));
 const eligible=active.filter(row=>operationalCloudbedsRequirementSource(row.sourceRef));
 const excludedOtherCloudbeds=active.filter(row=>!operationalCloudbedsRequirementSource(row.sourceRef));
 const safe=evidence.freshness==="LIVE"&&evidence.authoritative&&evidence.complete&&evidence.serviceDate===evidence.operatingDate;
 const reason=!evidence.authoritative?"Cloudbeds refresh was not authoritative.":!evidence.complete?"Cloudbeds refresh was incomplete.":evidence.freshness!=="LIVE"?"Cloudbeds refresh was stale or unavailable.":evidence.serviceDate!==evidence.operatingDate?"Cloudbeds service date does not match the House operating date.":"Successful complete authoritative Cloudbeds refresh.";
 const retainedOpen=eligible.filter(row=>evidence.currentSourceRefs.has(row.sourceRef));
 return{safe,reason,activeCloudbeds:active.length,eligibleOperational:eligible.length,currentCandidates:evidence.currentSourceRefs.size,proposedClosures:safe?eligible.filter(row=>!evidence.currentSourceRefs.has(row.sourceRef)):[],retainedOpen,blocked:safe?[]:eligible,excludedOtherCloudbeds,evidence:{source:evidence.source,freshness:evidence.freshness,authoritative:evidence.authoritative,complete:evidence.complete,serviceDate:evidence.serviceDate,operatingDate:evidence.operatingDate,refreshedAt:evidence.refreshedAt}};
}
