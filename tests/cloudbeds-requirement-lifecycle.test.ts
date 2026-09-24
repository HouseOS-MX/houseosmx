import {beforeEach,describe,expect,it,vi} from "vitest";
import type {Requirement} from "@/domain/requirement";
import {planCloudbedsRequirementLifecycle} from "@/domain/cloudbeds-requirement-lifecycle";

const at="2026-09-24T20:00:00.000Z",date="2026-09-24";
const requirement=(sourceRef:string,patch:Partial<Requirement>={}):Requirement=>({id:`REQ-${sourceRef}`,key:`property:CLOUDBEDS:${sourceRef}:ROOM:room-1:unbound`,propertyId:"8335835769864192",source:"CLOUDBEDS",sourceRef,subjectType:"ROOM",subjectId:"room-1",observation:"Synthetic",requiredOutcome:"Resolve",priority:"HIGH",status:"OPEN",ownerFunction:"Cleaning",policy:{source:"SOURCE_TRUTH",evidencePolicy:[],verificationPolicy:"SOURCE",independentVerification:false,deadlinePolicy:"SOURCE",escalationPolicy:[]},evidenceIds:[],createdAt:"2026-09-01T00:00:00.000Z",updatedAt:"2026-09-01T00:00:00.000Z",...patch});
const evidence=(current:string[]=[],patch:Partial<Parameters<typeof planCloudbedsRequirementLifecycle>[1]>={})=>({source:"CLOUDBEDS_PMS" as const,freshness:"LIVE" as const,authoritative:true,complete:true,serviceDate:date,operatingDate:date,refreshedAt:at,currentSourceRefs:new Set(current),...patch});

describe("Cloudbeds Requirement lifecycle plan",()=>{
 it("retains a current source candidate regardless of age",()=>{const row=requirement("turnover-2026-09-01-unit");expect(planCloudbedsRequirementLifecycle([row],evidence([row.sourceRef]))).toMatchObject({safe:true,proposedClosures:[],retainedOpen:[{id:row.id}]})});
 it("terminalizes an absent operational source after a complete authoritative refresh",()=>{const row=requirement("turnover-2026-09-01-unit");expect(planCloudbedsRequirementLifecycle([row],evidence()).proposedClosures.map(x=>x.id)).toEqual([row.id])});
 it.each([
  ["failed/unavailable",{freshness:"UNAVAILABLE" as const,authoritative:false}],
  ["partial",{complete:false}],
  ["stale retained snapshot",{freshness:"STALE" as const,authoritative:false}],
  ["wrong service date",{serviceDate:"2026-09-23"}],
 ])("does not close on %s source evidence",(_,patch)=>{const row=requirement("turnover-2026-09-01-unit"),plan=planCloudbedsRequirementLifecycle([row],evidence([] ,patch));expect(plan.safe).toBe(false);expect(plan.proposedClosures).toEqual([]);expect(plan.blocked.map(x=>x.id)).toEqual([row.id])});
 it("closes historical turnover while preserving current turnover",()=>{const old=requirement("turnover-2026-09-01-old"),current=requirement("turnover-2026-09-24-current");const plan=planCloudbedsRequirementLifecycle([old,current],evidence([current.sourceRef]));expect(plan.proposedClosures.map(x=>x.id)).toEqual([old.id]);expect(plan.retainedOpen.map(x=>x.id)).toEqual([current.id])});
 it("does not touch current explicit no-show or consequence-verification Requirements",()=>{const noShow=requirement("FD-AUTO-NOSHOW-1",{source:"GUEST",subjectType:"GUEST_CASE"}),waiting=requirement("FD-AUTO-LATE-1",{source:"GUEST",subjectType:"GUEST_CASE",status:"WAITING_VERIFICATION"});const plan=planCloudbedsRequirementLifecycle([noShow,waiting],evidence());expect(plan.activeCloudbeds).toBe(0);expect(plan.proposedClosures).toEqual([])});
 it("excludes capacity and stayover candidate classes",()=>{const rows=[requirement("capacity:property:2026-09-24:1"),requirement("stayover:R1:U1:2026-09-24")];const plan=planCloudbedsRequirementLifecycle(rows,evidence());expect(plan.eligibleOperational).toBe(0);expect(plan.excludedOtherCloudbeds).toHaveLength(2)});
 it("ignores already terminal history and treats a future dated obligation separately",()=>{const closed=requirement("turnover-2026-09-01-unit",{status:"VERIFIED",satisfiedAt:at}),future=requirement("turnover-2026-09-25-unit");const plan=planCloudbedsRequirementLifecycle([closed,future],evidence([future.sourceRef],{serviceDate:"2026-09-25",operatingDate:"2026-09-25"}));expect(plan.proposedClosures).toEqual([]);expect(plan.retainedOpen.map(x=>x.id)).toEqual([future.id])});
});

const state=vi.hoisted(()=>({rows:[] as Requirement[],queue:{} as any,terminalized:[] as Requirement[],events:[] as any[]}));
vi.mock("@/server/cloudbeds-operations",()=>({getCloudbedsOperationsQueue:async()=>state.queue}));
vi.mock("@/server/house-store",()=>({getSharedDocument:async(scope:string)=>scope==="house"?{state:{operatingDate:"2026-09-24"}}:null,saveSharedDocument:async()=>({ok:true,document:{revision:1}})}));
vi.mock("@/server/binding-store",()=>({listAllRequirements:async()=>state.rows,terminalizeRequirements:async(rows:Requirement[],input:any)=>{state.terminalized=rows.map(row=>({...row,status:"VERIFIED",verification:{result:"VERIFIED",verifiedAt:input.closedAt,verifiedBy:input.verifiedBy,reason:input.reason},satisfiedAt:input.closedAt}));state.rows=state.rows.map(row=>state.terminalized.find(x=>x.id===row.id)||row);return state.terminalized},appendOperationalEvents:async(events:any[])=>{state.events.push(...events);return events}}));
import {reconcileCloudbedsRequirementLifecycle} from "@/server/cloudbeds-requirement-lifecycle";

describe("Cloudbeds Requirement lifecycle persistence",()=>{
 beforeEach(()=>{state.rows=[requirement("turnover-2026-09-01-old"),requirement("turnover-2026-09-24-current")];state.queue={ok:true,date,asOf:at,sourceFreshness:"LIVE",housekeepingAvailable:true,counts:{turnoverItems:1,arrivalReadinessItems:0,sameDayTurnarounds:0,unassignedDepartures:0,unassignedArrivals:0},turnover:[{id:"turnover-2026-09-24-current",kind:"TURNOVER",reservationID:"R",guestName:"Guest",roomID:"U",roomName:"Bed",units:1,priority:"STANDARD",ownerFunction:"Cleaning",dueAt:"Today",outcome:"Ready",evidence:"Cloudbeds"}],arrivalReadiness:[]};state.terminalized=[];state.events=[]});
 it("dry-runs without writing",async()=>{const result=await reconcileCloudbedsRequirementLifecycle("DRY_RUN");expect(result.plan.proposedClosures).toHaveLength(1);expect(state.terminalized).toEqual([]);expect(state.events).toEqual([])});
 it("persists closure evidence, history and is idempotent",async()=>{const first=await reconcileCloudbedsRequirementLifecycle("APPLY");expect(first.applied).toBe(1);expect(state.terminalized[0]).toMatchObject({status:"VERIFIED",verification:{result:"VERIFIED",verifiedBy:expect.stringContaining("Cloudbeds requirement lifecycle"),reason:expect.stringContaining("SOURCE_CONDITION_RESOLVED")}});expect(state.events).toHaveLength(1);expect(state.events[0].payload).toMatchObject({reason:"SOURCE_CONDITION_RESOLVED",sourceRef:"turnover-2026-09-01-old",hardDeleted:false});state.rows=state.rows.filter(row=>row.status!=="VERIFIED");const second=await reconcileCloudbedsRequirementLifecycle("APPLY");expect(second.applied).toBe(0);expect(state.events).toHaveLength(1)});
});
