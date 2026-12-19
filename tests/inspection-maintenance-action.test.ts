import {beforeEach,afterEach,describe,it,expect,vi} from "vitest";
import {POST} from "@/app/api/housekeeping/defect/route";
import {activeBlockingTurnoverDefects} from "@/domain/housekeeping-defects";
import type {MaintenanceTicket} from "@/domain/tools";

const propertyId="8335835769864192", date="2026-12-18", at=date+"T21:00:00Z";
const old={id:"old",status:"CLOSED",detail:"Retained history"} as MaintenanceTicket;
const mock=vi.hoisted(()=>({save:vi.fn(),queue:vi.fn(),work:vi.fn(),population:vi.fn(),audit:vi.fn(),can:vi.fn(),link:vi.fn(),requirements:vi.fn()}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"fixture"})})}));
vi.mock("@/config/access/permissions",()=>({hasPermission:mock.can,hasPropertyAccess:()=>true}));
vi.mock("@/server/access-control",()=>({resolvedAccessProfileForUser:async()=>({})}));
vi.mock("@/server/binding-store",()=>({appendOperationalEventOnce:mock.audit,upsertRequirement:mock.link}));
vi.mock("@/server/house-store",()=>({sessionUser:async()=>({id:"staff",displayName:"Inspector"}),getSharedDocument:mock.work,saveSharedDocument:mock.save}));
vi.mock("@/server/current-requirement-demand",()=>({getCurrentRequirementPopulation:mock.population}));
vi.mock("@/server/cloudbeds-operations",()=>({getCloudbedsOperationsContext:mock.queue}));
vi.mock("@/server/requirement-engine",()=>({getRequirementQueue:mock.requirements}));
const bed={id:"turnover-"+date+"-x",houseRoomId:"room-09",roomID:"x",houseRoomNumber:9,houseRoomName:"Dorm",bedNumber:2,kind:"TURNOVER",ownerFunction:"Cleaning",releaseState:"RELEASED",workReleased:true,mappingConfidence:"EXACT_ID",roomOccupied:false,roomBlocked:false,readinessReason:"DEPARTURE"};
const turnover={id:"turn",source:"CLOUDBEDS",sourceRef:bed.id,propertyId,policy:{}};
const source={sourceEstablished:true,current:[],retainedRequirements:[turnover],selectedTurnoverActions:[turnover]};
const request={date,workId:bed.id,expectedSourceRef:bed.id,impact:"BLOCKING",problemClass:"SANITATION",detail:"Clean the mattress",requestId:"550e8400-e29b-41d4-a716-446655440000"};
const post=(patch={})=>POST(new Request("http://localhost/api/housekeeping/defect",{method:"POST",body:JSON.stringify({...request,...patch})}));
let tickets:MaintenanceTicket[];
function setBed(changes={}){
 mock.queue.mockResolvedValue({queue:{date,asOf:at,sourceFreshness:"LIVE",housekeepingAvailable:true,property:{id:propertyId},turnoverTraining:{propertyId,enabled:true,available:true},turnover:[{...bed,...changes}]},today:{}});
}
beforeEach(()=>{
 vi.resetAllMocks();vi.useFakeTimers();vi.setSystemTime(new Date(at));
 tickets=[old];setBed();mock.can.mockReturnValue(true);mock.population.mockResolvedValue(source);
 mock.work.mockImplementation(async(scope:string)=>({revision:2,state:scope==="tools"?{maintenanceTickets:tickets,untouched:true}:{}}));
 mock.save.mockImplementation(async(scope,state,revision)=>{
  expect([scope,revision,state.untouched]).toEqual(["tools",2,true]);
  tickets=state.maintenanceTickets;return {ok:true,document:{state}};
 });
 mock.requirements.mockImplementation(async()=>[{id:"follow",source:"MAINTENANCE",sourceRef:tickets[1].id,relatedRequirementIds:["prior"]}]);
 mock.link.mockImplementation(async row=>row);
});
afterEach(()=>vi.useRealTimers());
describe("inspection maintenance action",()=>{
 it("binds a released bed outside the dashboard list, preserves history, links work and replays without a duplicate",async()=>{
  const first=await post();expect(first.status).toBe(200);
  const receipt=await first.json();
  expect(receipt.ticket).toMatchObject({sourceWorkId:bed.id,assetId:"x",area:"Room 09 · Bed 2",severity:"CRITICAL",status:"OPEN",defectImpact:"BLOCKING"});
  expect(receipt.maintenanceRequirement.relatedRequirementIds).toEqual(["prior","turn"]);
  expect(activeBlockingTurnoverDefects(tickets,bed.id)).toHaveLength(1);
  expect((await (await post()).json()).ticket.id).toBe(receipt.ticket.id);
  expect(mock.save).toHaveBeenCalledTimes(1);expect(tickets).toEqual([old,receipt.ticket]);expect(mock.audit.mock.calls[0][0].id).toBe(mock.audit.mock.calls[1][0].id);
 });
 it("keeps a private room usable with an open non-blocking ticket",async()=>{
  setBed({houseRoomNumber:18,bedNumber:null,houseRoomName:"Private"});
  mock.population.mockResolvedValue({...source,current:[turnover],selectedTurnoverActions:[]});
  const result=await (await post({impact:"NON_BLOCKING",problemClass:"OTHER_NON_BLOCKING",detail:"Replace a cosmetic cover"})).json();
  expect(result.ticket).toMatchObject({area:"Room 18",status:"OPEN",severity:"NORMAL"});expect(result.readyAllowed).toBe(true);
  expect(activeBlockingTurnoverDefects(tickets,bed.id)).toEqual([]);
 });
 it.each([{entryHold:"hold"},{roomOccupied:true},{confirmedCheckIn:true},{roomBlocked:true},{workReleased:false},{requirementSourceRef:"another turnover"}])("rejects changed or held units %o",async change=>{
  setBed(change);expect((await post()).status).toBe(409);expect(mock.save).not.toHaveBeenCalled();
 });
 it("requires permission, a current source and a retained binding",async()=>{
  mock.can.mockReturnValue(false);expect((await post()).status).toBe(403);
  mock.can.mockReturnValue(true);
  for(const patch of [{sourceEstablished:false},{retainedRequirements:[]},{selectedTurnoverActions:[]}]){
   mock.population.mockResolvedValue({...source,...patch});expect((await post()).status).toBe(409);
  }
  expect(mock.save).not.toHaveBeenCalled();
 });
 it("does not claim a save without a matching durable receipt",async()=>{
  mock.save.mockResolvedValue({ok:true,document:{state:{maintenanceTickets:[old]}}});
  expect((await post()).status).toBe(409);expect(mock.audit).not.toHaveBeenCalled();
 });
 it("distinguishes a stored ticket from a failed follow-up",async()=>{
  mock.requirements.mockRejectedValue(Error("unavailable"));
  expect(await (await post()).json()).toMatchObject({ok:true,warning:expect.stringMatching(/unconfirmed/),ticket:{sourceWorkId:bed.id}});
  expect(tickets).toHaveLength(2);
 });
});
