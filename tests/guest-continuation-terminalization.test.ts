import {beforeEach,describe,expect,it,vi} from "vitest";
import type {Requirement} from "@/domain/requirement";
import type {RequirementLifecycleControl} from "@/domain/requirement-lifecycle";
import type {GuestCase} from "@/domain/types";
import {CONTINUATION_CONFIRMED,planGuestContinuationTerminalization} from "@/domain/guest-continuation-terminalization";

const at="2026-09-25T15:00:00.000Z",date="2026-09-25",reservationID="RES-EXACT";
const sourceRef=(reservation=reservationID,unit="UNIT-1")=>`FD-AUTO-LATE-2026-09-23-${reservation}:${unit}`;
const requirement=(reservation=reservationID,patch:Partial<Requirement>={}):Requirement=>({id:`REQ-${reservation}-${patch.subjectId||"1"}`,key:`property:GUEST:${sourceRef(reservation)}:GUEST_CASE:${sourceRef(reservation)}:std-frontdesk-late-checkout`,propertyId:"8335835769864192",source:"GUEST",sourceRef:sourceRef(reservation),subjectType:"GUEST_CASE",subjectId:sourceRef(reservation),guestCaseId:sourceRef(reservation),observation:"Late checkout",requiredOutcome:"Resolve source condition",priority:"HIGH",status:"WAITING_VERIFICATION",ownerFunction:"Front Desk",policy:{source:"PUBLISHED_STANDARD",standardId:"std-frontdesk-late-checkout",standardVersion:2,evidencePolicy:["INSPECTION"],verificationPolicy:"FUNCTIONAL_LEAD",independentVerification:false,deadlinePolicy:"FIXED_OFFSET",escalationPolicy:[]},evidenceIds:[],createdAt:"2026-09-23T17:00:00.000Z",updatedAt:"2026-09-23T18:00:00.000Z",...patch});
const guestCase=(reservation=reservationID,patch:Partial<GuestCase>={}):GuestCase=>({id:sourceRef(reservation),time:"2026-09-23T17:00:00.000Z",guest:"Same Name",category:"Late checkout",severity:"medium",detail:"Source condition",guestOwner:"Reception",opsOwner:"Reception",status:"RESOLVED",reservationID:reservation,followUpStatus:"COMPLETED",guestOutcome:"UNKNOWN",...patch});
const stay=(reservation=reservationID,status="checked_in")=>({reservationID:reservation,guestName:"Same Name",status,checkIn:"2026-09-20",checkOut:"2026-09-28"});
const evidence=(patch:Record<string,unknown>={})=>({freshness:"LIVE" as const,authoritative:true,complete:true,serviceDate:date,operatingDate:date,refreshedAt:at,...patch});
const plan=(requirements=[requirement()],guestCases=[guestCase()],currentInHouse=[stay()],lifecycleControls:Record<string,RequirementLifecycleControl>={},sourcePatch:Record<string,unknown>={})=>planGuestContinuationTerminalization({requirements,guestCases,currentInHouse,lifecycleControls,evidence:evidence(sourcePatch)});

describe("Guest continuation terminalization planning",()=>{
 it("terminalizes exact current checked-in reservation continuity",()=>{const result=plan();expect(result.safe).toBe(true);expect(result.proposedClosures).toMatchObject([{reservationID,reason:CONTINUATION_CONFIRMED}])});
 it("does not match a different reservation",()=>{const result=plan([requirement()],[guestCase()],[stay("OTHER")]);expect(result.proposedClosures).toEqual([]);expect(result.blocked[0].reason).toContain("exact reservation")});
 it("does not use the same guest name as identity",()=>{const result=plan([requirement()],[guestCase()],[stay("OTHER")]);expect(result.reviewedCandidates).toEqual([])});
 it.each(["checked_out","canceled"])("does not close a %s reservation",status=>{const result=plan([requirement()],[guestCase()],[stay(reservationID,status)]);expect(result.proposedClosures).toEqual([])});
 it("keeps a case active when source truth is ambiguous",()=>{const result=plan([requirement()],[guestCase()],[],{}, {complete:false});expect(result.safe).toBe(false);expect(result.proposedClosures).toEqual([])});
 it.each([
  {label:"evidence",row:requirement(reservationID,{evidenceIds:["E-1"]})},
  {label:"assignment",row:requirement(reservationID,{assignedPersonId:"P-1"})},
  {label:"related Requirement",row:requirement(reservationID,{relatedRequirementIds:["REQ-2"]})},
  {label:"operator action",row:requirement(),controlPatch:{firstActionAt:at,firstActionBy:"Owner"}},
  {label:"blocked unit",row:requirement(),casePatch:{blockedUnitIds:["UNIT-1"]}},
 ])("blocks continuation when independent $label history remains",({row,controlPatch={},casePatch={}})=>{const control=Object.keys(controlPatch).length?{requirementId:row.id,dependencyIds:[],updatedAt:at,...controlPatch} as RequirementLifecycleControl:undefined;const result=plan([row],[guestCase(reservationID,casePatch as Partial<GuestCase>)],[stay()],control?{[row.id]:control}:{});expect(result.proposedClosures).toEqual([]);expect(result.blocked).toHaveLength(1)});
 it("fails closed when a fresh run broadens beyond the reviewed two",()=>{const ids=["RES-1","RES-2","RES-3"],rows=ids.map((id,index)=>requirement(id,{id:`REQ-${index}`})),cases=ids.map(id=>guestCase(id)),stays=ids.map(id=>stay(id));const result=plan(rows,cases,stays);expect(result.safe).toBe(false);expect(result.reviewedCandidates).toHaveLength(3);expect(result.proposedClosures).toEqual([]);expect(result.reason).toContain("reviewed maximum")});
 it("does not touch no-show, room-move, completeness or unrelated Requirements",()=>{const unrelated=[requirement("NOSHOW",{sourceRef:"FD-AUTO-NOSHOW-NOSHOW",subjectId:"FD-AUTO-NOSHOW-NOSHOW",guestCaseId:"FD-AUTO-NOSHOW-NOSHOW"}),requirement("MOVE",{sourceRef:"FD-AUTO-MOVE-MOVE",subjectId:"FD-AUTO-MOVE-MOVE",guestCaseId:"FD-AUTO-MOVE-MOVE"}),requirement("DATA",{source:"SYSTEM",sourceRef:"guest-data-completeness:2026-09-25",subjectType:"HOUSE",subjectId:"guest-data-completeness:2026-09-25",guestCaseId:undefined})];const result=plan(unrelated,[],[]);expect(result.activeLateCheckout).toBe(0);expect(result.excludedActive).toHaveLength(3)});
});

const state=vi.hoisted(()=>({rows:[] as Requirement[],events:[] as any[],house:{} as any,terminalized:[] as Requirement[]}));
vi.mock("@/server/cloudbeds-sync",()=>({getCanonicalCloudbedsToday:async()=>({data:{ok:true,source:"cloudbeds",date,asOf:at,inHouse:[stay()],arrivals:[],departures:[],rooms:[],housekeeping:[],counts:{}},sync:{freshness:"LIVE",syncedAt:at}})}));
vi.mock("@/server/house-store",()=>({getSharedDocument:async()=>({state:state.house})}));
vi.mock("@/server/requirement-lifecycle-store",()=>({listRequirementLifecycleControls:async()=>({})}));
vi.mock("@/server/binding-store",()=>({listAllRequirements:async()=>state.rows,terminalizeRequirements:async(rows:Requirement[],input:any)=>{state.terminalized=rows.map(row=>({...row,status:"VERIFIED",updatedAt:input.closedAt,satisfiedAt:input.closedAt,verification:{result:"VERIFIED",verifiedAt:input.closedAt,verifiedBy:input.verifiedBy,reason:input.reason}}));state.rows=state.rows.map(row=>state.terminalized.find(next=>next.id===row.id)||row);return state.terminalized},appendOperationalEvents:async(events:any[])=>{state.events.push(...events);return events}}));
import {reconcileGuestContinuationTerminalization} from "@/server/guest-continuation-terminalization";

describe("Guest continuation terminalization persistence",()=>{
 beforeEach(()=>{state.rows=[requirement()];state.house={operatingDate:date,guestCases:[guestCase()]};state.events=[];state.terminalized=[]});
 it("dry-runs without mutation",async()=>{const result=await reconcileGuestContinuationTerminalization("DRY_RUN");expect(result.plan.proposedClosures).toHaveLength(1);expect(state.terminalized).toEqual([]);expect(state.events).toEqual([])});
 it("preserves history, records bounded evidence and is idempotent",async()=>{const first=await reconcileGuestContinuationTerminalization("APPLY","Owner");expect(first.applied).toBe(1);expect(state.rows).toHaveLength(1);expect(state.rows[0]).toMatchObject({status:"VERIFIED",verification:{reason:expect.stringContaining(CONTINUATION_CONFIRMED)}});expect(state.events).toHaveLength(1);expect(state.events[0].payload).toMatchObject({reason:CONTINUATION_CONFIRMED,reservationID,hardDeleted:false,paymentVerified:false,guestRecoveryVerified:false,inventoryVerified:false,housekeepingVerified:false});const second=await reconcileGuestContinuationTerminalization("APPLY","Owner");expect(second.applied).toBe(0);expect(state.events).toHaveLength(1)});
});
