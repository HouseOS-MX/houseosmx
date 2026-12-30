import {sharedChecks} from '@/domain/dorm-inspection';
import {dormBedIds} from '@/domain/turnover-acceptance';
const dormInput=(room:string,day:string)=>({day,room,version:0,checks:sharedChecks.map(c=>c.id)});
import {PRIVATE_ROOM_CRITERIA} from "@/domain/private-room-inspection";
import {projectSharedRead} from './helpers/project-shared-read';
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import type {AccessProfile} from "@/config/access/permissions";
import type {Requirement} from "@/domain/requirement";
import type {RequirementLifecycleControl} from "@/domain/requirement-lifecycle";
import {cloudbedsRequirementSourceRef,normalizeCloudbedsWorkRecord,type CloudbedsWorkItem,type CloudbedsWorkQueue,type CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {TURNOVER_ACCEPTANCE_CRITERIA,TURNOVER_VERIFIED_READY_STANDARD, PRIVATE_ROOM_STANDARD} from "@/domain/turnover-acceptance";
import {activeRequirement} from "@/domain/requirement";
import {applyRequirementLifecycle} from "@/domain/requirement-lifecycle";
import {roomMoveCaseSafetyKey} from '@/domain/room-move-physical-reconciliation';

const mock=vi.hoisted(()=>({
 user:{id:"synthetic-cleaner",displayName:"Synthetic Cleaner",userCode:"98"} as {id:string;displayName:string;userCode:string}|null,
 profile:null as AccessProfile|null,queue:{} as CloudbedsWorkQueue,rows:[] as Requirement[],controls:{} as Record<string,RequirementLifecycleControl>,
 dorm:[] as unknown[],work:{} as Record<string,CloudbedsWorkState>,revision:10,house:{guestCases:[]} as any,tools:{people:[],maintenanceTickets:[]} as any,
 save:vi.fn(),sync:vi.fn(),events:vi.fn(),lifecycle:vi.fn(),profileRead:vi.fn(),projectionRead:vi.fn(),projectionIncomplete:false,conflicts:0,alwaysConflict:false,refreshFailure:false,lifecycleFailure:false,physicalCommit:vi.fn(),physicalConflict:false,physicalUncertain:false,today:null as any,
 prelaunch:false,modeFailure:false,fields:vi.fn(),fullRead:vi.fn(),batch:vi.fn(),
}));
vi.mock('@/server/operating-mode',()=>({readOperatingMode:async()=>{if(mock.modeFailure)throw Error('Mode unavailable');return{prelaunchCalendarAdmission:mock.prelaunch}}}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"synthetic-session"})})}));
vi.mock("@/server/access-control",()=>({resolvedAccessProfileForUser:async()=>{mock.profileRead();return mock.profile},permissionDenied:(permission:string)=>Response.json({error:`Permission required: ${permission}.`},{status:403})}));
vi.mock("@/server/house-store",()=>({
 readSharedDocumentFields:async(scope:string,fields:readonly string[])=>{mock.fields(scope,fields);return structuredClone(projectSharedRead({scope,revision:mock.revision,state:scope==='house'?mock.house:mock.tools},fields))},
 sessionUser:async()=>mock.user,
 getSharedDocument:async(scope:string)=>{if(scope.startsWith("dorm-inspections-"))return mock.dorm.length?{scope,state:structuredClone(mock.dorm),revision:mock.dorm.length}:null;mock.fullRead(scope);return{scope,revision:mock.revision,state:structuredClone(scope==="house"?mock.house:scope==="tools"?mock.tools:mock.work)}},
 getSharedDocumentsRaw:async(scopes:string[])=>{mock.batch(scopes);return new Map(scopes.map(scope=>[scope,{scope,revision:mock.revision,state:structuredClone(scope==="tools"?mock.tools:scope==="requirement-lifecycle-v1"?{controls:mock.controls}:mock.work)}]))},
 saveSharedDocument:async(scope:string,state:Record<string,CloudbedsWorkState>,revision:number)=>{
  mock.save(scope,state,revision);await Promise.resolve();
  if(mock.alwaysConflict||revision!==mock.revision){mock.conflicts++;return{ok:false,current:{scope,state:structuredClone(mock.work),revision:mock.revision}}}
  mock.work=structuredClone(state);mock.revision++;return{ok:true,document:{scope,state:structuredClone(state),revision:mock.revision}};
 },
 commitRoomMoveDocuments:async(writes:any[])=>{mock.physicalCommit(writes);if(mock.physicalUncertain)throw Error('Unknown transaction outcome');const write=writes.find(w=>!w.assertOnly);if(mock.physicalConflict||write.expectedRevision!==mock.revision)return{ok:false};const room=writes.find(w=>w.scope.startsWith("dorm-inspections-"));
 if(room&&room.expectedRevision!==mock.dorm.length)return{ok:false};
 if(room&&!room.assertOnly)mock.dorm=structuredClone(room.state);
 mock.work=structuredClone(write.state);mock.revision++;return{ok:true};},
}));
vi.mock("@/server/cloudbeds-operations",()=>({getCloudbedsOperationsContext:async()=>({queue:mock.queue,today:mock.today})}));
vi.mock("@/server/binding-store",()=>({listAllRequirements:async()=>mock.rows,appendOperationalEvent:async(input:unknown)=>mock.events(input)}));
vi.mock("@/server/current-requirement-demand",()=>({getCurrentRequirementPopulation:async(input:any)=>{
 mock.projectionRead(input);
 const rows=mock.rows.filter(row=>input.sourceRefs.includes(row.sourceRef)).map(row=>row.currentDemand?{...row,status:mock.work[input.queue.turnover.find((item:CloudbedsWorkItem)=>cloudbedsRequirementSourceRef(item)===row.sourceRef)!.id]?.status==='SUBMITTED'?'WAITING_VERIFICATION' as const:'OPEN' as const}:row);
 return{current:rows.map(row=>applyRequirementLifecycle(row,mock.controls[row.id])).filter(activeRequirement),sourceEstablished:!mock.projectionIncomplete,controls:mock.controls,retainedRequirements:mock.rows};
}}));
vi.mock("@/server/requirement-lifecycle-store",()=>({getRequirementLifecycleControl:async(id:string)=>mock.controls[id]??null,REQUIREMENT_LIFECYCLE_SCOPE:'requirement-lifecycle-v1',controlsFromLifecycleDocument:(doc:any)=>doc?.state?.controls||{}}));
vi.mock("@/server/requirement-lifecycle-service",()=>({applyRequirementLifecycleAction:async(id:string,action:{type:string})=>{
 mock.lifecycle(id,action);if(mock.lifecycleFailure)throw Error("Lifecycle storage unavailable");
 const control={...mock.controls[id],requirementId:id,dependencyIds:[],updatedAt:"2026-10-01T18:01:00Z",...(action.type==="ACKNOWLEDGE"?{firstAcknowledgedAt:"2026-10-01T18:01:00Z"}:{firstActionAt:"2026-10-01T18:01:01Z"})};mock.controls[id]=control;return{control,requirement:mock.rows.find(row=>row.id===id),document:{scope:'requirement-lifecycle-v1',revision:1,state:{controls:mock.controls}}};
}}));
vi.mock("@/server/requirement-engine",()=>({
 getRequirementQueue:()=>{throw Error("Full-house reconciliation is forbidden on the action path")},
 syncCloudbedsHousekeepingCandidates:async(input:{items:CloudbedsWorkItem[];workState:Record<string,CloudbedsWorkState>})=>{
  mock.sync(input);if(mock.refreshFailure)throw Error("Requirement storage unavailable");
  return input.items.map(item=>{const row=mock.rows.find(row=>row.sourceRef===cloudbedsRequirementSourceRef(item))!;const status=input.workState[item.id].status;row.status=status==="SUBMITTED"?"WAITING_VERIFICATION":status==="VERIFIED"?"VERIFIED":status==="IN_PROGRESS"?"IN_PROGRESS":"OPEN";return row});
 },
}));
import {POST} from "@/app/api/housekeeping/work/route";
const date="2026-10-01";
const item=(id:string):CloudbedsWorkItem=>({id,kind:"TURNOVER",reservationID:`synthetic-${id}`,guestName:"Synthetic Guest",roomID:`synthetic-unit-${id}`,roomName:`Bed ${id}`,units:1,priority:"STANDARD",ownerFunction:"Cleaning",dueAt:"Today",outcome:"Clean and independently verify",evidence:"Confirmed departure",workReleased:true});
const requirement=(item:CloudbedsWorkItem):Requirement=>({id:`REQ-${item.id}`,key:`synthetic-key-${item.id}`,propertyId:"8335835769864192",source:"CLOUDBEDS",sourceRef:cloudbedsRequirementSourceRef(item),subjectType:"ROOM",subjectId:item.roomID!,observation:"Synthetic turnover",requiredOutcome:"Verified ready",priority:"NORMAL",status:"OPEN",ownerFunction:"Cleaning",policy:{source:"SOURCE_TRUTH",evidencePolicy:[],verificationPolicy:"HOUSE_OS_VERIFICATION",independentVerification:true,deadlinePolicy:"SOURCE",escalationPolicy:[]},evidenceIds:[],createdAt:"2026-10-01T18:00:00Z",updatedAt:"2026-10-01T18:00:00Z"});
const post=(workId="A",action="START",extra:Record<string,unknown>={})=>POST(new Request("https://synthetic.invalid/api/housekeeping/work",{method:"POST",body:JSON.stringify({date,workId,action,...extra})}));
const acceptanceCriteria=TURNOVER_ACCEPTANCE_CRITERIA.map(row=>row.id);
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-01T18:00:00Z'));
 vi.clearAllMocks();mock.user={id:"synthetic-cleaner",displayName:"Synthetic Cleaner",userCode:"98"};mock.profile={id:"synthetic",label:"Synthetic",mode:"USER",properties:["8335835769864192"],permissions:"ALL"};
 mock.queue={ok:true,date,asOf:"2026-10-01T18:00:00Z",sourceFreshness:"LIVE",housekeepingAvailable:true,counts:{turnoverItems:3,arrivalReadinessItems:0,sameDayTurnarounds:0,unassignedDepartures:0,unassignedArrivals:0},turnover:[item("A"),item("B"),item("C")],arrivalReadiness:[]};
 mock.rows=mock.queue.turnover.map(requirement);mock.controls={};mock.work={};mock.dorm=[];mock.revision=10;mock.house={operatingDate:date,guestCases:[]};mock.tools={people:[{id:"cleaner-person",userCode:"98"}],maintenanceTickets:[]};mock.conflicts=0;mock.alwaysConflict=false;mock.refreshFailure=false;mock.lifecycleFailure=false;mock.projectionIncomplete=false;mock.physicalConflict=false;mock.physicalUncertain=false;mock.today=null;mock.prelaunch=false;mock.modeFailure=false;
});

function bridgeFixture(){
 vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-01T18:00:00Z'));
 const row={id:'FD-AUTO-MOVE-SYNTHETIC-123-3-2026-09-29',reservationID:'SYNTHETIC',category:'Room move turnover',immediateAction:'AUTO_DETECTED · Room move turnover',guest:'Synthetic Guest',time:'2026-09-29T19:35:00Z',severity:'medium',detail:'Moved to Bed 6',guestOwner:'Reception',opsOwner:'Cleaning',status:'OPEN',roomId:'room-25',blockedUnitIds:['123-3'],guestOutcome:'UNKNOWN'} as any;
 const target={...item('A'),id:`turnover-${date}-123-3`,roomID:'123-3',houseRoomId:'room-25',mappingConfidence:'EXACT_LABEL',roomOccupied:false,roomBlocked:false} as CloudbedsWorkItem;
 row.roomMovePhysicalReconciliations=[{operationId:'synthetic-operation',caseId:row.id,caseSafetyKey:roomMoveCaseSafetyKey(row),originalRequirementId:'original-guest',propertyId:'8335835769864192',date,unitId:'123-3',workId:target.id,sourceRef:target.id,requirementId:'REQ-'+target.id,reconciledAt:'2026-10-01T17:59:00Z',actorId:'synthetic-frontdesk',actorName:'Synthetic Front Desk',note:'Physically reconciled exact bed',sourceAt:'2026-10-01T17:58:00Z',sourceRevision:20}];
 mock.house={guestCases:[row],rooms:{'room-25':'DIRTY'}};mock.queue.turnover=[target];mock.queue.asOf='2026-10-01T17:59:30Z';mock.work={[target.id]:{status:'OPEN',evidence:[],updatedAt:'2026-10-01T17:59:00Z'}};mock.rows=[requirement(target)];mock.today={sync:{scope:'canonical:8335835769864192:pms-today',revision:20}};
 return{row,target};
}

function routineMoveFixture(){
 const {row,target}=bridgeFixture();delete row.roomMovePhysicalReconciliations;
 vi.setSystemTime(new Date(date+'T18:00:05Z'));
 Object.assign(row,{id:`FD-AUTO-MOVE-SYNTHETIC-123-3-${date}`,time:date+'T17:59:00Z',followUpStatus:'NOT_REQUIRED',detail:'Cloudbeds assignment moved from Room 25 Bed 3 to Room 25 Bed 6. The vacated physical unit is no longer VERIFIED READY and remains blocked until Cleaning completes the published turnover/re-verification outcome.'});
 const moveId=`room-move:${date}:SYNTHETIC:123-3>123-6`;
 Object.assign(target,{reservationID:'SYNTHETIC',readinessReason:'ROOM_MOVE',roomMoveId:moveId,assignmentChangedAt:date+'T17:58:00Z',previousRoomIDs:['123-3'],requirementSourceRef:`${target.id}:move:${moveId}`,sourceObservedAt:mock.queue.asOf,releaseState:'RELEASED'});
 mock.queue.property={id:'8335835769864192',name:'Synthetic Apapacho'};mock.house.operatingDate=date;mock.rows=[requirement(target)];
 return{row,target};
}
describe('routine canonical move without duplicate Reception reconciliation',()=>{
 it('runs the existing Cleaning and independent inspection commands with no case acknowledgment or history mutation',async()=>{
  const {row,target}=routineMoveFixture(),before=JSON.stringify(row);
  expect((await post(target.id,'START')).status).toBe(200);expect((await post(target.id,'SUBMIT')).status).toBe(200);
  expect((await post(target.id,'VERIFY',{acceptanceCriteria:dormBedIds,dorm:dormInput('room-25',date)})).status).toBe(409);
  mock.user!.displayName='Synthetic Independent Reception';expect((await post(target.id,'VERIFY',{acceptanceCriteria:dormBedIds.slice(1)})).status).toBe(400);
  expect((await post(target.id,'VERIFY',{acceptanceCriteria:dormBedIds,dorm:dormInput('room-25',date)})).status).toBe(200);
  expect(mock.work[target.id].status).toBe('VERIFIED');expect(JSON.stringify(mock.house.guestCases[0])).toBe(before);
  expect(row.roomMovePhysicalReconciliations).toBeUndefined();expect(mock.save).not.toHaveBeenCalled();expect(mock.physicalCommit).toHaveBeenCalledTimes(3);
 });
 it.each(['other-case','room-hold','room-control','maintenance','unknown-transaction','stale-source','occupied','wrong-property','Do Not Disturb','Service refused'])('retains the independent %s guard without a record mutation or retry',async kind=>{
  const {target}=routineMoveFixture();
  if(kind==='other-case')mock.house.guestCases.push({id:'independent',status:'OPEN',blockedUnitIds:['123-3'],containment:true});
  if(kind==='room-hold')mock.house.rooms['room-25']='SPECIAL_HOLD';
  if(kind==='room-control')mock.house.roomControls={'room-25':{status:'BLOCKED'}};
  if(kind==='maintenance')mock.tools.maintenanceTickets=[{sourceWorkId:target.id,defectImpact:'BLOCKING',status:'OPEN'}];
  if(kind==='unknown-transaction')mock.physicalUncertain=true;
  if(kind==='stale-source')mock.queue.asOf=date+'T17:00:00Z';
  if(kind==='Do Not Disturb'||kind==='Service refused')target.entryHold=kind;
  if(kind==='occupied')target.roomOccupied=true;if(kind==='wrong-property')mock.queue.property!.id='OTHER';
  const before=JSON.stringify(mock.work),response=await post(target.id,'START');expect(response.status).toBe(kind==='unknown-transaction'?503:409);
  expect(JSON.stringify(mock.work)).toBe(before);expect(mock.save).not.toHaveBeenCalled();expect(mock.physicalCommit).toHaveBeenCalledTimes(kind==='unknown-transaction'?1:0);
 });
});
describe('physically reconciled room-move canonical Cleaning execution',()=>{
 it('preserves pre07 LIVE Front Desk compatibility while retaining exact physical CAS assertions',async()=>{
  const{row,target}=bridgeFixture();vi.setSystemTime(new Date('2026-10-01T06:00:00-06:00'));mock.house.operatingDate='2026-09-30';mock.modeFailure=true;
  const proof=row.roomMovePhysicalReconciliations[0];proof.sourceAt=new Date(Date.now()-90000).toISOString();proof.reconciledAt=new Date(Date.now()-60000).toISOString();mock.work[target.id].updatedAt=proof.reconciledAt;mock.queue.asOf=new Date(Date.now()-30000).toISOString();
  expect((await post(target.id,'START',{prelaunchCalendarAdmission:false})).status).toBe(200);expect(mock.physicalCommit).toHaveBeenCalledTimes(1);expect(mock.save).not.toHaveBeenCalled();expect(mock.physicalCommit.mock.calls[0][0][0].scope).toBe('housekeeping-2026-10-01');
 });
 it('rejects an expired canonical queue before any bridged write even when the client claims prelaunch admission',async()=>{
  const{target}=bridgeFixture();mock.queue.asOf='2026-10-01T17:54:59Z';expect((await post(target.id,'START',{prelaunchCalendarAdmission:true})).status).toBe(409);expect(mock.physicalCommit).not.toHaveBeenCalled();expect(mock.save).not.toHaveBeenCalled();
 });
 it('persists START, SUBMIT and independent dorm verification while preserving Guest recovery',async()=>{
  const{row,target}=bridgeFixture(),before=structuredClone(row);
  expect((await post(target.id,'START')).status).toBe(200);expect((await post(target.id,'SUBMIT')).status).toBe(200);
  expect((await post(target.id,'VERIFY',{acceptanceCriteria:dormBedIds,dorm:dormInput('room-25',date)})).status).toBe(409);mock.user!.displayName='Synthetic Independent Front Desk';
  expect((await post(target.id,'VERIFY',{acceptanceCriteria:dormBedIds.slice(1)})).status).toBe(400);
  expect((await post(target.id,'VERIFY',{acceptanceCriteria:dormBedIds,dorm:dormInput('room-25',date)})).status).toBe(200);
  expect(mock.work[target.id].status).toBe('VERIFIED');expect(mock.house.guestCases[0]).toEqual(before);expect(mock.save).not.toHaveBeenCalled();expect(mock.physicalCommit).toHaveBeenCalledTimes(3);
  expect(mock.physicalCommit.mock.calls[0][0].filter((w:any)=>w.assertOnly).map((w:any)=>w.scope)).toEqual(['house','canonical:8335835769864192:pms-today','tools','requirement-lifecycle-v1']);
 });
 it.each(['other-hold','occupied','stale','old-acceptance','terminal-binding','wrong-binding','missing-source','room-hold','maintenance','assignment'])('denies %s without physical work mutation',async kind=>{
  const{target}=bridgeFixture();
  if(kind==='other-hold')mock.house.guestCases.push({id:'independent-hold',status:'OPEN',blockedUnitIds:['123-3']});
  if(kind==='occupied')target.roomOccupied=true;if(kind==='stale')mock.queue.asOf='2026-10-01T17:54:59Z';
  if(kind==='old-acceptance'){mock.work[target.id].status='VERIFIED';mock.work[target.id].verifier='Old';}
  if(kind==='terminal-binding')mock.rows[0].status='VERIFIED';if(kind==='wrong-binding')mock.rows[0].id='different-requirement';if(kind==='missing-source')mock.today=null;
  if(kind==='room-hold')mock.house.rooms['room-25']='SPECIAL_HOLD';if(kind==='maintenance')mock.tools.maintenanceTickets=[{sourceWorkId:target.id,defectImpact:'BLOCKING',status:'OPEN'}];
  if(kind==='assignment'){mock.rows[0].assignedPersonId='another-cleaner';mock.profile!.permissions=['CLEANING_START'];}
  expect((await post(target.id,'START')).status).toBe(kind==='assignment'?403:409);expect(mock.physicalCommit).not.toHaveBeenCalled();expect(mock.save).not.toHaveBeenCalled();
 });
 it.each(['conflict','uncertain'])('does not replay a physical %s save or claim success',async kind=>{
  const{target}=bridgeFixture();mock.physicalConflict=kind==='conflict';mock.physicalUncertain=kind==='uncertain';
  const response=await post(target.id,'START');expect(response.status).toBe(kind==='conflict'?409:503);if(kind==='uncertain')expect(await response.json()).toMatchObject({committed:'UNKNOWN'});
  expect(mock.physicalCommit).toHaveBeenCalledTimes(1);expect(mock.work[target.id].status).toBe('OPEN');
 });
 it('ignores a forged or removed client physical-block projection and checks canonical cases',async()=>{
  const{target}=bridgeFixture();mock.house.guestCases.push({id:'independent-hold',status:'OPEN',blockedUnitIds:['123-3']});
  expect((await post(target.id,'START',{physicalBlocks:{status:'CURRENT',unitIds:[]}})).status).toBe(409);
  expect((await post(target.id,'START')).status).toBe(409);expect(mock.physicalCommit).not.toHaveBeenCalled();
 });
});
afterEach(()=>vi.useRealTimers());

describe("canonical Housekeeping action route and CAS",()=>{
 it("binds two dorm beds to one shared pass without releasing a sibling, including across reload",async()=>{
  for(const item of mock.queue.turnover){
   item.houseRoomId=item.id==='C'?'room-4':'room-2';
   mock.work[item.id]={status:'SUBMITTED',evidence:[],updatedBy:'Other'};
  }
  const dorm=dormInput('room-2',date);
  expect((await post('A','VERIFY',{acceptanceCriteria,dorm})).status).toBe(400);
  expect((await post('A','VERIFY',{acceptanceCriteria:dormBedIds,dorm:{...dorm,checks:[]}})).status).toBe(409);
  expect(mock.dorm).toHaveLength(0);
  expect((await post('A','VERIFY',{acceptanceCriteria:dormBedIds,dorm})).status).toBe(200);
  expect(mock.dorm).toHaveLength(1);
  expect(mock.work.B.status).toBe('SUBMITTED');
  const first=structuredClone(mock.work.A);
  const next={acceptanceCriteria:dormBedIds,dorm:{...dorm,checks:[],version:1}};
  expect((await post('C','VERIFY',next)).status).toBe(409);
  expect((await post('B','VERIFY',{...next,dorm})).status).toBe(409);
  expect((await post('B','VERIFY',{...next,acceptanceCriteria:dormBedIds.filter(id=>id!=='DB9')})).status).toBe(400);
  expect((await post('B','VERIFY',next)).status).toBe(200);
  expect(mock.work.A).toEqual(first);
  expect(mock.work.B.acceptance?.criteria).toEqual(dormBedIds);
  expect(mock.dorm).toHaveLength(1);
  expect(mock.physicalCommit.mock.calls.at(-1)?.[0]).toContainEqual(expect.objectContaining({assertOnly:true,expectedRevision:1}));
 });
 it('records a failed dorm independently and denies a release from another device',async()=>{
  for(const item of mock.queue.turnover){
   item.houseRoomId='room-2';
   mock.work[item.id]={status:'SUBMITTED',evidence:[],updatedBy:'Other'};
  }
  const dorm=dormInput('room-2',date);
  expect((await post('A','REJECT',{reason:'Dirty floor',dorm})).status).toBe(200);
  expect(mock.dorm[0]).toMatchObject({failure:'Dirty floor',room:'room-2',checks:[]});
  expect((await post('B','VERIFY',{acceptanceCriteria:dormBedIds,dorm:{...dorm,version:1}})).status).toBe(409);
  expect(mock.work.B.status).toBe('SUBMITTED');
 });
 it.each(['planned','approved-late','expired'] as const)('does not turn retained %s departure planning into Cleaning execution',async kind=>{
  const {buildCloudbedsOperationsQueue}=await vi.importActual<typeof import('@/server/cloudbeds-operations')>('@/server/cloudbeds-operations');
  vi.setSystemTime(new Date(`${date}T16:14:19.466Z`));const sourceAt=new Date(Date.now()-(kind==='expired'?300001:230972)).toISOString();
  const stay={reservationID:'synthetic-planned-stay',guestName:'Synthetic guest',guestCount:1,guestCountEstimated:false,occupiedUnits:1,roomID:'cb-24-1',roomName:'24 - bed 1',assignedRooms:[{roomID:'cb-24-1',roomName:'24 - bed 1'}],status:'checked_in',checkIn:date,checkOut:date,estimatedArrivalTime:null};
  const source:import('@/server/cloudbeds').CloudbedsTodaySnapshot={ok:true,source:'cloudbeds',property:{id:'8335835769864192',name:'Apapacho'},date,asOf:sourceAt,counts:{arrivals:0,departures:1,arrivalUnits:0,pendingArrivalUnits:0,departureUnits:1,pendingDepartureUnits:1,inHouseReservations:1,inHouseGuests:1,occupiedUnits:1,availableUnits:121,bookedUnits:1,configuredBedCapacity:122,liveRoomUnits:122,occupancyPct:0,occupancyEstimated:false,housekeepingAvailable:true,dirtyUnits:0,vacantDirtyUnits:0},arrivals:[],departures:[stay],inHouse:[stay],rooms:[],housekeeping:[{roomID:'cb-24-1',roomName:'24 - bed 1',roomTypeID:null,roomTypeName:null,roomOccupied:true,roomCondition:'clean',roomBlocked:false,doNotDisturb:false,refusedService:false,vacantPickup:false}]};
  const lateCheckoutState=kind==='approved-late'?{[stay.reservationID]:{reservationID:stay.reservationID,guestName:stay.guestName,checkoutTime:'13:30',checkoutMinute:810,approvedBy:'Synthetic authorized manager',approvedAt:sourceAt}}:undefined;
  mock.queue={...buildCloudbedsOperationsQueue(source,{sourceConfirmation:{at:sourceAt,current:kind!=='expired'},lateCheckoutState}),sourceFreshness:'LIVE'};
  const target=mock.queue.turnover[0];expect(target.workReleased).toBe(false);if(kind==='planned'){expect(target.departureCheckout?.state).toBe('NOT_DUE');expect(target.dueAt).not.toBe('Resolve now');}
  const response=await post(target.id,'START');expect(response.status).toBe(kind==='planned'?404:409);
  const error=(await response.json()).error as string;expect(error).toMatch(kind==='planned'?/not an active Cleaning turnover/:kind==='approved-late'?/Cloudbeds reports this unit as occupied/:/canonical Housekeeping date\/source is unavailable/);
  if(kind==='approved-late')expect(target).toMatchObject({releaseState:'LATE_CHECKOUT_HOLD',departureReleaseTime:'13:30'});
  expect(mock.profileRead).toHaveBeenCalled();expect(mock.save).not.toHaveBeenCalled();expect(mock.physicalCommit).not.toHaveBeenCalled();expect(mock.lifecycle).not.toHaveBeenCalled();expect(mock.sync).not.toHaveBeenCalled();expect(mock.events).not.toHaveBeenCalled();
 });
 it('admits the exact current calendar-day work before 07:00 from its canonical source',async()=>{
  vi.setSystemTime(new Date('2026-10-01T06:00:00-06:00'));mock.queue.asOf=new Date().toISOString();mock.house.operatingDate='2026-09-30';mock.prelaunch=true;
  expect((await post()).status).toBe(200);expect(mock.save.mock.calls[0][0]).toBe('housekeeping-2026-10-01');
 });
 it.each(['LIVE','UNAVAILABLE','FORGED'])('preserves existing Front Desk calendar-day action admission before 07:00 with %s mode/client evidence',async kind=>{
  vi.setSystemTime(new Date('2026-10-01T06:00:00-06:00'));mock.queue.asOf=new Date().toISOString();mock.house.operatingDate='2026-09-30';mock.modeFailure=kind==='UNAVAILABLE';
  expect((await post('A','START',{prelaunchCalendarAdmission:true})).status).toBe(200);expect(mock.save.mock.calls[0][0]).toBe('housekeeping-2026-10-01');
 });
 it.each(['2026-09-30','2026-10-02'])('denies a %s write even if a queue carries that forged date',async day=>{
  mock.prelaunch=true;mock.queue.date=day;expect((await post('A','START',{date:day})).status).toBe(409);expect(mock.save).not.toHaveBeenCalled();
 });
 it.each(['2026-10-01T17:54:59Z','2026-10-01T18:01:00Z','invalid'])('denies stale/future/unknown confirmation %s without a write',async asOf=>{
  mock.queue.asOf=asOf;expect((await post()).status).toBe(409);expect(mock.save).not.toHaveBeenCalled();
 });
 it("blocks occupied turnover execution without mutating work or evidence",async()=>{mock.queue.turnover[0].roomOccupied=true;expect((await post()).status).toBe(409);expect(mock.save).not.toHaveBeenCalled();expect(mock.events).not.toHaveBeenCalled()});
 it("inherits canonical source-current backing for an auto-verified stored turnover without a full-house refresh",async()=>{
  mock.rows[0]={...mock.rows[0],status:'OPEN',currentDemand:{projectionOnly:true,storedStatus:'VERIFIED',sourceRef:'A',unitId:'synthetic-unit-A',workStatus:'OPEN',physicalExecutionBlocked:false,reason:'Canonical current physical work'}};
  const response=await post();expect(response.status).toBe(200);expect(mock.work.A.status).toBe('IN_PROGRESS');
  expect(mock.projectionRead.mock.calls[0][0]).toMatchObject({sourceRefs:['A'],queue:mock.queue});
  expect(mock.sync.mock.calls[0][0].items.map((row:CloudbedsWorkItem)=>row.id)).toEqual(['A']);
 });
 it("does not save work when the canonical current projection is incomplete",async()=>{
  mock.projectionIncomplete=true;expect((await post()).status).toBe(409);expect(mock.save).not.toHaveBeenCalled();
 });
 it("concurrent START A+B rebases conflicts and preserves both work IDs",async()=>{const responses=await Promise.all([post("A"),post("B")]);expect(responses.map(r=>r.status)).toEqual([200,200]);expect(mock.conflicts).toBeGreaterThan(0);expect(mock.work).toMatchObject({A:{status:"IN_PROGRESS"},B:{status:"IN_PROGRESS"}});expect(mock.revision).toBe(12)});
 it("concurrent START A+B+C preserves all three independent writes",async()=>{expect((await Promise.all([post("A"),post("B"),post("C")])).map(r=>r.status)).toEqual([200,200,200]);expect(Object.values(mock.work).map(row=>row.status)).toEqual(["IN_PROGRESS","IN_PROGRESS","IN_PROGRESS"]);expect(mock.conflicts).toBeGreaterThan(0)});
 it("SUBMIT A+START B preserves both canonical outcomes through a revision conflict",async()=>{mock.work.A={status:"IN_PROGRESS",evidence:[],updatedBy:"Synthetic Cleaner"};expect((await Promise.all([post("A","SUBMIT"),post("B")])).map(r=>r.status)).toEqual([200,200]);expect(mock.work).toMatchObject({A:{status:"SUBMITTED"},B:{status:"IN_PROGRESS"}});expect(mock.rows[0].status).toBe("WAITING_VERIFICATION")});
 it("B preserves an already committed A, evidence and original update time",async()=>{mock.work.A={status:"IN_PROGRESS",evidence:[{id:"synthetic-evidence",name:"Canonical note",path:null,contentType:null,size:null,uploadedAt:null,uploadedBy:null,legacy:false}],updatedAt:"2026-10-01T18:00:00Z",updatedBy:"Synthetic Cleaner"};const before=structuredClone(mock.work.A);expect((await post("B")).status).toBe(200);expect(mock.work.A).toMatchObject(before)});
 it("reconciles only the selected bound turnover and returns durable revision plus original Requirement identity",async()=>{const response=await post();const body=await response.json();expect(body).toMatchObject({ok:true,committed:true,workRevision:11,workState:{status:"IN_PROGRESS"},requirement:{id:"REQ-A",createdAt:"2026-10-01T18:00:00Z"}});expect(mock.sync.mock.calls[0][0].items.map((row:CloudbedsWorkItem)=>row.id)).toEqual(["A"]);expect(mock.profileRead).toHaveBeenCalledTimes(1);expect(mock.lifecycle.mock.calls.map(call=>call[1].type)).toEqual(["ACKNOWLEDGE","START_ACTION"]);expect(response.headers.get("Server-Timing")).toMatch(/work_cas;dur=.*requirement_refresh;dur=.*total;dur=/)});
 it("returns explicit retryable committed truth if Requirement confirmation fails after CAS",async()=>{mock.refreshFailure=true;const response=await post();expect(response.status).toBe(503);expect(await response.json()).toMatchObject({ok:false,committed:true,workRevision:11,workState:{status:"IN_PROGRESS"},error:expect.stringContaining("state saved")});expect(mock.work.A.status).toBe("IN_PROGRESS");mock.refreshFailure=false;expect((await post()).status).toBe(200);expect(mock.revision).toBe(11);expect(mock.save).toHaveBeenCalledTimes(1)});
 it("allows same-actor SUBMIT confirmation retry without duplicating the canonical transition",async()=>{mock.work.A={status:"SUBMITTED",evidence:[],updatedBy:"Synthetic Cleaner",updatedAt:"2026-10-01T18:00:00Z"};expect((await post("A","SUBMIT")).status).toBe(200);expect(mock.save).not.toHaveBeenCalled();expect(mock.work.A.updatedAt).toBe("2026-10-01T18:00:00Z")});
 it("does not claim another actor's submission as its own retry",async()=>{mock.work.A={status:"SUBMITTED",evidence:[],updatedBy:"Other Cleaner"};expect((await post("A","SUBMIT")).status).toBe(409);expect(mock.save).not.toHaveBeenCalled()});
 it("reports exhausted CAS conflicts without undoing independently saved work",async()=>{mock.alwaysConflict=true;mock.work.B={status:"IN_PROGRESS",evidence:[]};expect((await post()).status).toBe(409);expect(mock.save).toHaveBeenCalledTimes(3);expect(mock.work.B.status).toBe("IN_PROGRESS");expect(mock.work.A).toBeUndefined();expect(mock.sync).not.toHaveBeenCalled()});
 it("does not execute work if durable lifecycle clocks could not be recorded",async()=>{mock.lifecycleFailure=true;expect((await post()).status).toBe(503);expect(mock.save).not.toHaveBeenCalled()});
 it("one missing binding does not roll back another successful action",async()=>{mock.rows=mock.rows.filter(row=>row.id!=="REQ-A");expect((await Promise.all([post("A"),post("B")])).map(r=>r.status)).toEqual([409,200]);expect(mock.work.A).toBeUndefined();expect(mock.work.B.status).toBe("IN_PROGRESS")});
 it("requires authentication",async()=>{mock.user=null;expect((await post()).status).toBe(401);expect(mock.save).not.toHaveBeenCalled()});
 it("requires action permission",async()=>{mock.profile!.permissions=["OPERATIONS_VIEW"];expect((await post()).status).toBe(403);expect(mock.save).not.toHaveBeenCalled()});
 it("requires property access even with ALL permissions",async()=>{mock.profile!.properties=["OTHER"];expect((await post()).status).toBe(403);expect(mock.save).not.toHaveBeenCalled()});
 it.each(["STALE","UNAVAILABLE",undefined])("rejects %s source without work mutations",async freshness=>{mock.queue.sourceFreshness=freshness;expect((await post()).status).toBe(409);expect(mock.save).not.toHaveBeenCalled()});
 it("rejects incomplete Housekeeping source",async()=>{delete mock.queue.housekeepingAvailable;expect((await post()).status).toBe(409);expect(mock.save).not.toHaveBeenCalled()});
 it("rejects the wrong operating date",async()=>{expect((await post("A","START",{date:"2026-09-30"})).status).toBe(409);expect(mock.save).not.toHaveBeenCalled()});
 it("rejects a non-turnover record",async()=>{mock.queue.turnover[0].kind="RECONCILE";expect((await post()).status).toBe(404);expect(mock.save).not.toHaveBeenCalled()});
 it("retains the departure release hold",async()=>{mock.queue.turnover[0].workReleased=false;mock.queue.turnover[0].releaseState="LATE_CHECKOUT_HOLD";expect((await post()).status).toBe(409);expect(mock.save).not.toHaveBeenCalled()});
 it("retains physical room blocks",async()=>{mock.queue.turnover[0].roomBlocked=true;expect((await post()).status).toBe(409);expect(mock.save).not.toHaveBeenCalled()});
 it("retains wrong-bed discrepancy blocks",async()=>{mock.house.guestCases=[{status:"OPEN",blockedUnitIds:["synthetic-unit-A"]}];expect((await post()).status).toBe(409);expect(mock.save).not.toHaveBeenCalled()});
 it("rejects unresolved canonical provenance",async()=>{mock.rows[0].policy.creationIssue={code:"UNRESOLVED_CREATION_TIMESTAMP"} as any;expect((await post()).status).toBe(409);expect(mock.save).not.toHaveBeenCalled()});
 it("retains canonical lifecycle cancellation",async()=>{mock.controls["REQ-A"]={requirementId:"REQ-A",dependencyIds:[],updatedAt:"2026-10-01T18:00:00Z",statusOverride:"CANCELLED"};expect((await post()).status).toBe(409);expect(mock.save).not.toHaveBeenCalled()});
 it("uses effective transferred ownership for the assignment guard",async()=>{mock.profile!.permissions=["CLEANING_START"];mock.controls["REQ-A"]={requirementId:"REQ-A",dependencyIds:[],updatedAt:"2026-10-01T18:00:00Z",transfer:{previousPersonId:"cleaner-person",nextPersonId:"other-person",reason:"Handoff",transferredAt:"2026-10-01T18:00:00Z",transferredBy:"Lead",acceptedAt:"2026-10-01T18:00:00Z",acceptedBy:"Other"}};expect((await post()).status).toBe(403);expect(mock.save).not.toHaveBeenCalled()});
 it("requires START before SUBMIT",async()=>{expect((await post("A","SUBMIT")).status).toBe(409);expect(mock.save).not.toHaveBeenCalled()});
 it("keeps Cleaning SUBMIT separate from independent complete Front Desk verification",async()=>{
  expect((await post()).status).toBe(200);expect((await post("A","SUBMIT")).status).toBe(200);expect(mock.work.A.status).toBe("SUBMITTED");expect(mock.rows[0].status).toBe("WAITING_VERIFICATION");
  expect((await post("A","VERIFY",{acceptanceCriteria})).status).toBe(409);mock.user!.displayName="Synthetic Front Desk";
  expect((await post("A","VERIFY",{acceptanceCriteria:acceptanceCriteria.slice(0,-1)})).status).toBe(400);
  expect((await post("A","VERIFY",{acceptanceCriteria})).status).toBe(200);expect(mock.work.A.status).toBe("VERIFIED");expect(mock.work.A.acceptance?.criteria).toHaveLength(acceptanceCriteria.length);expect(mock.events).toHaveBeenCalledWith(expect.objectContaining({eventType:"TURNOVER_VERIFIED_READY"}));
 });
 it("selects the private standard from the queue and saves all 55 checks once",async()=>{
  Object.assign(mock.queue.turnover[0],{houseRoomId:"room-27",roomName:"27 - El Mezcal"});
  const ids=PRIVATE_ROOM_CRITERIA.map(check=>check.id);
  expect((await post()).status).toBe(200);
  expect((await post("A","SUBMIT")).status).toBe(200);
  expect((await post("A","VERIFY",{acceptanceCriteria:ids})).status).toBe(409);
  mock.user!.displayName="Synthetic Front Desk";
  const old=await post("A","VERIFY",{houseRoomId:"room-2",acceptanceStandard:TURNOVER_VERIFIED_READY_STANDARD,acceptanceCriteria});
  expect(old.status).toBe(400);
  expect((await old.json()).acceptanceStandard).toBe(PRIVATE_ROOM_STANDARD);
  const partial=ids.filter(id=>id!=="BATH_SHOWER_DRY");
  expect((await post("A","VERIFY",{acceptanceCriteria:[...partial,partial[0]]})).status).toBe(400);
  expect(mock.work.A.status).toBe("SUBMITTED");
  const saved=await post("A","VERIFY",{acceptanceCriteria:ids});
  expect(saved.status).toBe(200);
  expect(mock.work.A.acceptance).toMatchObject({standard:PRIVATE_ROOM_STANDARD,criteria:ids});
  expect(mock.events).toHaveBeenCalledWith(expect.objectContaining({eventType:"TURNOVER_VERIFIED_READY",payload:expect.objectContaining({acceptanceStandard:PRIVATE_ROOM_STANDARD,acceptanceCriteria:ids})}));
  expect((await post("A","VERIFY",{acceptanceCriteria:ids})).status).toBe(409);
 });
 it("Cleaning permission cannot release READY",async()=>{mock.work.A={status:"SUBMITTED",evidence:[],updatedBy:"Other"};mock.profile!.permissions=["CLEANING_START","CLEANING_SUBMIT"];expect((await post("A","VERIFY",{acceptanceCriteria})).status).toBe(403);expect(mock.save).not.toHaveBeenCalled()});
 it("keeps unresolved Maintenance defects blocking verification",async()=>{mock.work.A={status:"SUBMITTED",evidence:[],updatedBy:"Other"};mock.tools.maintenanceTickets=[{id:"synthetic-defect",sourceWorkId:"A",status:"OPEN",defectImpact:"BLOCKING"}];expect((await post("A","VERIFY",{acceptanceCriteria})).status).toBe(409);expect(mock.save).not.toHaveBeenCalled()});
});


describe('training actual authorized action route',()=>{
 function training(clock='13:00'){
  vi.setSystemTime(new Date('2026-12-01T'+clock+':00-06:00'));
  const target:CloudbedsWorkItem={...item('training'),houseRoomId:'room-2',mappingConfidence:'EXACT_LABEL' as const,roomOccupied:false,roomBlocked:false,readinessReason:'DEPARTURE' as const,releaseState:'RELEASED' as const};
  mock.queue={...mock.queue,property:{id:'8335835769864192',name:'Synthetic Apapacho'},date:'2026-12-01',asOf:new Date().toISOString(),turnover:[target],turnoverTraining:{propertyId:'8335835769864192',enabled:true,available:true,revision:0}};
  mock.rows=[requirement(target)];mock.house.operatingDate='2026-12-01';mock.today={sync:{scope:'canonical:8335835769864192:pms-today',revision:20}};
  return target;
 }
 const act=(target:CloudbedsWorkItem,action='VERIFY',extra={})=>post(target.id,action,{date:'2026-12-01',acceptanceCriteria:dormBedIds,...(action==='VERIFY'?{dorm:dormInput(target.houseRoomId!,'2026-12-01')}:{}),...extra});
 it.each(['current','changed','blocked','partial','missing vacancy','cancelled','wrong unit','manual hold'] as const)('checks the exact automatic room move after retained verification: %s',async scenario=>{
  const {row,target}=routineMoveFixture();training('15:00');
  const moveId='room-move:2026-12-01:SYNTHETIC:123-3>123-6';
  Object.assign(target,{id:'turnover-2026-12-01-123-3',roomMoveVacancyConfirmed:scenario!=='missing vacancy',roomMoveId:moveId,
   assignmentChangedAt:'2026-12-01T20:50:00Z',sourceObservedAt:mock.queue.asOf,requirementSourceRef:'turnover-2026-12-01-123-3:move:'+moveId});
  mock.queue.turnover=[target];mock.house.guestCases=[row];
  const req=requirement(target);req.status=scenario==='cancelled'?'CANCELLED':'VERIFIED';
  req.currentDemand={projectionOnly:true,storedStatus:req.status,unitId:scenario==='wrong unit'?'other':target.roomID!,sourceRef:req.sourceRef,physicalExecutionBlocked:scenario==='blocked',workStatus:'OPEN',reason:'Released bed after a move'};
  mock.rows=[req];if(scenario==='manual hold')mock.house.rooms['room-25']='SPECIAL_HOLD';
  const before=JSON.stringify(row);
  const response=await act(target,'VERIFY',{expectedSourceRef:scenario==='changed'?target.id:req.sourceRef,acceptanceCriteria:scenario==='partial'?dormBedIds.slice(1):dormBedIds});
  expect(response.status).toBe(scenario==='current'?200:scenario==='partial'?400:409);
  expect(mock.physicalCommit).toHaveBeenCalledTimes(scenario==='current'?1:0);
  expect(JSON.stringify(row)).toBe(before);
  if(scenario==='current')expect(mock.work[target.id].acceptance?.criteria).toHaveLength(28);
 });
 it('explains a second device save without rewriting an existing complete inspection',async()=>{
  const target=training();
  expect((await act(target)).status).toBe(200);
  const saved=JSON.stringify(mock.work);
  const repeat=await act(target);
  expect(repeat.status).toBe(409);expect(await repeat.json()).toMatchObject({alreadyInspected:true,refreshInspection:true});
  expect(mock.physicalCommit).toHaveBeenCalledTimes(1);expect(JSON.stringify(mock.work)).toBe(saved);
 });
 it('saves an inspection against the released room-move cycle directly from open work',async()=>{
  const target=training(),moveId='room-move:2026-12-01:synthetic:old>new';
  Object.assign(target,{readinessReason:'ROOM_MOVE',roomMoveId:moveId,roomMoveVacancyConfirmed:true,previousRoomIDs:[target.roomID],assignmentChangedAt:mock.queue.asOf,requirementSourceRef:`${target.id}:move:${moveId}`});
  mock.rows=[requirement(target)];
  expect((await act(target,'VERIFY',{acceptanceCriteria:dormBedIds.slice(1)})).status).toBe(400);
  expect((await act(target)).status).toBe(200);
  expect(mock.work[target.id].status).toBe('VERIFIED');
  expect(mock.work[target.id].acceptance?.criteria).toHaveLength(28);
  expect(mock.physicalCommit).toHaveBeenCalledTimes(1);
 });
 it.each(['confirmed','independent hold','partial checklist','different unit','unrelated terminal'] as const)('handles a reopened departure bed after an old automatic move: %s',async scenario=>{
  const {row,target}=routineMoveFixture();training('15:00');
  const day=mock.queue.date;Object.assign(target,{id:'turnover-'+day+'-123-3',readinessReason:'DEPARTURE',requirementSourceRef:undefined,sourceObservedAt:mock.queue.asOf,roomMoveId:undefined,assignmentChangedAt:undefined});
  mock.house.guestCases=[row];mock.queue.turnover=[target];
  const acceptedAt='2026-12-01T19:30:00Z';
  mock.work[target.id]={status:'OPEN',updatedAt:'2026-12-01T20:00:00Z',rejectionReason:'Verification invalidated automatically: House OS reports an unresolved physical-bed discrepancy.',evidence:[],acceptance:{standard:TURNOVER_VERIFIED_READY_STANDARD,verifiedAt:acceptedAt,verifiedBy:'Earlier verifier',criteria:acceptanceCriteria}};
  const req=requirement(target);req.status=scenario==='unrelated terminal'?'CANCELLED':'VERIFIED';req.currentDemand={projectionOnly:true,storedStatus:req.status,unitId:scenario==='different unit'?'other':target.roomID!,sourceRef:req.sourceRef,physicalExecutionBlocked:false,workStatus:'OPEN',reason:'Fresh released bed'};mock.rows=[req];
  if(scenario==='independent hold')mock.house.guestCases.push({id:'separate-hold',status:'OPEN',blockedUnitIds:[target.roomID]});
  const response=await act(target,'VERIFY',{acceptanceCriteria:scenario==='partial checklist'?dormBedIds.slice(1):dormBedIds});
  expect(response.status).toBe(scenario==='confirmed'?200:scenario==='partial checklist'?400:409);expect(mock.physicalCommit).toHaveBeenCalledTimes(scenario==='confirmed'?1:0);
  if(scenario==='confirmed')expect(mock.work[target.id].acceptance?.verifiedAt).not.toBe(acceptedAt);
 });
 it('saves a real direct OPEN inspection with all source/policy fences and no invented submission',async()=>{
  const target=training();mock.work['other']=normalizeCloudbedsWorkRecord({other:{status:'OPEN',evidence:['Preserved']}}).other;const originalOther=structuredClone(mock.work.other);
  const response=await act(target);expect(response.status).toBe(200);const body=await response.json();expect(body.workState.status).toBe('VERIFIED');expect(body.workState.verifier).toBe(mock.user!.displayName);
  expect(body.workState.acceptance.criteria).toHaveLength(28);expect(body.workState.updatedAt).toBe(new Date().toISOString());expect(mock.work.other).toEqual(originalOther);
  const writes=mock.physicalCommit.mock.calls[0][0];expect(writes.filter((w:any)=>w.assertOnly).map((w:any)=>[w.scope,w.expectedRevision])).toEqual([['house',10],['canonical:8335835769864192:pms-today',20],['tools',10],['requirement-lifecycle-v1',10],['turnover-training-apapacho-v1',0]]);
  expect(mock.save).not.toHaveBeenCalled();expect(mock.lifecycle).not.toHaveBeenCalled();expect(mock.events).toHaveBeenCalledTimes(1);expect(body.workState.evidence).toEqual([]);
 });
 it.each(['12:59','10:59'])('denies premature direct inspection at%s',async clock=>{const target=training(clock);expect((await act(target)).status).toBe(409);expect(mock.physicalCommit).not.toHaveBeenCalled();expect(mock.save).not.toHaveBeenCalled()});
 it.each(['occupied','late','hold','maintenance','permission','property','source','source-property','missing-property','disabled','missing-criteria'] as const)('preserves %s guard',async kind=>{
  const target=training();if(kind==='occupied')target.roomOccupied=true;if(kind==='late'){target.workReleased=false;target.releaseState='LATE_CHECKOUT_HOLD'}
  if(kind==='hold')mock.house.roomControls={'room-2':{status:'SPECIAL_HOLD'}};
  if(kind==='maintenance')mock.tools.maintenanceTickets=[{sourceWorkId:target.id,defectImpact:'BLOCKING',status:'OPEN'}];
  if(kind==='permission')mock.profile!.permissions=['FRONT_DESK_VIEW'];if(kind==='property')mock.profile!.properties=['another'];if(kind==='source')mock.today=null;if(kind==='source-property')mock.queue.property={id:'wrong-property',name:'Wrong source'};if(kind==='missing-property')delete mock.queue.property;if(kind==='disabled')mock.queue.turnoverTraining!.enabled=false;
  const response=await act(target,'VERIFY',kind==='missing-criteria'?{acceptanceCriteria:dormBedIds.slice(1)}:{});expect(response.status).toBe(kind==='permission'||kind==='property'?403:kind==='missing-criteria'?400:409);expect(mock.save).not.toHaveBeenCalled();expect(mock.physicalCommit).not.toHaveBeenCalled();
 });
 it('records failed inspection and does not auto-verify or submit on the next clock',async()=>{const target=training();expect((await act(target,'REJECT',{reason:'Surface still dirty'})).status).toBe(200);expect(mock.work[target.id]).toMatchObject({status:'REJECTED',rejectionReason:'Surface still dirty',verifier:mock.user!.displayName});expect(mock.work[target.id].acceptance).toBeUndefined();expect(mock.physicalCommit).toHaveBeenCalledTimes(1)});
 it.each(['conflict','unknown'] as const)('does not replay a%s physical transaction',async kind=>{const target=training();mock.physicalConflict=kind==='conflict';mock.physicalUncertain=kind==='unknown';expect((await act(target)).status).toBe(kind==='conflict'?409:503);expect(mock.physicalCommit).toHaveBeenCalledTimes(1);expect(mock.work[target.id]).toBeUndefined()});
});

it('ordinary verification loads only physical House and executable Tools fields, retaining the full work/lifecycle before-images and audit',async()=>{
 mock.work.A={status:'SUBMITTED',evidence:[],updatedBy:'Other inspector'};mock.house.auditTrail=Array.from({length:35},(_,i)=>({id:'retained-'+i,detail:'x'.repeat(400000)}));mock.house.payments=[{id:'unchanged-private-financial'}];mock.tools.calendarEvents=[{id:'unrelated',detail:'x'.repeat(400000)}];
 const before=JSON.stringify(mock.house);expect((await post('A','VERIFY',{acceptanceCriteria})).status).toBe(200);
 expect(mock.fields.mock.calls).toEqual([['house',['operatingDate','guestCases','tasks','rooms','roomControls']],['tools',['people','maintenanceTickets','standards','checklists','scheduleAssignments']]]);
 expect(mock.fullRead.mock.calls.flat()).not.toContain('house');expect(mock.fullRead.mock.calls.flat()).not.toContain('tools');expect(mock.batch).toHaveBeenCalledWith(['housekeeping-'+date,'requirement-lifecycle-v1']);
 const supplied=mock.projectionRead.mock.calls[0][0];expect(supplied.runtime).not.toHaveProperty('auditTrail');expect(supplied.runtime).not.toHaveProperty('payments');expect(supplied.tools).not.toHaveProperty('calendarEvents');expect(Buffer.byteLength(JSON.stringify(supplied.runtime))).toBeLessThan(2000);
 expect(JSON.stringify(mock.house)).toBe(before);expect(mock.events).toHaveBeenCalledWith(expect.objectContaining({eventType:'TURNOVER_VERIFIED_READY',actor:'Synthetic Cleaner',payload:expect.objectContaining({acceptanceCriteria})}));
});
