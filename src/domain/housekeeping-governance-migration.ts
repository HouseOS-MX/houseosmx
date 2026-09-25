import {activeRequirement,type Requirement} from "@/domain/requirement";

export interface HousekeepingGovernanceMigrationEvidence{
  source:"CLOUDBEDS_PMS";
  serviceDate:string;
  operatingDate:string;
  freshness:"LIVE"|"STALE"|"UNAVAILABLE";
  authoritative:boolean;
  complete:boolean;
  refreshedAt:string;
}

export interface HousekeepingGovernanceMigrationPlan{
  safe:boolean;
  reason:string;
  evidence:HousekeepingGovernanceMigrationEvidence;
  stayoverRuleControls:Requirement[];
  currentUnboundTurnover:Requirement[];
  create:Requirement[];
  supersede:Requirement[];
  terminalize:Requirement[];
  ambiguous:string[];
  preserved:{guest:number;sourceTruth:number;historical:number;unrelatedActive:number};
}

export function planHousekeepingGovernanceMigration(input:{requirements:Requirement[];turnoverCandidates:Requirement[];stayoverCandidates:Requirement[];evidence:HousekeepingGovernanceMigrationEvidence;sourceIssues?:string[]}):HousekeepingGovernanceMigrationPlan{
  const active=input.requirements.filter(activeRequirement);
  const controls=active.filter(row=>row.source==="SYSTEM"&&row.sourceRef==="operating-rule:stayover");
  const governed=[...input.turnoverCandidates,...input.stayoverCandidates];
  const bySource=new Map<string,Requirement[]>();
  for(const candidate of governed)bySource.set(candidate.sourceRef,[...(bySource.get(candidate.sourceRef)||[]),candidate]);
  const ambiguous=[...(input.sourceIssues||[]),...[...bySource].filter(([,rows])=>rows.length!==1).map(([sourceRef,rows])=>`${sourceRef} produced ${rows.length} governed successors.`)];
  const unbound=active.filter(row=>row.source==="CLOUDBEDS"&&row.policy.source!=="PUBLISHED_STANDARD"&&input.turnoverCandidates.some(candidate=>candidate.sourceRef===row.sourceRef));
  for(const [sourceRef,rows] of new Map(unbound.map(row=>[row.sourceRef,unbound.filter(candidate=>candidate.sourceRef===row.sourceRef)]))){if(rows.length!==1)ambiguous.push(`${sourceRef} has ${rows.length} active unbound turnover Requirements.`);}
  if(controls.length>1)ambiguous.push(`operating-rule:stayover has ${controls.length} active controls.`);
  const existingKeys=new Set(input.requirements.map(row=>row.key));
  const create=governed.filter(row=>!existingKeys.has(row.key)&&!ambiguous.some(issue=>issue.startsWith(row.sourceRef)));
  const safe=input.evidence.freshness==="LIVE"&&input.evidence.authoritative&&input.evidence.complete&&input.evidence.serviceDate===input.evidence.operatingDate&&ambiguous.length===0;
  const selected=new Set([...unbound,...controls].map(row=>row.id));
  return{
    safe,
    reason:safe?"Complete authoritative current truth supports a deterministic governance migration.":ambiguous[0]||"Cloudbeds source truth is not complete, authoritative, live and date-aligned.",
    evidence:input.evidence,
    stayoverRuleControls:controls,
    currentUnboundTurnover:unbound,
    create,
    supersede:unbound,
    terminalize:controls,
    ambiguous,
    preserved:{
      guest:input.requirements.filter(row=>row.source==="GUEST").length,
      sourceTruth:input.requirements.filter(row=>row.policy.source==="SOURCE_TRUTH"&&!selected.has(row.id)).length,
      historical:input.requirements.filter(row=>!activeRequirement(row)).length,
      unrelatedActive:active.filter(row=>!selected.has(row.id)).length,
    },
  };
}
