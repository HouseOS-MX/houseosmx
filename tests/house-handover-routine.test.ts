import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {routineHousekeepingHandoverReminder} from '@/domain/handover-source-reminders';
import {requirementKey,type Requirement} from '@/domain/requirement';
import {routineContext,routineRequirement} from './helpers/house-handover-routine';

beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime('2026-12-03T18:00:00Z');vi.stubGlobal('fetch',()=>{throw Error('No external reads in isolated eligibility tests');});});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
it.each(['turnover','stayover'] as const)('recognizes actual %s producer output and preserves the complete canonical work record',kind=>{
 const row=routineRequirement(kind);expect(row).toBeTruthy();const before=JSON.stringify(row);
 expect(routineHousekeepingHandoverReminder(row,routineContext(),false),before).toBe(true);expect(JSON.stringify(row)).toBe(before);
});
it.each([
 {assignedPersonId:'person-a'},{status:'ASSIGNED'},{status:'IN_PROGRESS'},{status:'WAITING_VERIFICATION'},{status:'REJECTED'},{status:'BLOCKED'},
 {priority:'CRITICAL'},{evidenceIds:['staff-proof']},{verification:{result:'REJECTED'}},{satisfiedAt:'2026-12-03T17:00:00Z'},
 {guestCaseId:'guest-followup'},{eventId:'event'},{maintenanceId:'repair'},{relatedRequirementIds:['work']},
 {policy:{source:'LEGACY_UNBOUND'}},{policy:{deadlinePolicy:'NONE'}},{policy:{standardVersion:99}},{policy:{automaticAssignment:true}},
 {policy:{checklistId:'different-checklist'}},{policy:{creationIssue:{reason:'unknown'}}},{policy:{deadlineIssue:{rawDeadline:'Today'}}},
 {policy:{signalKey:'genuine-new-signal'}},{policy:{exceptionSubjects:[{guestRef:'protected',reservationRefs:[],state:'MISSING'}]}},
 {policy:{escalationPolicy:[{afterMinutes:0,level:'MANAGER',notify:['Management']}]}},
 {source:'HANDOVER'},{propertyId:'OTHER'},{sourceRef:'turnover-2026-02-31-unit'},{sourceRef:'turnover-2026-12-03-unit:move:changed'},
 {currentDemand:{storedStatus:'VERIFIED',physicalExecutionBlocked:false}},{currentDemand:{storedStatus:'OPEN',physicalExecutionBlocked:true}},
] as Partial<Requirement>[])('retains real work or ambiguous lineage: %j',patch=>{
 const original=routineRequirement(),row={...original,...patch,policy:{...original.policy,...patch.policy}};row.key=requirementKey({...row,standardId:row.policy.standardId});
 expect(routineHousekeepingHandoverReminder(row,routineContext(),false)).toBe(false);
});
it.each([{},null,false,{transfer:{nextPersonId:'receiver'}},{transfer:{nextPersonId:'receiver',acceptedAt:'2026-12-03T18:00:00Z'}},{block:{blocker:'real'}}])('protects every keyed lifecycle record including pending/accepted transfers: %j',control=>{
 const row=routineRequirement(),context=routineContext();context.controls={[row.id]:control} as any;expect(routineHousekeepingHandoverReminder(row,context,false)).toBe(false);
});
it.each(['requirementId','sourceRef','occurrence','taskId'])('protects staff follow-up through %s',kind=>{
 const row=routineRequirement(),context=routineContext();context.tasks=[(kind==='requirementId'?{requirementId:row.id}:kind==='sourceRef'?{sourceRef:row.id}:kind==='occurrence'?{sourceRef:row.sourceRef}:{id:`requirement:${row.id}:step`}) as any];expect(routineHousekeepingHandoverReminder(row,context,false)).toBe(false);
});
it('keeps canonical room/physical holds and missing work evidence rather than inferring an empty obligation',()=>{
 const row=routineRequirement();
 for(const patch of [{rooms:undefined},{rooms:[]},{tasks:undefined},{tasks:[null]},{controls:undefined},{controls:[]},{guestCases:undefined},{rooms:{[row.roomId!]:'BLOCKED'}},{guestCases:[{status:'OPEN',blockedUnitIds:['synthetic-unit-02-1']}]}])expect(routineHousekeepingHandoverReminder(row,{...routineContext(),...patch} as any,false)).toBe(false);
 expect(routineHousekeepingHandoverReminder(row,routineContext(),true)).toBe(false);expect(routineHousekeepingHandoverReminder(row,routineContext(),undefined)).toBe(false);
});
it.each(['DND','SERVICE REFUSED','ROOM BLOCKED'])('retains the actual stayover producer exception flag %s',flag=>{
 const row=routineRequirement('stayover');row.observation+=' · '+flag;expect(routineHousekeepingHandoverReminder(row,routineContext(),false)).toBe(false);
});
it('retains missing physical condition and a known conflicting mapping',()=>{
 const row=routineRequirement('stayover');row.observation=row.observation.replace('source condition dirty','source condition unknown');expect(routineHousekeepingHandoverReminder(row,routineContext(),false)).toBe(false);
 const normal=routineRequirement(),context=routineContext();context.source={physicalUnits:{'synthetic-unit-02-1':{houseRoomId:'room-99',mappingConfidence:'EXACT'}}} as any;expect(routineHousekeepingHandoverReminder(normal,context,false)).toBe(false);
});
it('keeps excluding new automatic occurrences on refresh and the next shift; a later human handoff returns immediately',()=>{
 for(const date of ['2026-12-03','2026-12-04'])for(let sync=0;sync<3;sync++){
  const row=routineRequirement('turnover',date),context=routineContext(date);const before=JSON.stringify(row);expect(routineHousekeepingHandoverReminder(row,context,false)).toBe(true);
  context.controls={[row.id]:{transfer:{nextPersonId:'receiver'}}} as any;expect(routineHousekeepingHandoverReminder(row,context,false)).toBe(false);expect(JSON.stringify(row)).toBe(before);
 }
});
