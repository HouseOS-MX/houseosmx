vi.mock("@/server/access-control",()=>({resolvedAccessProfileForUser:async()=>({id:"synthetic",label:"Synthetic operational actor",mode:"USER",permissions:["FRONT_DESK_VIEW","HOUSEKEEPING_VIEW"],properties:["8335835769864192"]})}));
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import type {CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import type {Requirement} from "@/domain/requirement";
const mocks=vi.hoisted(()=>({requirements:[] as Requirement[],queue:{} as CloudbedsWorkQueue,list:vi.fn(),fetch:vi.fn()}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"synthetic-session"})})}));
vi.mock("@/server/house-store",()=>({sessionUser:async()=>({id:"synthetic-owner"}),getSharedDocument:async()=>({state:{}})}));
vi.mock("@/server/binding-store",()=>({listRequirementsBySourceRefs:async(input:any)=>{mocks.list(input);return mocks.requirements.filter(row=>input.sourceRefs.includes(row.sourceRef))}}));
vi.mock("@/server/cloudbeds-operations",()=>({getCloudbedsOperationsQueue:async()=>mocks.queue}));
vi.mock("@/server/room-move-work-state",()=>({persistRoomMoveWorkInvalidations:async()=>undefined}));
vi.mock("@/server/requirement-engine",()=>({syncCloudbedsHousekeepingCandidates:async()=>[]}));
import {readCurrentTurnoverThreeS} from "@/server/turnover-three-s";
import {GET} from "@/app/api/integrations/cloudbeds/operations/route";
const stamp="2026-10-01T18:00:00Z";
beforeEach(()=>{
 mocks.list.mockReset();mocks.fetch.mockReset();
 mocks.queue={ok:true,date:"2026-10-01",asOf:stamp,sourceFreshness:"LIVE",housekeepingAvailable:true,counts:{turnoverItems:1,arrivalReadinessItems:0,sameDayTurnarounds:0,unassignedDepartures:0,unassignedArrivals:0},turnover:[{id:"turnover-synthetic",kind:"TURNOVER",reservationID:"synthetic-stay",guestName:"Synthetic guest",roomID:"synthetic-unit",roomName:"24 - bed 1",houseRoomId:"room-24",mappingConfidence:"EXACT_LABEL",units:1,priority:"STANDARD",ownerFunction:"Cleaning",dueAt:"Today",outcome:"Ready",evidence:"Checkout",workReleased:true,roomOccupied:false}],arrivalReadiness:[]};
 mocks.requirements=[{id:"synthetic-requirement",key:"synthetic-key",propertyId:"8335835769864192",source:"CLOUDBEDS",sourceRef:"turnover-synthetic",subjectType:"ROOM",subjectId:"room-24",observation:"Checkout",requiredOutcome:"Ready",priority:"NORMAL",status:"VERIFIED",ownerFunction:"Cleaning",policy:{source:"PUBLISHED_STANDARD",standardId:"std-cloudbeds-turnover",standardVersion:1,evidencePolicy:[],verificationPolicy:"INDEPENDENT",independentVerification:true,deadlinePolicy:"SOURCE",escalationPolicy:[]},evidenceIds:[],createdAt:stamp,updatedAt:stamp}];
 vi.stubEnv("SUPABASE_URL","https://synthetic.invalid");vi.stubEnv("SUPABASE_SECRET_KEY","synthetic-test-only");
 mocks.fetch.mockImplementation(async(url:string,init:any={})=>{if((init.method||"GET")==="GET"&&url.includes("houseos_standards"))return Response.json([{id:"synthetic-standard",standard_key:"std-cloudbeds-turnover"}]);if((init.method||"GET")==="POST")return Response.json([{id:"synthetic-created"}]);return Response.json([])});
 vi.stubGlobal("fetch",mocks.fetch);vi.spyOn(console,"error").mockImplementation(()=>{});
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.restoreAllMocks()});
describe("Operations source keeps completed canonical linkage",()=>{
 it("reads VERIFIED linkage without changing the Requirement or its physical work state",async()=>{const before=JSON.stringify(mocks.requirements);const result=await readCurrentTurnoverThreeS();expect(result.evaluation.subjects[0].requirementId).toBe("synthetic-requirement");expect(mocks.list).toHaveBeenCalledWith({propertyId:"8335835769864192",source:"CLOUDBEDS",sourceRefs:["turnover-synthetic"],fresh:true});expect(JSON.stringify(mocks.requirements)).toBe(before);expect(result.evaluation.verifiedReady).toBe(0)});
 it("returns HTTP 200 for a real queue whose governed Requirement is already VERIFIED",async()=>{const before=JSON.stringify(mocks.requirements);const response=await GET();expect(response.status).toBe(200);expect(await response.json()).toMatchObject({ok:true,counts:{turnoverItems:1}});expect(JSON.stringify(mocks.requirements)).toBe(before);const writes=mocks.fetch.mock.calls.filter(([,init])=>init?.method);expect(writes.some(([url,init])=>url.includes("houseos_requirements")&&init.method==="POST")).toBe(false);expect(writes.every(([,init])=>!JSON.parse(init.body||"{}").status||!init.body.includes('"VERIFIED"'))).toBe(true)});
 it("still fails closed for missing linkage and emits a safe component diagnostic without writes",async()=>{mocks.requirements=[];const response=await GET();expect(response.status).toBe(503);expect(await response.json()).toMatchObject({ok:false,code:"CLOUDBEDS_UNKNOWN_FAILURE"});expect(console.error).toHaveBeenCalledWith(JSON.stringify({event:"housekeeping_source_failed",component:"TURNOVER_THREE_S",errorClass:"Error",reason:"INCOMPLETE_GOVERNED_LINKAGE"}));expect(mocks.fetch.mock.calls.every(([,init])=>!init?.method)).toBe(true)});
 it.each(["CANCELLED","SUPERSEDED"] as const)("does not reuse %s linkage as current canonical backing",async status=>{mocks.requirements[0].status=status;const result=await readCurrentTurnoverThreeS();expect(result.evaluation.subjects[0].requirementId).toBeNull();expect((await GET()).status).toBe(503)});
});
