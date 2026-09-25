import {beforeEach,describe,expect,it,vi} from "vitest";
import type {Requirement} from "@/domain/requirement";
import type {CloudbedsWorkItem,CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {housekeepingTurnoverDisposition,planHousekeepingRebuild} from "@/domain/housekeeping-rebuild";

const date="2026-09-24",at="2026-09-24T15:00:00.000Z";
const evidence=(patch:Partial<Parameters<typeof planHousekeepingRebuild>[0]["evidence"]>={})=>({source:"CLOUDBEDS_PMS" as const,freshness:"LIVE" as const,authoritative:true,complete:true,serviceDate:date,operatingDate:date,refreshedAt:at,...patch});
const item=(id:string,patch:Partial<CloudbedsWorkItem>={}):CloudbedsWorkItem=>({id,kind:"TURNOVER",reservationID:`RES-${id}`,guestName:"Test Guest",roomID:`UNIT-${id}`,roomName:`Bed ${id}`,units:1,priority:"STANDARD",ownerFunction:"Cleaning",dueAt:"Today",outcome:"Ready and independently verified",evidence:"Cloudbeds checkout",readinessReason:"DEPARTURE",houseRoomId:`ROOM-${id}`,housekeepingCondition:"dirty",workReleased:true,roomOccupied:false,sourceObservedAt:at,...patch});
const requirement=(sourceRef:string,patch:Partial<Requirement>={}):Requirement=>({id:`REQ-${sourceRef}`,key:`property:CLOUDBEDS:${sourceRef}:ROOM:room:unbound`,propertyId:"8335835769864192",source:"CLOUDBEDS",sourceRef,subjectType:"ROOM",subjectId:"room",observation:"TURNOVER",requiredOutcome:"Ready",priority:"NORMAL",status:"OPEN",ownerFunction:"Cleaning",policy:{source:"SOURCE_TRUTH",evidencePolicy:[],verificationPolicy:"HOUSE_OS_VERIFICATION",independentVerification:false,deadlinePolicy:"SOURCE",escalationPolicy:[]},evidenceIds:[],createdAt:at,updatedAt:at,...patch});
const plan=(requirements:Requirement[],turnover:CloudbedsWorkItem[],workState:Record<string,CloudbedsWorkState>={},patch:Partial<Parameters<typeof planHousekeepingRebuild>[0]>={})=>planHousekeepingRebuild({requirements,turnover,workState,evidence:evidence(),unitsEvaluated:10,blockedUnitIds:new Set<string>(),...patch});

describe("Housekeeping current-state rebuild",()=>{
 it("keeps a current confirmed-checkout Cleaning obligation",()=>{const work=item("turnover-CURRENT"),row=requirement(work.id);const result=plan([row],[work]);expect(result.keep.map(x=>x.id)).toEqual([row.id]);expect(result.retire).toEqual([]);expect(result.create).toEqual([])});
 it("creates a missing obligation for a confirmed checkout released to Cleaning",()=>{const work=item("turnover-MISSING");expect(plan([], [work]).create.map(x=>x.id)).toEqual([work.id])});
 it("does not create a false turnover for a continuing stay or extension",()=>{const work=item("turnover-EXTENSION",{workReleased:false,releaseState:"LATE_CHECKOUT_HOLD"});expect(housekeepingTurnoverDisposition(work).kind).toBe("RESOLVED");expect(plan([], [work]).create).toEqual([])});
 it("retires a stale active obligation absent from the complete current population",()=>{const row=requirement("turnover-old");expect(plan([row],[]).retire.map(x=>x.id)).toEqual([row.id])});
 it("retires an independently verified turnover",()=>{const work=item("turnover-VERIFIED"),row=requirement(work.id);const result=plan([row],[work],{[work.id]:{status:"VERIFIED",evidence:[],updatedAt:at,verifier:"GM"}});expect(result.retire.map(x=>x.id)).toEqual([row.id]);expect(result.create).toEqual([])});
 it("keeps occupancy contradictions INCOMPLETE without creating or retiring",()=>{const work=item("turnover-CONFLICT",{roomOccupied:true}),row=requirement(work.id);const result=plan([row],[work]);expect(result.ambiguous[0].reason).toContain("INCOMPLETE");expect(result.retire).toEqual([]);expect(result.create).toEqual([])});
 it("does not infer readiness from a room move alone",()=>{const work=item("turnover-MOVE",{readinessReason:"ROOM_MOVE",housekeepingCondition:"clean",assignmentChangedAt:at});const result=plan([], [work]);expect(result.ambiguous[0].reason).toContain("INCOMPLETE");expect(result.create).toEqual([])});
 it("allows an explicit dirty room move to become current work",()=>{const work=item("turnover-MOVE-DIRTY",{readinessReason:"ROOM_MOVE",housekeepingCondition:"dirty"});expect(plan([], [work]).create).toHaveLength(1)});
 it("preserves inventory blocks as an independent axis",()=>{const result=plan([],[],{}, {blockedUnitIds:new Set(["U1","U2"])});expect(result.blockedUnitsPreserved).toBe(2);expect(result.retire).toEqual([])});
 it("supersedes only exact duplicate canonical keys and keeps the earliest record",()=>{const a=requirement("turnover-dupe",{id:"A"}),b=requirement("turnover-dupe",{id:"B",createdAt:"2026-09-24T16:00:00.000Z"}),work=item("turnover-dupe");const result=plan([a,b],[work]);expect(result.keep.map(x=>x.id)).toEqual(["A"]);expect(result.duplicates.map(x=>x.id)).toEqual(["B"]);expect(result.ambiguous).toEqual([])});
 it("leaves distinct canonical keys for one turnover ambiguous",()=>{const a=requirement("turnover-dupe",{id:"A"}),b=requirement("turnover-dupe",{id:"B",key:"different-standard-key"}),work=item("turnover-dupe");const result=plan([a,b],[work]);expect(result.ambiguous[0].requirementIds).toEqual(["A","B"]);expect(result.keep).toEqual([]);expect(result.retire).toEqual([]);expect(result.duplicates).toEqual([])});
 it.each([
  ["stale",{freshness:"STALE" as const,authoritative:false}],
  ["partial",{complete:false}],
  ["unavailable",{freshness:"UNAVAILABLE" as const,authoritative:false}],
  ["wrong service date",{serviceDate:"2026-09-23"}],
 ])("blocks all mutations on %s source evidence",(_,sourcePatch)=>{const row=requirement("old"),work=item("turnover-new"),result=plan([row],[work],{}, {evidence:evidence(sourcePatch)});expect(result.safe).toBe(false);expect(result.retire).toEqual([]);expect(result.create).toEqual([])});
 it("is idempotent after the exact first plan is applied",()=>{const old=requirement("turnover-old"),work=item("turnover-new"),first=plan([old],[work]);expect(first.retire).toHaveLength(1);expect(first.create).toHaveLength(1);const closed={...old,status:"VERIFIED" as const,satisfiedAt:at},created=requirement(work.id);const second=plan([closed,created],[work]);expect(second.retire).toEqual([]);expect(second.create).toEqual([]);expect(second.keep.map(x=>x.id)).toEqual([created.id])});
 it("never includes non-Cleaning or non-turnover Requirements in mutation sets",()=>{const unrelated=requirement("stayover:one",{ownerFunction:"Front Desk"});const result=plan([unrelated],[]);expect(result.retire).toEqual([]);expect(result.excludedRequirements.map(x=>x.id)).toEqual([unrelated.id])});
});

const persistence=vi.hoisted(()=>({rows:[] as Requirement[],queue:{} as any,today:{} as any,events:[] as any[],terminalized:0,created:0}));
vi.mock("@/server/cloudbeds-operations",()=>({getCloudbedsOperationsQueue:async()=>persistence.queue}));
vi.mock("@/server/cloudbeds-sync",()=>({getCanonicalCloudbedsToday:async()=>persistence.today}));
vi.mock("@/server/house-store",()=>({getSharedDocument:async(scope:string)=>scope==="house"?{state:{operatingDate:"2026-09-24",guestCases:[]}}:scope==="tools"?{state:{}}:scope==="housekeeping-2026-09-24"?{state:{}}:null}));
vi.mock("@/server/binding-store",()=>({
 listAllRequirements:async()=>persistence.rows.filter(row=>!["VERIFIED","SUPERSEDED","CANCELLED"].includes(row.status)),
 terminalizeRequirements:async(rows:Requirement[],input:any)=>{persistence.terminalized+=rows.length;const ids=new Set(rows.map(row=>row.id));persistence.rows=persistence.rows.map(row=>ids.has(row.id)?{...row,status:"VERIFIED",satisfiedAt:input.closedAt,verification:{result:"VERIFIED",verifiedAt:input.closedAt,verifiedBy:input.verifiedBy,reason:input.reason}} as Requirement:row);return persistence.rows.filter(row=>ids.has(row.id))},
 supersedeRequirements:async()=>[],
 appendOperationalEvents:async(events:any[])=>{persistence.events.push(...events);return events},
}));
vi.mock("@/server/requirement-engine",()=>({syncCloudbedsHousekeepingCandidates:async(input:any)=>input.items.map((work:CloudbedsWorkItem)=>{const row=requirement(work.id);persistence.rows.push(row);persistence.created++;return row})}));
import {rebuildCurrentHousekeepingState} from "@/server/housekeeping-rebuild";

describe("Housekeeping rebuild persistence",()=>{
 beforeEach(()=>{const work=item("turnover-new");persistence.rows=[requirement("turnover-old")];persistence.queue={ok:true,date,asOf:at,sourceFreshness:"LIVE",housekeepingAvailable:true,counts:{turnoverItems:1,arrivalReadinessItems:0,sameDayTurnarounds:0,unassignedDepartures:0,unassignedArrivals:0},turnover:[work],arrivalReadiness:[]};persistence.today={data:{date,counts:{housekeepingAvailable:true},housekeeping:[{roomID:work.roomID,roomBlocked:false}],inHouse:[]}};persistence.events=[];persistence.terminalized=0;persistence.created=0});
 it("dry-runs without changing Requirements or audit history",async()=>{const result=await rebuildCurrentHousekeepingState("DRY_RUN");expect(result.plan).toMatchObject({safe:true,retire:[{id:"REQ-turnover-old"}],create:[{id:"turnover-new"}]});expect(persistence.terminalized).toBe(0);expect(persistence.created).toBe(0);expect(persistence.events).toEqual([])});
 it("applies once, preserves terminal history and makes zero changes on the second run",async()=>{const first=await rebuildCurrentHousekeepingState("APPLY","Owner · accepted rebuild");expect(first.applied).toEqual({retired:1,created:1,superseded:0});expect(persistence.rows.find(row=>row.id==="REQ-turnover-old")).toMatchObject({status:"VERIFIED",verification:{reason:expect.stringContaining("HOUSEKEEPING_REBUILD_SOURCE_RESOLVED")}});expect(persistence.events).toHaveLength(1);expect(persistence.events[0].payload).toMatchObject({hardDeleted:false,reason:"HOUSEKEEPING_REBUILD_SOURCE_RESOLVED"});const second=await rebuildCurrentHousekeepingState("APPLY","Owner · accepted rebuild");expect(second.applied).toEqual({retired:0,created:0,superseded:0});expect(persistence.terminalized).toBe(1);expect(persistence.created).toBe(1);expect(persistence.events).toHaveLength(1)});
});
