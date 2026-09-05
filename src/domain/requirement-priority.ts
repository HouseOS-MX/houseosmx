import type {Requirement} from "@/domain/requirement";
import type {RequirementLifecycleControl} from "@/domain/requirement-lifecycle";

export type RequirementSequenceClass=1|2|3|4|5|6;
export type RequirementSequence={class:RequirementSequenceClass;label:string;reason:string;deadlineAt:number|null;ageMinutes:number;dependencyCount:number};

const deadlineAt=(value:string|undefined)=>{if(!value)return null;const parsed=Date.parse(value);return Number.isFinite(parsed)?parsed:null;};
const ageMinutes=(createdAt:string,now:number)=>{const parsed=Date.parse(createdAt);return Number.isFinite(parsed)?Math.max(0,Math.floor((now-parsed)/60_000)):0;};
export function requirementSequence(requirement:Requirement,control?:RequirementLifecycleControl|null,now=Date.now()):RequirementSequence{
 const deadline=deadlineAt(requirement.deadline),dependencies=control?.dependencyIds.length||0;
 if(requirement.priority==="CRITICAL")return{class:1,label:"CRITICAL CONSEQUENCE",reason:"CRITICAL operating obligation; protected ahead of lower-consequence work.",deadlineAt:deadline,ageMinutes:ageMinutes(requirement.createdAt,now),dependencyCount:dependencies};
 if(requirement.source==="GUEST"&&requirement.priority==="HIGH")return{class:2,label:"SERIOUS GUEST IMPACT",reason:"HIGH guest-facing Requirement.",deadlineAt:deadline,ageMinutes:ageMinutes(requirement.createdAt,now),dependencyCount:dependencies};
 if(requirement.source==="CLOUDBEDS"&&requirement.priority==="HIGH")return{class:3,label:"IMMINENT ARRIVAL / ESSENTIAL OPERATION",reason:"HIGH Cloudbeds-derived operational obligation protecting arrival or inventory readiness.",deadlineAt:deadline,ageMinutes:ageMinutes(requirement.createdAt,now),dependencyCount:dependencies};
 if(requirement.priority==="HIGH")return{class:4,label:"URGENT",reason:"HIGH priority Requirement.",deadlineAt:deadline,ageMinutes:ageMinutes(requirement.createdAt,now),dependencyCount:dependencies};
 if(requirement.priority==="NORMAL")return{class:5,label:"STANDARD",reason:"Normal operating Requirement.",deadlineAt:deadline,ageMinutes:ageMinutes(requirement.createdAt,now),dependencyCount:dependencies};
 return{class:6,label:"LOW / COSMETIC",reason:"Low-priority Requirement; may wait only while higher-consequence outcomes remain protected.",deadlineAt:deadline,ageMinutes:ageMinutes(requirement.createdAt,now),dependencyCount:dependencies};
}

export function compareRequirementSequence(a:RequirementSequence,b:RequirementSequence){
 if(a.class!==b.class)return a.class-b.class;
 const aDeadline=a.deadlineAt??Number.POSITIVE_INFINITY,bDeadline=b.deadlineAt??Number.POSITIVE_INFINITY;if(aDeadline!==bDeadline)return aDeadline-bDeadline;
 if(a.dependencyCount!==b.dependencyCount)return b.dependencyCount-a.dependencyCount;
 if(a.ageMinutes!==b.ageMinutes)return b.ageMinutes-a.ageMinutes;
 return 0;
}
