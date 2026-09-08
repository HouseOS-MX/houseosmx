import {expect,it} from 'vitest';
import {cloudbedsCandidates} from '@/server/requirement-engine';
import {currentRequirementProjection} from '@/domain/current-requirement-projection';
import {mergeRequirement,type Requirement} from '@/domain/requirement';
import type {CloudbedsWorkItem} from '@/domain/cloudbeds-work';
const item:CloudbedsWorkItem={id:'turnover-2026-09-08-SYNTHETIC-UNIT',kind:'TURNOVER',reservationID:'SYNTHETIC-RESERVATION',guestName:'SYNTHETIC TEST',roomID:'SYNTHETIC-UNIT',roomName:'24 - bed 1',units:1,priority:'STANDARD',ownerFunction:'Cleaning',dueAt:'Today',outcome:'Clean and independently verify',evidence:'Authoritative synthetic departure',sourceObservedAt:'2026-09-08T12:50:00Z'};
const build=()=>cloudbedsCandidates(item,{status:'OPEN',evidence:[]},{},false)[0];
it('first observed turnover creates a Requirement without a prior work update',()=>{
 const requirement=build();expect(requirement.createdAt).toBe(item.sourceObservedAt);expect(requirement.status).toBe('OPEN');
 expect(requirement.deadline).toBeUndefined();expect(requirement.policy.deadlineIssue?.rawDeadline).toBe('Today');
});
it('absence of source observation remains a failure, never a current-time fallback',()=>{
 expect(()=>cloudbedsCandidates({...item,sourceObservedAt:undefined},{status:'OPEN',evidence:[]},{},false)).toThrow();
});
it('later source refresh preserves original canonical creation and identity',()=>{
 const original=build(),next=cloudbedsCandidates({...item,sourceObservedAt:'2026-09-08T15:00:00Z'},{status:'OPEN',evidence:[]},{},false)[0];
 const merged=mergeRequirement(original,next);expect(merged.createdAt).toBe(original.createdAt);expect(merged.id).toBe(original.id);expect(merged.key).toBe(original.key);
});
it('preserves an existing historical creation quarantine',()=>{
 const original=build();original.policy.creationIssue={code:'UNRESOLVED_CREATION_TIMESTAMP',status:'UNRESOLVED',sourceRef:item.id,rawCreation:'03:27 AM'};
 expect(mergeRequirement(original,build())).toBe(original);
});
it('07:00 keeps current demand first observed before reset without changing its time',()=>{
 const row=build();expect(currentRequirementProjection([row],'DEVELOPMENT','2026-09-08',new Set([item.id]))).toEqual([row]);expect(row.createdAt).toBe(item.sourceObservedAt);
});
it('yesterday is not revived merely because it was once a turnover',()=>{
 const row={...build(),sourceRef:'turnover-2026-09-07-SYNTHETIC-UNIT',createdAt:'2026-09-07T15:00:00Z'};
 expect(currentRequirementProjection([row],'DEVELOPMENT','2026-09-08',new Set([item.id]))).toEqual([]);
});
it('does not treat creation uncertainty or unrelated old test tasks as current demand',()=>{
 const row=build(),task={...row,source:'TASK',sourceRef:'SYNTHETIC-OLD',policy:{...row.policy,source:'LEGACY_UNBOUND'}} as Requirement;
 expect(currentRequirementProjection([task],'DEVELOPMENT','2026-09-08',new Set([item.id]))).toEqual([]);
 row.policy.creationIssue={code:'UNRESOLVED_CREATION_TIMESTAMP',status:'UNRESOLVED',sourceRef:item.id,rawCreation:null};
 expect(currentRequirementProjection([row],'DEVELOPMENT','2026-09-08',new Set([item.id]))).toEqual([]);
});
