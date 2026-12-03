import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {sourceOnlyHandoverReminder} from '@/domain/handover-source-reminders';
import {cloudbedsCandidates} from '@/server/requirement-engine';
import type {Requirement} from '@/domain/requirement';
import type {RequirementCurrentContext} from '@/domain/requirement-current-demand';
const at='2026-12-03T14:00:00Z';
const context=():RequirementCurrentContext=>({operatingDate:'2026-12-03',guestCases:[],source:null,controls:{},tasks:[],at});
function candidate(kind:'departure'|'occupancy'='departure'){
 return cloudbedsCandidates({id:`${kind}-reconcile-2026-12-03-${kind==='departure'?'SYN:':''}unit`,kind:'RECONCILE',readinessReason:kind==='departure'?'DEPARTURE':'OCCUPANCY_CONFLICT',reservationID:'SYN',guestName:'Synthetic fixture',roomID:'unit',roomName:'Synthetic bed',houseRoomId:'room-05',houseRoomNumber:5,bedNumber:1,units:1,priority:'UNASSIGNED',ownerFunction:'Front Desk',dueAt:'Resolve now',outcome:'Keep the physical hold until the canonical source is reconciled.',sourceObservedAt:at,...(kind==='departure'?{departureCheckout:{state:'NOT_DUE',deadline:'2026-12-03T17:00:00Z',time:'11:00'}}:{})} as any,{status:'OPEN',evidence:[]},{},false)[0];
}
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(at);vi.stubGlobal('fetch',()=>{throw Error('No network in synthetic source projection')})});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()});
it.each(['departure','occupancy'] as const)('recognizes the actual %s candidate lineage without mutating its canonical safety/work data',kind=>{
 const row=candidate(kind),before=JSON.stringify(row);expect(row.source).toBe('CLOUDBEDS');expect(row.policy).toMatchObject({source:'SOURCE_TRUTH',verificationPolicy:'HOUSE_OS_VERIFICATION'});
 expect(sourceOnlyHandoverReminder(row,context(),false),JSON.stringify(row)).toBe(true);expect(JSON.stringify(row)).toBe(before);
});
it.each([
 {assignedPersonId:'actual-person'},{status:'ASSIGNED'},{status:'IN_PROGRESS'},{status:'WAITING_EVIDENCE'},{status:'BLOCKED'},
 {priority:'CRITICAL'},{evidenceIds:['staff-photo']},{verification:{result:'REJECTED'}},{guestCaseId:'guest-case'},
 {relatedRequirementIds:['work']},{maintenanceId:'repair'},{eventId:'event'},
 {policy:{source:'PUBLISHED_STANDARD'}},{policy:{independentVerification:true}},{policy:{evidencePolicy:['PHOTO']}},
 {policy:{deadlinePolicy:'FIXED_OFFSET'}},
 {policy:{deadlineIssue:{code:'AMBIGUOUS_HISTORICAL_DEADLINE',status:'UNRESOLVED',sourceRef:'other-source',rawDeadline:'Resolve now'}}},
 {source:'TASK'},{sourceRef:'turnover-2026-12-03-unit'},{sourceRef:'occupancy-reconcile-2026-99-03-unit'},{sourceRef:'departure-reconcile-2026-02-31-unit'},
 {propertyId:'OTHER'},
] as Partial<Requirement>[])('keeps actionable, governed, malformed or nonmatching work: %j',patch=>{
 const row=candidate();const next={...row,...patch,policy:{...row.policy,...patch.policy}};expect(sourceOnlyHandoverReminder(next,context(),false)).toBe(false);
});
it.each([null,false,undefined,{firstActionAt:at},{transfer:{nextPersonId:'receiver'}},{transfer:{nextPersonId:'receiver',acceptedAt:at}},{deadlineOverride:{deadline:at}}])('keeps any exact keyed lifecycle protection, including malformed control: %j',control=>{
 const row=candidate();const c=context();c.controls={[row.id]:control} as any;expect(sourceOnlyHandoverReminder(row,c,false)).toBe(false);
});
it.each(['requirementId','sourceRef','sourceOccurrence','taskId'])('keeps a staff work link via %s',kind=>{
 const row=candidate(),c=context();c.tasks=[(kind==='requirementId'?{requirementId:row.id}:kind==='sourceRef'?{sourceRef:row.id}:kind==='sourceOccurrence'?{sourceRef:row.sourceRef}:{id:`requirement:${row.id}:step`}) as any];expect(sourceOnlyHandoverReminder(row,c,false)).toBe(false);
});
it('keeps uncertain control/task/acknowledgment reads visible rather than interpreting them as no work',()=>{
 const row=candidate();expect(sourceOnlyHandoverReminder(row,{...context(),controls:undefined},false)).toBe(false);expect(sourceOnlyHandoverReminder(row,{...context(),tasks:undefined},false)).toBe(false);expect(sourceOnlyHandoverReminder(row,context(),undefined)).toBe(false);expect(sourceOnlyHandoverReminder(row,context(),true)).toBe(false);
});
it.each([[], 'unavailable'])('does not interpret malformed outer lifecycle evidence as an empty registry: %j',controls=>{
 expect(sourceOnlyHandoverReminder(candidate(),{...context(),controls:controls as any},false)).toBe(false);
});
