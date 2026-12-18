import {pastBirthdayRequest} from '@/domain/deeper-house-review';
import type {Approval} from '@/domain/approval';
import type {GuestMomentState} from '@/domain/guest-moments';
import type {ToolsState} from '@/domain/tools';
import {describe,expect,it} from "vitest";
import type {Requirement} from "@/domain/requirement";
import type {ControlQueue,ControlQueueItem} from "@/server/control-engine";
import {controlQueueFromRequirements} from "@/server/control-engine";
import type {OperationalEvent} from "@/server/binding-store";
import {buildDeeperHouseReadModel} from "@/server/deeper-house";
import type {GuestCase,TaskInstance} from '@/domain/types';

describe('Deeper House management focus',()=>{
 const at='2026-09-01T00:12:00.000Z';
 function profile(kind:string):Requirement{
  const daily=kind==='daily';
  const ref=daily?'guest-data-completeness:2026-08-31':kind+'-capture-current';
  return {...requirement(kind,'OPEN'),source:'SYSTEM',sourceRef:ref,subjectType:'HOUSE',subjectId:ref,
   priority:'NORMAL',ownerFunction:'Front Desk',evidenceIds:daily?[]:['a'.repeat(64)],
   observation:kind==='nationality'?'Nationality capture · 4 eligible · 0 known · 3 missing · 1 unknown · 0 conflict':kind,
   policy:{source:daily?'SOURCE_TRUTH':'PUBLISHED_STANDARD',verificationPolicy:'SYSTEM · CLOUDBEDS',
    evidencePolicy:daily?[]:[kind==='dob'?'CLOUDBEDS_PMS_GUEST_PROFILE_STATE':'CLOUDBEDS_PMS_GUEST_NATIONALITY_STATE'],
    independentVerification:false,deadlinePolicy:'NONE',escalationPolicy:[],...daily?{}:{
     standardId:'std-frontdesk-'+kind+'-capture',standardVersion:1,signalKey:kind+'-capture-coverage',unknownPopulation:1}}};
 }
 function desk(id:string,priority:Requirement['priority']):Requirement{
  return {...requirement(id,'OPEN'),subjectId:id,sourceRef:id,guestCaseId:id,priority,observation:id,
   policy:{source:'SOURCE_TRUTH',verificationPolicy:'SOURCE',evidencePolicy:[],independentVerification:false,deadlinePolicy:'SOURCE',escalationPolicy:[]}};
 }
 const note={id:'note',category:'Staff interaction',severity:'low',guestOwner:'Reception',opsOwner:'Reception',status:'OPEN',
  followUpStatus:'NOT_REQUIRED',operationalOutcome:'UNCONFIRMED',guestOutcome:'UNKNOWN',followUpHistory:[]} as unknown as GuestCase;
 const read=(rows:Requirement[],guest=note,tasks:TaskInstance[]=[])=>buildDeeperHouseReadModel(
  controlQueueFromRequirements(rows,{asOf:at,operatingMode:'DEVELOPMENT'}),[],[],{guestCases:[guest],tasks,controls:{}},{},rows);
 it('groups profile evidence, keeps the complaint and preserves all five original records',()=>{
  const rows=[profile('dob'),profile('daily'),profile('nationality'),desk('note','LOW'),desk('complaint','NORMAL')];
  const before=JSON.stringify(rows);
  const model=read(rows);
  expect(model.attentionSummary.needsAttention).toBe(2);
  expect(model.metrics.needsAttention).toBe(2);
  expect(model.review.rows.filter(r=>r.attention).map(r=>r.requirementId).sort()).toEqual(['complaint','nationality']);
  expect(model.review.rows.find(r=>r.profileSources)?.profileSources?.map(s=>s.id).sort()).toEqual(['daily','dob','nationality']);
  expect(model.requirements).toHaveLength(5);
  expect(model.review.pastWork).toHaveLength(0);
  expect(JSON.stringify(rows)).toBe(before);
 });
 it('keeps routine capture in department records and surfaces unresolved identities and conflicts',()=>{
  const dob=profile('dob');
  expect(read([dob]).attentionSummary.needsAttention).toBe(1);
  dob.policy.unknownPopulation=0;
  expect(read([dob]).attentionSummary.needsAttention).toBe(0);
  const nat=profile('nationality');
  nat.observation='Nationality capture · 4 eligible · 3 known · 1 missing · 0 unknown · 0 conflict';
  nat.policy.unknownPopulation=0;
  expect(read([nat,dob]).attentionSummary.needsAttention).toBe(0);
  nat.policy.conflictSubjects=[{guestRef:'example',state:'CONFLICT',reservationRefs:[]}];
  expect(read([nat,dob]).attentionSummary.needsAttention).toBe(1);
 });
 it('treats residence as coverage while protecting genuine gaps and independent DOB issues',()=>{
  const nat=profile('nationality');
  nat.observation='Guest country · 4 eligible · 3 known · 0 missing · 1 unknown · 0 conflict · 0 nationality · 3 residence';
  const countryCapture={eligible:4,fromNationality:0,fromResidence:3,unresolvedIdentities:1};
  Object.assign(nat.policy,{standardVersion:2,evidencePolicy:['CLOUDBEDS_PMS_GUEST_COUNTRY_STATE'],countryCapture});
  expect(read([nat]).attentionSummary.needsAttention).toBe(0);
  const model=read([nat,profile('dob')]);
  expect(model.review.rows.filter(r=>r.attention).map(r=>r.requirementId)).toEqual(['dob']);
  expect(model.review.rows.find(r=>r.requirementId==='dob')?.profileSources?.map(s=>s.id)).toEqual(['dob']);
  expect(model.requirements).toHaveLength(2);
  countryCapture.unresolvedIdentities=0;
  expect(read([nat]).attentionSummary.needsAttention).toBe(1);
  countryCapture.fromResidence=0;
  nat.policy.unknownPopulation=0;
  expect(read([nat]).attentionSummary.needsAttention).toBe(1);
 });
 it('protects tasks, higher severity, follow-up, complaints, escalations and uncertain evidence',()=>{
  const r=desk('note','LOW');
  for(const g of [{...note,category:'Complaint'},{...note,followUpStatus:'DUE' as const},{...note,containment:true},
   {...note,severity:'medium' as const},{...note,lifecycleVersion:2},{...note,id:'different'}]){
   expect(read([r],g).attentionSummary.needsAttention).toBe(1);
  }
  for(const row of [r,profile('daily')]){
   expect(read([row],note,[{requirementId:row.id} as TaskInstance]).attentionSummary.needsAttention).toBe(1);
   expect(read([{...row,priority:'HIGH'}]).attentionSummary.atRisk).toBe(1);
   expect(read([{...row,deadline:at}]).attentionSummary.needsAttention).toBe(1);
   const queue=controlQueueFromRequirements([row],{asOf:at});
   expect(buildDeeperHouseReadModel(queue,[row],[],{tasks:[],guestCases:[note]}).attentionSummary.needsAttention).toBe(1);
   queue.items[0].escalation.level='MANAGER';
   expect(buildDeeperHouseReadModel(queue,[row],[],{tasks:[],guestCases:[note],controls:{}}).attentionSummary.needsAttention).toBe(1);
  }
 });
});

const fixtureQueue=()=>controlQueueFromRequirements([requirement("req-1","WAITING_VERIFICATION")],{asOf:"2026-09-01T00:12:00.000Z"});
const escalation={level:"NONE" as const,reason:"",notify:[],overdueMinutes:null,acknowledged:false};
const queueItem=(overrides:Partial<ControlQueueItem>={}):ControlQueueItem=>({
  ...fixtureQueue().items[0],id:"req-1",requirementId:"req-1",source:"GUEST",sourceRef:"guest-1",observation:"Bed Bugs · Guest · qualifying case",owner:"Reception",requiredOutcome:"Guest recovery is verified complete",deadline:"Not configured",priority:"HIGH",status:"WAITING_VERIFICATION",verification:"INDEPENDENT",propertyId:"8335835769864192",guestFacing:true,createdAt:"2026-09-01T00:00:00.000Z",standardId:"std-bedbug",standardVersion:2,policySource:"PUBLISHED_STANDARD",escalation,...overrides,
});
const requirement=(id:string,status:Requirement["status"]):Requirement=>({
  id,key:`key-${id}`,propertyId:"8335835769864192",source:"GUEST",sourceRef:`guest-${id}`,subjectType:"GUEST_CASE",subjectId:`guest-${id}`,observation:"Bed Bugs · Guest · qualifying case",requiredOutcome:"Guest recovery is verified complete",priority:"HIGH",status,ownerFunction:"Reception",policy:{source:"PUBLISHED_STANDARD",standardId:"std-bedbug",standardVersion:2,standardTitle:"Critical bed bug recovery",evidencePolicy:["INSPECTION"],verificationPolicy:"INDEPENDENT",independentVerification:true,deadlinePolicy:"NONE",escalationPolicy:[]},evidenceIds:[],createdAt:"2026-09-01T00:00:00.000Z",updatedAt:"2026-09-01T00:10:00.000Z",
});
const event:OperationalEvent={id:"event-1",occurredAt:"2026-09-01T00:11:00.000Z",propertyId:"8335835769864192",eventType:"WORK_CREATED",source:"REQUIREMENT",sourceRef:"req-1",entityType:"TASK",entityId:"task-1",requirementId:"req-1",actor:"SYSTEM · Requirement engine",payload:{title:"Verify guest recovery"}};

describe('Desk closure in Deeper House',()=>{
 const at='2026-09-01T00:12:00.000Z';
 const guest={id:'case-id',time:'2026-09-01T00:00:00.000Z',category:'Complaint',status:'RESOLVED',guestOutcome:'UNKNOWN',lifecycleVersion:3,followUpStatus:'NOT_REQUIRED',
  caseClosure:{at:'2026-09-01T00:10:00.000Z',actorId:'staff',actorName:'Staff',outcome:'HANDLED_AT_DESK',note:'Refund recorded'}} as GuestCase;
 const req:Requirement={...requirement('desk','WAITING_VERIFICATION'),sourceRef:guest.id,subjectId:guest.id,guestCaseId:guest.id,observation:'Complaint · Example',
  policy:{source:'SOURCE_TRUTH',verificationPolicy:'SOURCE',evidencePolicy:[],independentVerification:false,deadlinePolicy:'NONE',escalationPolicy:[],guestCaseVersion:3}};
 function read(cases:GuestCase[],rows=[req],tasks:TaskInstance[]=[]){
  return buildDeeperHouseReadModel(controlQueueFromRequirements(rows,{asOf:at}),[],[],{guestCases:cases,tasks},{},rows);
 }
 it('files only the exact desk closure in history without manufacturing guest recovery',()=>{
  const before=JSON.stringify({guest,req});
  const model=read([guest]);
  expect(model.review.pastWork).toMatchObject([{deskClosedAt:guest.caseClosure!.at,row:{requirementId:req.id}}]);
  expect(model.review.rows).toEqual([]);expect(model.requirements).toEqual([]);
  expect(model.attentionSummary).toEqual({needsAttention:0,atRisk:0});
  expect(model.metrics.awaitingVerification).toBe(0);
  expect(model.requirementPopulation.total).toBe(0);
  expect(JSON.stringify({guest,req})).toBe(before);
 });
 it.each([{status:'OPEN'},{status:'FOLLOW_UP_PENDING'},{category:'No-show'},{category:'Late checkout'},{caseClosure:undefined},
  {followUpStatus:'DUE'},{followUpDue:at},{guestOutcome:'NOT_RECOVERED'},{containment:true},{lifecycleVersion:4},
  {caseClosure:{...guest.caseClosure,at:'invalid'}},{caseClosure:{...guest.caseClosure,note:''}},{id:'different'}])('preserves active or uncertain cases %o',change=>{
  expect(read([{...guest,...change} as GuestCase]).metrics.awaitingVerification).toBe(1);
 });
 it('retains independent work, incomplete data, open tasks and later reopenings',()=>{
  const governed={...req,id:'other',policy:requirement('other','WAITING_VERIFICATION').policy};
  const result=read([guest],[req,governed]);
  expect(result.review.rows.map(row=>row.requirementId)).toEqual(['other']);
  expect(result.metrics.awaitingVerification).toBe(1);
  expect(read([]).metrics.awaitingVerification).toBe(1);
  expect(read([guest],[req],[{requirementId:req.id,status:'OPEN'} as TaskInstance]).metrics.awaitingVerification).toBe(1);
  expect(read([guest],[{...req,policy:{...req.policy,guestCaseReopenedAt:at}}]).metrics.awaitingVerification).toBe(1);
  expect(read([guest],[{...req,policy:{...req.policy,independentVerification:true}}]).metrics.awaitingVerification).toBe(1);
 });
});

describe("Deeper House read model",()=>{
  it("translates canonical Requirements into operator-facing intelligence",()=>{
    const item=queueItem();
    const queue:ControlQueue={...fixtureQueue(),ok:true,asOf:"2026-09-01T00:12:00.000Z",houseRevision:1,controlRevision:1,items:[item],counts:{...fixtureQueue().counts,open:1,critical:0,high:1,escalated:0,unacknowledged:0}};
    const model=buildDeeperHouseReadModel(queue,[requirement("req-1","WAITING_VERIFICATION"),requirement("req-2","VERIFIED")],[event]);

    expect(model.metrics).toEqual({needsAttention:1,atRisk:1,awaitingVerification:1,withoutStandard:0});
    expect(model.understands[0].title).toBe("Guest recovery is verified complete");
    expect(model.understands[0].detail).toContain("Published Standard Critical bed bug recovery · v2 applies");
    expect(model.doing.some(row=>row.title.includes("awaiting verification"))).toBe(true);
    expect(model.changes[0].title).toContain("Work created · Verify guest recovery");
    expect(model.patterns[0].title).toContain("Critical bed bug recovery has governed 2 retained Requirements");
    expect(model.patterns[0].detail).toContain("without inventing a performance threshold");
    expect(model.requirementPopulation).toEqual({status:"COMPLETE",total:1,visible:1});
  });

  it("preserves intentional source truth without manufacturing a policy gap",()=>{
    const item=queueItem({requirementId:"req-gap",id:"req-gap",standardId:undefined,standardVersion:undefined,policySource:"SOURCE_TRUTH",priority:"NORMAL",status:"OPEN",requiredOutcome:"Recorded source outcome becomes true"});
    const gap:Requirement={...requirement("req-gap","OPEN"),id:"req-gap",key:"key-gap",policy:{source:"SOURCE_TRUTH",evidencePolicy:[],verificationPolicy:"SOURCE",independentVerification:false,deadlinePolicy:"NONE",escalationPolicy:[]}};
    const queue:ControlQueue={...fixtureQueue(),ok:true,asOf:"2026-09-01T00:12:00.000Z",houseRevision:1,controlRevision:1,items:[item],counts:{...fixtureQueue().counts,open:1,critical:0,high:0,escalated:0,unacknowledged:0}};
    const model=buildDeeperHouseReadModel(queue,[gap],[]);

    expect(model.metrics.withoutStandard).toBe(0);
    expect(model.understands[0].detail).toContain("not a missing-policy defect");
    expect(model.doing.some(row=>row.title.includes("governance gap"))).toBe(false);
  });

  it("distinguishes a genuine legacy governance gap",()=>{
    const item=queueItem({requirementId:"req-gap",id:"req-gap",standardId:undefined,standardVersion:undefined,policySource:"LEGACY_UNBOUND",priority:"NORMAL",status:"OPEN"});
    const gap:Requirement={...requirement("req-gap","OPEN"),policy:{source:"LEGACY_UNBOUND",evidencePolicy:[],verificationPolicy:"SOURCE",independentVerification:false,deadlinePolicy:"NONE",escalationPolicy:[]}};
    const queue:ControlQueue={...fixtureQueue(),items:[item],counts:{...fixtureQueue().counts,open:1}};
    const model=buildDeeperHouseReadModel(queue,[gap],[]);
    expect(model.metrics.withoutStandard).toBe(1);
    expect(model.understands[0].detail).toContain("genuine governance gap");
  });

  it("can project retained canonical Requirements without running reconciliation",()=>{
    const retained=requirement("req-retained","OPEN");
    const queue=controlQueueFromRequirements([retained],{houseRevision:7,controlRevision:3});
    const model=buildDeeperHouseReadModel(queue,[retained],[event]);

    expect(queue.houseRevision).toBe(7);
    expect(queue.items).toHaveLength(1);
    expect(queue.items[0].requirementId).toBe("req-retained");
    expect(model.metrics.needsAttention).toBe(1);
    expect(model.requirements[0].requiredOutcome).toBe("Guest recovery is verified complete");
  });

  it("calculates from the complete population while returning only the visible subset",()=>{
    const items=Array.from({length:45},(_,index)=>queueItem({id:`req-${index}`,requirementId:`req-${index}`,status:index===44?"WAITING_VERIFICATION":"OPEN"}));
    const queue:ControlQueue={...fixtureQueue(),items,counts:{...fixtureQueue().counts,open:45}};
    const model=buildDeeperHouseReadModel(queue,items.map((_,index)=>requirement(`req-${index}`,index===44?"WAITING_VERIFICATION":"OPEN")),[]);

    expect(model.metrics.needsAttention).toBe(45);
    expect(model.metrics.awaitingVerification).toBe(1);
    expect(model.requirementPopulation).toEqual({status:"COMPLETE",total:45,visible:40});
    expect(model.requirements).toHaveLength(40);
  });

  it("excludes elapsed capacity cycles before counting and limiting current outcomes",()=>{
    const capacity=(id:string,date:string,scope:string)=>queueItem({id,requirementId:id,requirementSource:"CLOUDBEDS",standardId:"std-capacity-exception",sourceRef:["capacity",date,scope,"cycle",1].join(":")});
    const old=Array.from({length:42},(_,i)=>capacity("old-"+i,"2026-12-03",i%2?"ROOM_TYPE:4":"PROPERTY"));
    const today=capacity("today","2026-12-04","ROOM_TYPE:4"),future=capacity("future","2026-12-05","PROPERTY"),guest=queueItem();
    const queue={...fixtureQueue(),asOf:"2026-12-05T01:00:00Z",items:[...old,today,future,guest]};
    const model=buildDeeperHouseReadModel(queue,[],[event]);
    expect(model.requirements.map(row=>row.id)).toEqual(["today","future",guest.id]);
    expect(model.attentionSummary).toEqual({needsAttention:3,atRisk:3});
    expect(model.metrics.awaitingVerification).toBe(3);
    expect(model.requirementPopulation).toMatchObject({total:3,visible:3});
    expect(model.changes[0].id).toBe(event.id);
    const nextDay=buildDeeperHouseReadModel({...queue,asOf:"2026-12-05T13:00:00Z"},[],[]);
    expect(nextDay.requirements.map(row=>row.id)).toEqual(["future",guest.id]);
  });

  it("brings actionable work into the visible forty without reordering equally actionable rows",()=>{
    const items=Array.from({length:45},(_,index)=>queueItem({id:`row-${index}`,requirementId:`row-${index}`,actionableNow:index===41||index===44}));
    const model=buildDeeperHouseReadModel({...fixtureQueue(),items},[],[]);
    expect(model.requirements.map(item=>item.id)).toEqual([items[41],items[44],...items.slice(0,38)].map(item=>item.id));
    expect(model.requirementPopulation).toEqual({status:'COMPLETE',total:45,visible:40});
  });

  it("keeps explicit housekeeping work and its evidence reachable when proactive alerts are paused",()=>{
    const cleaning:Requirement={...requirement('clean','WAITING_VERIFICATION'),source:'CLOUDBEDS',ownerFunction:'Cleaning',policy:{...requirement('clean','OPEN').policy,standardId:'std-cloudbeds-turnover'}};
    const reception={...requirement('arrival','OPEN'),source:'CLOUDBEDS' as const,ownerFunction:'Reception',policy:{...requirement('arrival','OPEN').policy,standardId:'std-arrival-readiness'}};
    const queue=controlQueueFromRequirements([cleaning,reception],{asOf:'2026-09-01T00:12:00Z'});
    const model=buildDeeperHouseReadModel(queue,[cleaning,reception],[event]);
    expect(model.metrics).toMatchObject({atRisk:2,awaitingVerification:1});
    expect(model.attentionSummary.atRisk).toBe(1);
    expect(model.understands.map(item=>item.id)).toEqual([reception.id]);
    expect(model.requirements.map(item=>item.id).sort()).toEqual([reception.id,cleaning.id].sort());
    expect(model.doing.some(item=>item.id==='verification')).toBe(false);
    expect(model.changes.map(item=>item.id)).toEqual([event.id]);
    const onlyCleaning=buildDeeperHouseReadModel({...queue,items:queue.items.filter(item=>item.id===cleaning.id)},[cleaning],[]);
    expect(onlyCleaning.metrics).toMatchObject({atRisk:1,awaitingVerification:1});
    expect(onlyCleaning.attentionSummary).toEqual({needsAttention:0,atRisk:0});
    expect(onlyCleaning.doing).toEqual([]);
    expect(onlyCleaning.requirements[0].owner).toBe('Cleaning');
  });
});

describe("Current work and retained evidence",()=>{
  const day="2026-12-16",at="2026-12-17T03:01:00Z"; // 21:01 CDMX
  const visit=(metadata:Approval['metadata'],subjectType="GUEST_MOMENT")=>
    pastBirthdayRequest({subjectType,metadata} as Approval,day);
  it("uses the occasion date, preserves later celebrations and never expires unknown or unrelated requests",()=>{
    expect(visit({birthdayDate:'2026-12-05'})).toBe('2026-12-05');
    expect(visit({birthdayDate:'2026-12-14',celebrationDate:day})).toBeNull();
    expect(visit({birthdayDate:'2026-12-14',celebrationForKey:'prior'})).toBeNull();
    expect(visit({birthdayDate:'2026-02-31'})).toBeNull();
    expect(visit({birthdayDate:'2026-12-14'},'PAYMENT')).toBeNull();
    expect(visit(undefined)).toBeNull();
  });
  const fixtures=[
    {...requirement('repair','ASSIGNED'),source:'MAINTENANCE' as const,maintenanceId:'ticket'},
    {...requirement('inspection','OPEN'),sourceRef:'bathroom-condition:inspection'},
    {...requirement('birthday','OPEN'),sourceRef:'guest-moment-execution:abc:old'},
    {...requirement('prep','OPEN'),source:'EVENT' as const,sourceRef:'event-readiness:evt',deadline:'2026-12-16T22:00:00Z'},
    {...requirement('debrief','OPEN'),source:'EVENT' as const,sourceRef:'event-debrief:evt'},
    {...requirement('mapping','OPEN'),source:'CLOUDBEDS' as const,sourceRef:'turnover-2026-12-16-unmapped'},
  ];
  const queue={...fixtureQueue(),asOf:at,items:fixtures.map(r=>queueItem({requirementId:r.id,status:'OPEN',requirementStatus:r.status,sourceRef:r.sourceRef,requirementSource:r.source}))};
  const tools={maintenanceTickets:[{id:'ticket',status:'ASSIGNED',ownerClosure:{at}}],calendarEvents:[{id:'evt',status:'PUBLISHED',date:day,start:'20:00'}]} as unknown as Partial<ToolsState>;
  const moments={abc:{kind:'BIRTHDAY',requirementId:'birthday',birthdayDate:'2026-12-05'}} as unknown as GuestMomentState;
  it("excludes only exact matches from metrics, keeps source records and distinct follow-ups",()=>{
    const before=JSON.stringify({fixtures,queue,tools,moments});
    const result=buildDeeperHouseReadModel(queue,fixtures,[],{},tools,fixtures,{},moments);
    expect(result.review.pastWork.map(x=>x.row.requirementId)).toEqual(['repair','birthday','prep']);
    expect(result.review.rows.map(x=>x.requirementId)).toEqual(['inspection','debrief','mapping']);
    expect(result.attentionSummary.needsAttention).toBe(3);
    expect(result.metrics.needsAttention).toBe(3);
    expect(result.requirementPopulation.total).toBe(3);
    expect(JSON.stringify({fixtures,queue,tools,moments})).toBe(before);
  });
  it("does not suppress missing, rescheduled or still upcoming work",()=>{
    expect(buildDeeperHouseReadModel(queue,fixtures,[]).review.pastWork).toEqual([]);
    const later={abc:{...moments.abc,celebrationDate:'2026-12-17'}};
    const early={...queue,asOf:'2026-12-17T01:59:59Z'};
    const check=buildDeeperHouseReadModel(early,fixtures,[],{},tools,fixtures,{},later);
    expect(check.review.pastWork.map(x=>x.row.requirementId)).toEqual(['repair']);
    expect(buildDeeperHouseReadModel({...early,asOf:'2026-12-17T02:00:00Z'},fixtures,[],{},tools).review.pastWork.map(x=>x.row.requirementId)).toContain('prep');
  });
});
