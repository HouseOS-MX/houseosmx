import type {Requirement} from './requirement';
import type {CloudbedsEvidence} from './cloudbeds-work';

export type BathroomPhoto=CloudbedsEvidence&{uploadId:string};
export type BathroomRequest={id:string;kind:'PAYMENT'|'CASH';status:string};
export type BathroomFollowup={
 requirementId:string;
 owner:{function:string;personId:string|null;name:string|null};
 reportedBy:string|null;reportedAt:string;
 progress:string|null;blocker:string|null;
 blockingRepairs:number;
 repairsVisible:boolean;
 repairs:Array<{id:string;title:string;status:string;owner:string;assignedTo:string|null;outcome:string|null;due:string|null;blocking:boolean;requirementId:string|null;blocker:string|null}>;
 photos:BathroomPhoto[];
 requests:{state:'AVAILABLE'|'RESTRICTED'|'UNAVAILABLE';items:BathroomRequest[]};
 historyLimited:boolean;
 canAttachPhoto:boolean;canLinkRequest:boolean;canVerify:boolean;canOpenRequirement:boolean;canOpenMoney:boolean;
};
export type BathroomConditionsResponse={ok:true;readerKey:string;requirements:Requirement[];followups:BathroomFollowup[];canReport:boolean};

export function isBathroomReport(requirement:Requirement){
 return requirement.source==='STANDARD'&&requirement.policy.standardId==='std-bathroom'&&requirement.sourceRef.startsWith('bathroom-condition:');
}
