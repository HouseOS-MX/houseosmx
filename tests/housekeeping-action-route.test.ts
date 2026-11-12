import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import type {AccessProfile} from "@/config/access/permissions";
import type {Requirement} from "@/domain/requirement";
import type {RequirementLifecycleControl} from "@/domain/requirement-lifecycle";
import {cloudbedsRequirementSourceRef,type CloudbedsWorkItem,type CloudbedsWorkQueue,type CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {TURNOVER_ACCEPTANCE_CRITERIA} from "@/domain/turnover-acceptance";
import {activeRequirement} from "@/domain/requirement";
import {applyRequirementLifecycle} from "@/domain/requirement-lifecycle";

const mock=vi.hoisted(()=>({
 user:{id:"synthetic-cleaner",displayName:"Synthetic Cleaner",userCode:"98"} as {id:string;displayName:string;userCode:string}|null,
 profile:null as AccessProfile|null,queue:{} as CloudbedsWorkQueue,rows:[] as Requirement[],controls:{} as Record<string,RequirementLifecycleControl>,
 work:{} as Record<string,CloudbedsWorkState>,revision:10,house:{guestCases:[]} as any,tools:{people:[],maintenanceTickets:[]} as any,
 save:vi.fn(),sync:vi.fn(),events:vi.fn(),lifecycle:vi.fn(),profileRead:vi.fn(),projectionRead:vi.fn(),projectionIncomplete:false,conflicts:0,alwaysConflict:false,refreshFailure:false,lifecycleFailure:false,
 prelaunch:false,modeFailure:false,
}));
vi.mock('@/server/operating-mode',()=>({readOperatingMode:async()=>{if(mock.modeFailure)throw Error('Mode unavailable');return{prelaunchCalendarAdmission:mock.prelaunch}}}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"synthetic-session"})})}));
vi.mock("@/server/access-control",()=>({resolvedAccessProfileForUser:async()=>{mock.profileRead();return mock.profile},permissionDenied:(permission:string)=>Response.json({error:`Permission required: ${permission}.`},{status:403})}));
vi.mock("@/server/house-store",()=>({
 sessionUser:async()=>mock.user,
 getSharedDocument:async(scope:string)=>({scope,revision:mock.revision,state:structuredClone(scope==="house"?mock.house:scope==="tools"?mock.tools:mock.work)}),
 getSharedDocumentsRaw:async(scopes:string[])=>new Map(scopes.map(scope=>[scope,{scope,revision:mock.revision,state:structuredClone(scope==="tools"?mock.tools:scope==="requirement-lifecycle-v1"?{controls:mock.controls}:mock.work)}])),
 saveSharedDocument:async(scope:string,state:Record<string,CloudbedsWorkState>,revision:number)=>{
  mock.save(scope,state,revision);await Promise.resolve();
  if(mock.alwaysConflict||revision!==mock.revision){mock.conflicts++;return{ok:false,current:{scope,state:structuredClone(mock.work),revision:mock.revision}}}
  mock.work=structuredClone(state);mock.revision++;return{ok:true,document:{scope,state:structuredClone(state),revision:mock.revision}};
 },
}));
vi.mock("@/server/cloudbeds-operations",()=>({getCloudbedsOperationsContext:async()=>({queue:mock.queue,today:null})}));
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
 mock.rows=mock.queue.turnover.map(requirement);mock.controls={};mock.work={};mock.revision=10;mock.house={operatingDate:date,guestCases:[]};mock.tools={people:[{id:"cleaner-person",userCode:"98"}],maintenanceTickets:[]};mock.conflicts=0;mock.alwaysConflict=false;mock.refreshFailure=false;mock.lifecycleFailure=false;mock.projectionIncomplete=false;mock.prelaunch=false;mock.modeFailure=false;
});
afterEach(()=>vi.useRealTimers());

describe("canonical Housekeeping action route and CAS",()=>{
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
 it("Cleaning permission cannot release READY",async()=>{mock.work.A={status:"SUBMITTED",evidence:[],updatedBy:"Other"};mock.profile!.permissions=["CLEANING_START","CLEANING_SUBMIT"];expect((await post("A","VERIFY",{acceptanceCriteria})).status).toBe(403);expect(mock.save).not.toHaveBeenCalled()});
 it("keeps unresolved Maintenance defects blocking verification",async()=>{mock.work.A={status:"SUBMITTED",evidence:[],updatedBy:"Other"};mock.tools.maintenanceTickets=[{id:"synthetic-defect",sourceWorkId:"A",status:"OPEN",defectImpact:"BLOCKING"}];expect((await post("A","VERIFY",{acceptanceCriteria})).status).toBe(409);expect(mock.save).not.toHaveBeenCalled()});
});
