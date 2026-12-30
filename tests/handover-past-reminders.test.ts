import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {HANDOVER_PROPERTY} from '@/domain/handover-context';
import {requirementKey,type Requirement} from '@/domain/requirement';
import {projectBarRequirement,type BarRevenueThreeSEvaluation} from '@/server/bar-revenue-three-s';
import {pastHandoverReminders} from '@/server/handover-past-reminders';

const read=vi.hoisted(()=>vi.fn());
vi.mock('@/server/guest-moment-store',()=>({readGuestMoments:read}));
const date='2026-12-22',stamp=date+'T18:35:43Z',cutoff='2026-12-23T13:00:00Z';
const plan={key:'stay:guest',reservationID:'stay',kind:'BIRTHDAY',birthdayDate:date,status:'AUTHORIZED',executionRequirementId:'execution',
 sourceFacts:{birthdayInDays:0},decision:{decidedAt:stamp,requestId:'revision'}};
const guest=(version=stamp+':revision'):Requirement=>{
 const identity={propertyId:HANDOVER_PROPERTY,source:'GUEST',subjectType:'RESERVATION',subjectId:'stay',sourceRef:'guest-moment-execution:stay:guest:'+version} as const;
 return {...identity,key:requirementKey(identity),id:'execution',observation:'Private guest',requiredOutcome:'Private plan',priority:'HIGH',status:'OPEN',
  ownerFunction:'Front Desk',createdAt:stamp,updatedAt:stamp,evidenceIds:[],policy:{source:'SOURCE_TRUTH',deadlinePolicy:'NONE',
   verificationPolicy:'HOUSE_OS · Guest Moment final disposition',evidencePolicy:[],escalationPolicy:[],independentVerification:false}};
};
const bar=(serviceDate=date)=>projectBarRequirement({serviceDate,sourceState:'LIVE',calculatedAt:stamp,fingerprint:'a'.repeat(64),
 requirementProjection:'CREATE_OR_UPDATE'} as BarRevenueThreeSEvaluation)!;
function project(rows:Requirement[],extra={},context={},issues:string[]=[]){
 return pastHandoverReminders(rows,{current:rows,controls:{},uncertain:[],context:{operatingDate:'2026-12-23',source:null,tasks:[],guestCases:[],...context},...extra} as unknown as Parameters<typeof pastHandoverReminders>[1],issues);
}
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(cutoff));
 read.mockReset().mockResolvedValue({state:{[plan.key]:plan}});
});
afterEach(()=>vi.useRealTimers());

describe('Handover reminders from an earlier operating day',()=>{
 it('keeps the original open work and exposes only labels at the 07:00 Mexico City boundary',async()=>{
  const pace=bar();pace.evidenceIds.push('b'.repeat(64));
  const rows=[pace,guest(),bar('2026-12-23'),bar('2026-02-31')],before=structuredClone(rows);
  vi.setSystemTime(new Date(Date.parse(cutoff)-1));
  expect((await project(rows)).size).toBe(0);
  vi.setSystemTime(new Date(cutoff));
  expect([...await project(rows)]).toEqual([[pace.id,'Bar target · '+date],['execution','Guest Moment · '+date]]);
  expect(rows).toEqual(before);
 });
 it('keeps active cases, non-execution work, manual priorities and unrelated overdue requirements current',async()=>{
  const row=guest(),pace=bar();
  expect((await project([row],{},{guestCases:[{reservationID:'stay',status:'FOLLOW_UP_PENDING'}]})).size).toBe(0);
  for(const candidate of [{...pace,priority:'HIGH' as const},{...pace,deadline:stamp},{...pace,policy:{...pace.policy,standardId:'other'}},
   {...row,sourceRef:'guest-moment-work:stay:guest:'+stamp+':revision:Bar'},{...row,priority:'CRITICAL' as const},
   {...row,policy:{...row.policy,deadlinePolicy:'SOURCE' as const},deadline:'2026-12-23T18:00:00Z'}]){
   expect((await project([candidate])).size).toBe(0);
  }
  expect(read).not.toHaveBeenCalled();
 });
 it('protects links, actions, controls and blockers in either direction',async()=>{
  for(const row of [bar(),guest()]){
   for(const patch of [{status:'BLOCKED'},{status:'WAITING_VERIFICATION'},{assignedPersonId:'staff'},{relatedRequirementIds:['sibling']},
    {guestCaseId:'case'},{priority:'CRITICAL'},{evidenceIds:['staff-photo']},{verification:{result:'REJECTED'}}] as Partial<Requirement>[]){
    expect((await project([{...row,...patch}])).size).toBe(0);
   }
   for(const control of [null,{transfer:{nextPersonId:'staff'}},{firstActionAt:stamp},{deadlineOverride:{deadline:stamp}}]){
    expect((await project([row],{controls:{[row.id]:control}})).size).toBe(0);
   }
   expect((await project([row],{controls:{other:{dependencyIds:[row.id]}}})).size).toBe(0);
   expect((await project([row],{current:[row,{relatedRequirementIds:[row.id]}]})).size).toBe(0);
   expect((await project([row],{uncertain:[{requirement:row}]})).size).toBe(0);
   for(const task of [{sourceRef:row.id},{requirementId:row.id},{sourceRef:row.sourceRef},{id:'requirement:'+row.id+':step'}]){
    expect((await project([row],{},{tasks:[task]})).size).toBe(0);
   }
  }
  expect(read).not.toHaveBeenCalled();
 });
 it('requires an exact saved birthday plan and respects rescheduling and uncertain dates',async()=>{
  read.mockResolvedValueOnce({state:{[plan.key]:{...plan,activationRequirementId:'execution',requirementId:'execution'}}});
  expect((await project([guest()])).get('execution')).toBe('Guest Moment · '+date);
  for(const change of [{birthdayDate:'2026-02-31'},{celebrationDate:'2026-12-23'},{celebrationForKey:'prior'},
   {activationRequirementId:'other'},
   {executionRequirementId:'different'},{reservationID:'other'},{decision:{...plan.decision,requestId:'new'}},
   {status:'AWAITING_APPROVAL'},{sourceFacts:{birthdayInDays:5}},{decision:undefined}]){
   read.mockResolvedValueOnce({state:{[plan.key]:{...plan,...change}}});
   expect((await project([guest()])).size).toBe(0);
  }
  read.mockResolvedValueOnce({state:{[plan.key]:{...plan,executionRequirementId:undefined,requirementId:'execution',
   birthdayDate:'2026-12-19',celebrationDate:date,decision:{decidedAt:stamp}}}});
  expect((await project([{...guest(stamp),priority:'NORMAL'}])).get('execution')).toBe('Guest Moment · '+date);
 });
 it('leaves guest work current on a failed or missing lookup without exposing details or losing known Bar results',async()=>{
  const pace=bar();
  read.mockRejectedValueOnce(Error('Private provider error')).mockResolvedValueOnce({state:{}});
  for(let i=0;i<2;i++){
   const issues:string[]=[];
   expect([...await project([pace,guest()],{},{},issues)]).toEqual([[pace.id,'Bar target · '+date]]);
   expect(issues).toEqual(['Some Guest Moment dates could not be confirmed. Those reminders remain current.']);
  }
 });
});
