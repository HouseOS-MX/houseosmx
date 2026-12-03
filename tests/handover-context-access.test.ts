import {beforeEach,expect,it,vi} from 'vitest';
import {rolePermissions,type AccessProfile} from '@/config/access/permissions';
import {HANDOVER_PROPERTY,existingHandoverAccess,personalHandoverAccess,scopedHandoverRows,standaloneHandoverNeeded,handoverHref} from '@/domain/handover-context';
import type {Requirement} from '@/domain/requirement';
import type {GuestCase,TaskInstance} from '@/domain/types';
import {automaticMoveInRoom,automaticNoShowInRoom,routineContext,routineRequirement} from './helpers/house-handover-routine';
import {newNoShowCaseControl,noShowObservationDetail} from '@/domain/front-desk-no-show';
const s=vi.hoisted(()=>({authenticated:true,profile:null as AccessProfile|null,person:null as any,fail:false,established:true,requirements:[] as Requirement[],controls:{} as any,retained:[] as string[]}));
const {population,directory,readLinks}=vi.hoisted(()=>({population:vi.fn(),directory:vi.fn(),readLinks:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'fixture-cookie'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:async()=>s.authenticated?{id:'account-a'}:null}));
vi.mock('@/server/access-control',async()=>{const p=await import('@/config/access/permissions');return{resolvedAccessProfileForUser:async()=>s.profile,userHasPermissionResolved:async(_:unknown,key:any,property:string)=>Boolean(s.profile&&p.hasPropertyAccess(s.profile,property)&&p.hasPermission(s.profile,key)),permissionDenied:()=>Response.json({ok:false},{status:403})};});
vi.mock('@/server/person-model',()=>({canonicalPersonForUser:async()=>s.person,listCanonicalPeople:directory}));
vi.mock('@/server/current-requirement-demand',()=>({getCurrentRequirementPopulation:population}));
vi.mock('@/server/binding-store',()=>({listAllRequirements:readLinks}));
vi.mock('@/server/control-engine',()=>({getRetainedControlQueue:async()=>({items:s.retained.map(requirementId=>({requirementId,escalation:{acknowledged:requirementId==='acknowledged'}}))})}));
vi.mock('@/server/operating-mode',()=>({readOperatingMode:async()=>({state:{mode:'LIVE'}})}));
import {GET} from '@/app/api/handover/route';
const profile=(permissions:AccessProfile['permissions']=rolePermissions.Bar,properties:AccessProfile['properties']=[HANDOVER_PROPERTY]):AccessProfile=>({id:'fixture',label:'Fixture',mode:'USER',permissions,properties});
const req=(id:string,assigned='person-a',extra:Partial<Requirement>={}):Requirement=>({id,key:id,propertyId:HANDOVER_PROPERTY,source:'GUEST',sourceRef:'PRIVATE-SOURCE',subjectType:'GUEST_CASE',subjectId:'PRIVATE-GUEST',observation:'PRIVATE OBSERVATION',requiredOutcome:'PRIVATE OUTCOME',priority:'HIGH',status:'OPEN',ownerFunction:'Bar',assignedPersonId:assigned,deadline:'2026-11-26T00:00:00Z',policy:{source:'SOURCE_TRUTH',evidencePolicy:['PRIVATE POLICY'],verificationPolicy:'PRIVATE VERIFY',independentVerification:true,deadlinePolicy:'SOURCE',escalationPolicy:[]},evidenceIds:['PRIVATE-EVIDENCE'],createdAt:'2026-11-25T16:00:00Z',updatedAt:'2026-11-25T17:00:00Z',...extra});
const transfer=(previous:string,next:string)=>({transfer:{previousPersonId:previous,nextPersonId:next,transferredAt:'2026-11-25T18:00:00Z',transferredBy:'PRIVATE-ACTOR',reason:'PRIVATE REASON'},dependencyIds:['PRIVATE-DEPENDENCY']});
const snapshot=()=>({current:s.requirements,controls:s.controls,context:{guestCases:[],operatingDate:'2026-12-02',source:null,controls:s.controls,tasks:[]}});
const read=(query='context=personal')=>GET(new Request('https://fixture.test/api/handover?'+query));

it('shares corrected room-case eligibility across House rows and badge, with recorded follow-up restored immediately',async()=>{
 s.profile=profile('ALL');
 const unit={roomID:'123-56',roomName:'2 - bed 1'},turnover=routineRequirement('turnover','2026-12-03',unit),stayover=routineRequirement('stayover','2026-12-03',unit);
 const named={...routineRequirement('turnover','2026-12-03',unit),assignedPersonId:'person-a'},blocker=req('genuine-blocker','person-a',{ownerFunction:'Front Desk',status:'BLOCKED'});
 const cases=[automaticNoShowInRoom(turnover.roomId!),automaticMoveInRoom(turnover.roomId!)];
 s.requirements=[turnover,stayover,named,blocker];s.retained=s.requirements.map(row=>row.id);s.controls={};
 population.mockImplementation(async()=>({...snapshot(),context:{...routineContext(),guestCases:cases},sourceEstablished:true,uncertain:[]}));
 const before=JSON.stringify([s.requirements,cases]);
 for(let refresh=0;refresh<3;refresh++){
  const body=await(await read('context=house')).json(),badge=await(await read('context=house&summary=1')).json();
  expect(body.rows.map((row:any)=>row.requirement.id).sort()).toEqual([named.id,blocker.id].sort());
  expect(badge.summary.current).toBe(body.rows.length);
 }
 expect(JSON.stringify([s.requirements,cases])).toBe(before);
 cases[0].followUpNote='A staff promise is now recorded for this room';
 expect((await(await read('context=house&summary=1')).json()).summary.current).toBe(4);
});

it('uses one eligibility decision for House list/summary and later shifts while preserving genuine ownership and transfers',async()=>{
 s.profile=profile('ALL');
 for(const date of ['2026-12-03','2026-12-04']){
  const turnover=routineRequirement('turnover',date),stayover=routineRequirement('stayover',date),named={...routineRequirement('turnover',date),assignedPersonId:'person-a'},incoming=routineRequirement('turnover',date),accepted=routineRequirement('stayover',date),uncertain=routineRequirement('turnover',date),blocker=req('real-blocker','person-a',{ownerFunction:'Front Desk',status:'BLOCKED'});
  uncertain.policy={...uncertain.policy,deadlineIssue:{code:'AMBIGUOUS_HISTORICAL_DEADLINE',status:'UNRESOLVED',sourceRef:uncertain.sourceRef,rawDeadline:'Today'}};
  s.requirements=[turnover,stayover,named,incoming,accepted,uncertain,blocker];s.retained=s.requirements.map(row=>row.id);
  s.controls={[incoming.id]:{transfer:{previousPersonId:'person-b',nextPersonId:'person-a',transferredAt:date+'T18:00:00Z',transferredBy:'Synthetic manager',reason:'Next shift follow-up'},dependencyIds:[],updatedAt:date+'T18:00:00Z'},[accepted.id]:{transfer:{previousPersonId:'person-b',nextPersonId:'person-a',transferredAt:date+'T17:00:00Z',transferredBy:'Synthetic manager',reason:'Retain accepted follow-up',acceptedAt:date+'T18:00:00Z'},dependencyIds:[],updatedAt:date+'T18:00:00Z'}};
  population.mockImplementation(async()=>({...snapshot(),context:{...routineContext(date),controls:s.controls},sourceEstablished:true,uncertain:[]}));
  const before=JSON.stringify([s.requirements,s.controls]);
  for(let refresh=0;refresh<3;refresh++){
   const body=await(await read('context=house')).json(),summary=await(await read('context=house&summary=1')).json();
   expect(body.rows.map((row:any)=>row.requirement.id).sort()).toEqual([named.id,incoming.id,accepted.id,uncertain.id,blocker.id].sort());expect(summary.summary).toMatchObject({current:5,pending:1,incoming:1});
   expect(JSON.stringify([s.requirements,s.controls])).toBe(before);
   const frontDesk=await(await read('context=front-desk')).json();expect(frontDesk.rows.map((row:any)=>row.requirement.id)).toEqual([blocker.id]);
  }
  s.controls[turnover.id]={transfer:{nextPersonId:'person-a',reason:'New genuine staff follow-up',transferredAt:date+'T18:10:00Z',transferredBy:'Synthetic manager'},dependencyIds:[],updatedAt:date+'T18:10:00Z'};
  expect((await(await read('context=house&summary=1')).json()).summary).toMatchObject({current:6,pending:2,incoming:2});
  expect((await(await read('context=personal')).json()).items.map((row:any)=>row.id)).toContain(turnover.id);
 }
});

it.each(['front-desk','house'])('omits source-only checkout/occupancy rows from the %s list AND summary after rereading, preserving assigned follow-ups',async context=>{
 s.profile=profile('ALL');
 const source=(id:string,ref:string)=>req(id,'',{source:'CLOUDBEDS',sourceRef:ref,subjectType:'ROOM',subjectId:'room-05',roomId:'room-05',ownerFunction:'Front Desk',evidenceIds:[],policy:{source:'SOURCE_TRUTH',evidencePolicy:[],verificationPolicy:'HOUSE_OS_VERIFICATION',independentVerification:false,deadlinePolicy:'SOURCE',escalationPolicy:[]}});
 const planned=source('planned','departure-reconcile-2026-12-03-R:unit');planned.observation='Checkout planned · synthetic location';
 const conflict05=source('conflict05','occupancy-reconcile-2026-12-03-unit05');conflict05.observation='Conflicting current occupancy · Room 05 Bed 1';
 conflict05.policy.deadlineIssue={code:'AMBIGUOUS_HISTORICAL_DEADLINE',status:'UNRESOLVED',sourceRef:conflict05.sourceRef,rawDeadline:'Resolve now'};
 const conflict17={...source('conflict17','occupancy-reconcile-2026-12-03-unit17'),subjectId:'room-17',roomId:'room-17',observation:'Conflicting current occupancy · Room 17 Bed 4'};
 conflict17.policy.deadlineIssue={code:'AMBIGUOUS_HISTORICAL_DEADLINE',status:'UNRESOLVED',sourceRef:conflict17.sourceRef,rawDeadline:'Resolve now'};
 const named={...planned,id:'named',assignedPersonId:'person-a'},incoming={...conflict05,id:'incoming'},accepted={...planned,id:'accepted'},complaint=req('complaint','',{ownerFunction:'Front Desk'});
 s.requirements=[planned,conflict05,conflict17,named,incoming,accepted,complaint];s.retained=s.requirements.map(r=>r.id);
 s.controls={incoming:transfer('person-b','person-a'),accepted:{...transfer('person-b','person-a'),transfer:{...transfer('person-b','person-a').transfer,acceptedAt:'2026-12-03T14:00:00Z'}}};
 const before=JSON.stringify([s.requirements,s.controls]);
 for(const reload of [0,1]){
  const body=await(await read('context='+context)).json();
  expect(body.rows.map((r:{requirement:Requirement})=>r.requirement.id).sort()).toEqual(['accepted','complaint','incoming','named']);
  expect(body.rows.find((r:{requirement:Requirement})=>r.requirement.id==='accepted').requirement.assignedPersonId).toBe('person-a');
  const summary=await(await read('context='+context+'&summary=1')).json();
  expect(summary.summary).toMatchObject({current:body.rows.length,pending:1,incoming:1});expect(readLinks).not.toHaveBeenCalled();
 }
 expect(JSON.stringify([s.requirements,s.controls])).toBe(before);
 s.requirements=s.requirements.filter(row=>row.id!=='named');s.retained=s.requirements.map(row=>row.id);
 expect((await(await read('context='+context+'&summary=1')).json()).summary.current).toBe(3);
});

it('qualifies an empty handover after excluding source reminders without pretending missing source coverage is complete',async()=>{
 s.profile=profile('ALL');s.requirements=[req('planned','',{source:'CLOUDBEDS',sourceRef:'departure-reconcile-2026-12-03-R:unit',subjectType:'ROOM',subjectId:'room-05',ownerFunction:'Front Desk',evidenceIds:[],policy:{source:'SOURCE_TRUTH',evidencePolicy:[],verificationPolicy:'HOUSE_OS_VERIFICATION',independentVerification:false,deadlinePolicy:'SOURCE',escalationPolicy:[]}})];s.controls={};s.retained=['planned'];
 s.established=false;let body=await(await read('context=front-desk')).json();expect(body.rows).toEqual([]);expect(body.readiness).toBe('INCOMPLETE');expect((await(await read('context=front-desk&summary=1')).json()).summary).toMatchObject({current:0,readiness:'INCOMPLETE'});
 s.established=true;body=await(await read('context=front-desk')).json();expect(body.rows).toEqual([]);expect(body.readiness).toBe('COMPLETE');expect((await(await read('context=front-desk&summary=1')).json()).summary).toMatchObject({current:0,readiness:'COMPLETE'});
});

it.each(['front-desk','house'])('leaves unattended property monitors in their source while preserving %s work and counts',async context=>{
 const {buildDobCaptureRequirement,evaluateDobThreeS}=await import('@/server/dob-three-s');
 const {buildNationalityCaptureRequirement,evaluateNationalityThreeS}=await import('@/server/nationality-three-s');
 const {buildGuestDataCompletenessRequirement,calculateGuestDataCoverage}=await import('@/server/guest-data-completeness-control');
 const {dobGuest,dobSnapshot,dobToday,at,date}=await import('./fixtures/dob-population');
 const {projectCurrentDobCoverage}=await import('@/server/cloudbeds-dob-coverage');
 const guests=[dobGuest('fixture',null)],source=dobSnapshot(guests);
 const dob=buildDobCaptureRequirement(evaluateDobThreeS(source,at,projectCurrentDobCoverage(dobToday(guests),source)));
 const empty={KNOWN:0,UNKNOWN:0,CONFLICT:0,INCOMPLETE:0,total:0};
 const nationality=buildNationalityCaptureRequirement(evaluateNationalityThreeS({
  population:{guests:[],date,expectedGuests:1,asOf:at,freshness:'LIVE'},currentEnumerated:0,guests:[],profiles:[],
  nationalityTruth:empty,residenceCountryTruth:empty,
 },at));
 const dated=buildGuestDataCompletenessRequirement(date,calculateGuestDataCoverage({
  expectedGuests:1,guests:[],nationalities:{countries:[],representedGuests:0,unknownGuests:0,totalGuests:1},
 }))!;
 expect([dob,nationality,dated].map(row=>row.status)).toEqual(['OPEN','OPEN','OPEN']);
 expect(dob.evidenceIds[0]).toMatch(/^[0-9a-f]{64}$/);expect(nationality.evidenceIds[0]).toMatch(/^[0-9a-f]{64}$/);
 const real=req('real-complaint','person-a',{ownerFunction:'Front Desk',relatedRequirementIds:['linked-by-case']});
 const kept=[
  real,{...dob,id:'named',assignedPersonId:'person-a'},{...dob,id:'transfer'},{...dob,id:'acknowledged'},
  {...dob,id:'independent',policy:{...dob.policy,independentVerification:true}},{...dob,id:'task-linked'},
  {...dob,id:'extra-evidence',evidenceIds:[...dob.evidenceIds,'manual-photo']},{...nationality,id:'manual-evidence',evidenceIds:['staff-note']},
  {...dated,id:'person-action'},{...dated,id:'promised',deadline:at},{...dated,id:'linked-case',guestCaseId:'guest-case-id'},{...dated,id:'linked-by-case'},
  {...dated,id:'other-subject',subjectId:'a-room'},{...dated,id:'other-source',source:'TASK' as const},
  {...dated,id:'not-a-date',sourceRef:'guest-data-completeness:2026-02-31',subjectId:'guest-data-completeness:2026-02-31'},
 ];
 s.profile=profile('ALL');s.requirements=[dob,nationality,dated,...kept];s.retained=s.requirements.map(row=>row.id);
 s.controls={transfer:transfer('person-b','person-a'),'person-action':{requirementId:'person-action',firstActionAt:at,dependencyIds:[]}};
 const data=snapshot();population.mockResolvedValue({...data,sourceEstablished:true,uncertain:[],context:{...data.context,tasks:[{requirementId:'task-linked'}]}});
 const before=JSON.stringify(data),body=await(await read('context='+context)).json();
 expect(body.rows.map((r:{requirement:Requirement})=>r.requirement.id).sort()).toEqual(kept.map(r=>r.id).sort());
 const summary=await(await read('context='+context+'&summary=1')).json();
 expect(summary.summary).toMatchObject({current:kept.length,pending:1,incoming:1});
 expect(readLinks).not.toHaveBeenCalled();expect(JSON.stringify(data)).toBe(before);
});

function automaticMove(date:string,reservationID:string):GuestCase{
 return {id:`FD-AUTO-MOVE-${reservationID}-123-56-${date}`,reservationID,category:'Room move turnover',immediateAction:'AUTO_DETECTED · Room move turnover',
  detail:'Cloudbeds assignment moved from 21 - bed 3 to 21 - bed 6. The vacated physical unit is no longer VERIFIED READY and remains blocked until Cleaning completes the published turnover/re-verification outcome.',
  status:'OPEN',guest:'Synthetic guest',time:date+'T18:00:00Z',severity:'medium',guestOwner:'Reception',opsOwner:'Cleaning',roomId:'room-21',followUpStatus:'NOT_REQUIRED',guestOutcome:'UNKNOWN',operationalOutcome:'UNCONFIRMED',blockedUnitIds:['123-56']};
}
function reminderRequirement(record:GuestCase,id:string):Requirement{
 return req(id,'',{sourceRef:record.id,subjectId:record.id,guestCaseId:record.id,ownerFunction:'Front Desk',evidenceIds:[],
  policy:{...req(id).policy,source:'PUBLISHED_STANDARD',standardId:record.noShow?'std-frontdesk-noshow':'std-frontdesk-room-move-turnover',checklistId:'check-'+id}});
}
it.each(['front-desk','house'])('keeps only guest work and transfers in %s handover when routine automation is linked',async context=>{
 s.profile=profile('ALL');
 const move=automaticMove('2026-11-25','Q'),movedYesterday=automaticMove('2026-11-26','G'),today=automaticMove('2026-12-02','A');
 const observed=newNoShowCaseControl({reservationID:'BOOKING',guestName:'Synthetic arrival',detectionKind:'OVERDUE_NON_ARRIVAL',path:'MULTI_NIGHT',nights:5,checkIn:'2026-12-01',checkOut:'2026-12-06',sourceStatus:'confirmed',operatingDate:'2026-12-02',observedAt:'2026-12-02T17:00:00Z'});
 const noShow:GuestCase={...today,id:'FD-AUTO-NOSHOW-BOOKING',reservationID:'BOOKING',immediateAction:'AUTO_DETECTED · No-show',category:'No-show',detail:noShowObservationDetail(observed),opsOwner:'Reception',blockedUnitIds:[],noShow:observed};
 const promised:GuestCase={...automaticMove('2026-11-25','P'),followUpStatus:'DUE',followUpNote:'Promised callback'};
 const retained=structuredClone(noShow);
 retained.noShow!.checkOut='2026-11-30';
 retained.noShow!.checkIn='2026-11-25';
 retained.noShow!.reservationID=retained.reservationID='ARCHIVED';
 retained.id='FD-AUTO-NOSHOW-ARCHIVED';
 retained.detail=noShowObservationDetail(retained.noShow!);
 const records=[move,movedYesterday,today,noShow,promised,retained];
 function variant(id:string,patch:Partial<Requirement>={}){
  const guest=automaticMove('2026-11-25',id.toUpperCase());records.push(guest);
  return {...reminderRequirement(guest,id),...patch};
 }
 const automatic=reminderRequirement(move,'nov25');
 const tasks=[{id:'requirement:nov25:step',source:'REQUIREMENT',requirementId:'nov25',sourceRef:'nov25',checklistId:'check-nov25',checklistItemId:'step',status:'OPEN'},
  {id:'worked-task',source:'REQUIREMENT',requirementId:'started',sourceRef:'started',status:'SUBMITTED'}] as TaskInstance[];
 s.requirements=[automatic,reminderRequirement(movedYesterday,'nov26'),reminderRequirement(today,'today'),reminderRequirement(noShow,'inferred'),reminderRequirement(promised,'callback'),
  reminderRequirement(retained,'prior-arrival'),variant('transferred'),variant('assigned',{assignedPersonId:'person-a'}),
  variant('worked',{evidenceIds:['proof']}),variant('started'),variant('sibling'),
  variant('disputed',{status:'DISPUTED'}),variant('unlinked',{guestCaseId:'mismatch'}),
  variant('independent',{policy:{...automatic.policy,standardId:'other-standard'}}),
  req('capture','',{source:'SYSTEM',ownerFunction:'Front Desk',createdAt:'2026-09-01T10:00:00Z',updatedAt:'2026-12-02T18:00:00Z'})];
 s.retained=s.requirements.map(row=>row.id);s.controls={transferred:transfer('person-b','person-a')};
 population.mockImplementation(async()=>({...snapshot(),context:{...snapshot().context,guestCases:records,tasks,at:'2026-12-02T18:00:00Z'},uncertain:[{requirement:automatic}],sourceEstablished:true}));
 const protectedGuest=s.requirements.find(r=>r.id==='sibling')!.sourceRef;
 const terminal=req('other-canonical-obligation','',{sourceRef:'other-source',guestCaseId:protectedGuest,status:'VERIFIED',evidenceIds:['proof']});
 readLinks.mockImplementation(async ({propertyId,linkedGuestCaseIds}:{propertyId:string;linkedGuestCaseIds:string[]})=>
  [...s.requirements,terminal].filter(r=>r.propertyId===propertyId&&(linkedGuestCaseIds.includes(r.sourceRef)||Boolean(r.guestCaseId&&linkedGuestCaseIds.includes(r.guestCaseId)))));
 const before=JSON.stringify([records,s.requirements,s.controls,tasks]);
 const full=await(await read('context='+context)).json(),summary=await(await read('context='+context+'&summary=1')).json();
 expect(full.rows.map((item:{requirement:Requirement})=>item.requirement.id).sort()).toEqual(['assigned','callback','capture','disputed','independent','inferred','sibling','started','transferred','unlinked','worked']);
 expect(full.currentRelevanceUncertain).toBe(0);
 expect(summary.summary).toMatchObject({current:full.rows.length,incoming:1,pending:1,readiness:'COMPLETE'});
 expect(readLinks).toHaveBeenCalledTimes(2);
 readLinks.mockResolvedValueOnce([]);
 const incomplete=await(await read('context='+context+'&summary=1')).json();
 expect(incomplete.summary).toMatchObject({current:s.requirements.length,pending:1,readiness:'INCOMPLETE'});
 readLinks.mockRejectedValue(Error('Synthetic linked history timeout'));
 const degraded=await(await read('context='+context)).json();
 expect(degraded.rows.map((v:{requirement:Requirement})=>v.requirement.id).sort()).toEqual(s.requirements.map(r=>r.id).sort());
 expect(degraded.readiness).toBe('INCOMPLETE');expect(JSON.stringify(degraded)).not.toContain('Synthetic linked history timeout');
 const partialSummary=await(await read('context='+context+'&summary=1')).json();
 expect(partialSummary.summary).toMatchObject({current:s.requirements.length,incoming:1,pending:1,readiness:'INCOMPLETE'});
 expect(JSON.stringify([records,s.requirements,s.controls,tasks])).toBe(before);
});
beforeEach(()=>{vi.clearAllMocks();s.authenticated=true;s.profile=profile();s.person={id:'person-a',active:true,operational:true,auth:{userId:'account-a',active:true},displayName:'PRIVATE NAME'};s.fail=false;s.established=true;s.requirements=[req('own'),req('incoming','person-b'),req('outgoing'),req('not-yours','person-c'),req('wrong-property','person-a',{propertyId:'OTHER'})];s.controls={incoming:transfer('person-b','person-a'),outgoing:transfer('person-a','person-d')};s.retained=s.requirements.map(r=>r.id);directory.mockResolvedValue([{id:'person-a',displayName:'PRIVATE NAME',active:true,operational:true,primaryFunction:'Bar'}]);population.mockImplementation(async()=>{if(s.fail)throw Error('PRIVATE FAILURE');return{...snapshot(),uncertain:[],sourceEstablished:s.established};});});
it.each(['Bar','Cleaning','Reception','Night Staff','Volunteer'] as const)('gives %s only its own assigned/incoming metadata',async role=>{s.profile=profile(rolePermissions[role]);const response=await read(),body=await response.json();expect(response.status).toBe(200);expect(body.items.map((r:any)=>r.id)).toEqual(['own','incoming','outgoing']);expect(body.items.map((r:any)=>r.relation)).toEqual(['OWNED','INCOMING','OUTGOING']);expect(body.items.find((r:any)=>r.id==='incoming').canAcceptTransfer).toBe(true);expect(body.items.find((r:any)=>r.id==='outgoing').canAcceptTransfer).toBe(false);expect(body.summary).toMatchObject({current:3,incoming:1,outgoing:1,owned:2});expect(JSON.stringify(body)).not.toMatch(/PRIVATE|person-b|person-c|person-d|wrong-property|not-yours/);expect(directory).not.toHaveBeenCalled();expect(readLinks).not.toHaveBeenCalled();expect(body.items[0].canonicalHref).toBe(rolePermissions[role].includes('OPERATIONS_VIEW')?'/operations/requirements/own':null);});
it('does not let personal read authority open either full-queue context',async()=>{expect((await read('context=house')).status).toBe(403);expect((await read('context=front-desk')).status).toBe(403);expect(population).not.toHaveBeenCalled();});
it.each(['STAFF_OVERVIEW_VIEW','SHIFT_EXECUTION'] as const)('requires %s independently',async permission=>{s.profile=profile(rolePermissions.Bar.filter(p=>p!==permission));expect((await read()).status).toBe(403);expect(population).not.toHaveBeenCalled();});
it('rejects property access loss and anonymous reads before source access',async()=>{s.profile=profile('ALL',['OTHER']);expect((await read()).status).toBe(403);s.authenticated=false;expect((await read()).status).toBe(401);expect(population).not.toHaveBeenCalled();});
it.each(['missing','inactive','auth-inactive','wrong-account','nonoperational'] as const)('keeps %s Person binding unavailable rather than empty',async kind=>{if(kind==='missing')s.person=null;else if(kind==='inactive')s.person.active=false;else if(kind==='auth-inactive')s.person.auth.active=false;else if(kind==='wrong-account')s.person.auth.userId='another-account';else s.person.operational=false;expect((await read()).status).toBe(409);expect(population).not.toHaveBeenCalled();});
it.each(['context=personal&personId=person-b','context=personal&property=OTHER','context=personal&context=house','context=all','context=personal&summary=0'])('rejects caller scope overrides: %s',async query=>{expect((await read(query)).status).toBe(400);expect(population).not.toHaveBeenCalled();});
it('returns no row/directory/private metadata in a personal summary',async()=>{const body=await(await read('context=personal&summary=1')).json();expect(Object.keys(body)).toEqual(['ok','summary']);expect(JSON.stringify(body)).not.toMatch(/PRIVATE|"id"|person-a/);});
it('distinguishes a verified empty subset from missing source coverage and failed source reads',async()=>{s.retained=[];let response=await read(),body=await response.json();expect(body.summary).toMatchObject({current:0,readiness:'COMPLETE'});s.established=false;body=await(await read()).json();expect(body.summary).toMatchObject({current:0,readiness:'INCOMPLETE'});s.fail=true;response=await read();expect(response.status).toBe(503);expect(JSON.stringify(await response.json())).not.toContain('PRIVATE');});
it('keeps uncertain current relevance qualified without exposing other peoples uncertainty counts',async()=>{population.mockResolvedValue({...snapshot(),sourceEstablished:true,uncertain:[{requirement:s.requirements[0]}]});let body=await(await read()).json();expect(body.summary.readiness).toBe('INCOMPLETE');expect(body).not.toHaveProperty('currentRelevanceUncertain');population.mockResolvedValue({...snapshot(),sourceEstablished:true,uncertain:[{requirement:s.requirements[3]}]});body=await(await read()).json();expect(body.summary.readiness).toBe('COMPLETE');s.profile=profile('ALL');expect((await(await read('context=house')).json()).currentRelevanceUncertain).toBe(1);});
it('preserves original deadline/request/ownership clocks, and filters released items without mutation',async()=>{const before=JSON.stringify([s.requirements,s.controls]),body=await(await read()).json(),incoming=body.items.find((r:any)=>r.id==='incoming');expect(incoming).toMatchObject({createdAt:'2026-11-25T16:00:00Z',deadline:'2026-11-26T00:00:00Z',requestedAt:'2026-11-25T18:00:00Z'});expect(JSON.stringify([s.requirements,s.controls])).toBe(before);s.retained=s.retained.filter(id=>id!=='incoming');expect((await(await read()).json()).items.map((r:any)=>r.id)).not.toContain('incoming');});
it('uses canonical accepted ownership after reopening, excluding the obsolete source assignee',async()=>{s.controls.incoming.transfer.acceptedAt='2026-11-25T18:05:00Z';s.controls.incoming.transfer.acceptedBy='PRIVATE NAME';const before=JSON.stringify([s.requirements,s.controls]);const body=await(await read()).json();expect(body.items.find((r:any)=>r.id==='incoming')).toMatchObject({relation:'OWNED',receivedAt:'2026-11-25T18:05:00Z',acceptedAt:'2026-11-25T18:05:00Z',canAcceptTransfer:false});s.person.id='person-b';const former=await(await read()).json();expect(former.items.map((r:any)=>r.id)).not.toContain('incoming');expect(JSON.stringify([s.requirements,s.controls])).toBe(before);});
it('retains full manager projection but gates displayed acceptance by execution permission',async()=>{s.profile=profile(['OPERATIONS_VIEW','HANDOVER_VIEW']);const body=await(await read('context=house')).json();expect(body.rows).toHaveLength(4);expect(body.rows[0].requirement.observation).toBe('PRIVATE OBSERVATION');expect(body.rows.every((r:any)=>!r.canAcceptTransfer)).toBe(true);});
it('scopes Front Desk by explicit function or canonical owner/receiver rather than names',async()=>{const rows=[{requirement:req('fd','x',{ownerFunction:'RECEPTION'}),transfer:null},{requirement:req('night','night'),transfer:null},{requirement:req('incoming','other'),transfer:{pending:true,nextPersonId:'night'}},{requirement:req('bar','x'),transfer:null}];expect(scopedHandoverRows(rows,'front-desk',null,[{id:'night',primaryFunction:'Night Staff'}]).map(r=>r.requirement.id)).toEqual(['fd','night','incoming']);});
it('keeps custom full-access accounts discoverable and preserves exact personal/deep link boundaries',()=>{expect(standaloneHandoverNeeded(profile(['OPERATIONS_VIEW','HANDOVER_VIEW']))).toBe(true);expect(standaloneHandoverNeeded(profile('ALL'))).toBe(false);expect(existingHandoverAccess(profile())).toBe(false);expect(personalHandoverAccess(profile())).toBe(true);expect(handoverHref('personal')).toBe('/operations/staff-overview/handover');expect(handoverHref('front-desk')).toBe('/operations/handover?context=front-desk&from=front-desk');});
