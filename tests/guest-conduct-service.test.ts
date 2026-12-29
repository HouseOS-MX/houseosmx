import {beforeEach,describe,expect,it,vi} from "vitest";
const mocks=vi.hoisted(()=>({read:vi.fn(),save:vi.fn(),reconcile:vi.fn(),event:vi.fn(),cloudbeds:vi.fn()}));
vi.mock("@/server/house-store",()=>({getSharedDocument:(scope:string)=>scope==='house'?mocks.read(scope):Promise.resolve(null),saveSharedDocument:mocks.save,
 commitGuestSafety:(before:{revision:number},state:unknown,alert:{state:{active:unknown[]}},user:{displayName:string})=>{
  expect(alert.state.active).toHaveLength(1);
  return mocks.save('house',state,before.revision,user.displayName);
 }}));
vi.mock("@/server/requirement-engine",()=>({reconcileRequirements:mocks.reconcile}));
vi.mock("@/server/binding-store",()=>({appendOperationalEvent:mocks.event,appendOperationalEventOnce:mocks.event}));
vi.mock("@/server/cloudbeds-sync",()=>({getCanonicalCloudbedsToday:mocks.cloudbeds}));
vi.mock("@/server/cloudbeds",()=>({guestCareDepartures:vi.fn(async()=>[{reservationID:"R-old",guestName:"Previous guest",checkIn:"2026-09-10",checkOut:"2026-09-12"}])}));
import {createGuestCase,actOnGuestCase,actOnGuestConductCase,createGuestConductCase} from "@/server/guest-case-service";

const user={id:"U-1",displayName:"Synthetic Operator"} as never;
const state=(guestCases:unknown[]=[])=>({operatingDate:"2026-09-15",guestCases});
describe("canonical guest conduct persistence",()=>{
 it('does not alter either record if the source contains an ambiguous case ID',async()=>{
  mocks.read.mockResolvedValue({revision:2,state:state([{id:'DUPLICATE'},{id:'DUPLICATE'}])});
  const command={operationId:'resolve-ambiguous',expectedVersion:0};
  await expect(actOnGuestConductCase('DUPLICATE',{type:'RESOLVE_CONDUCT',note:'Required response complete'},user,command)).rejects.toThrow(/more than one record/i);
  await expect(actOnGuestCase('DUPLICATE',{type:'COMPLETE_FOLLOW_UP',outcome:'RECOVERED',note:'Guest confirmed recovery'},user,command)).rejects.toThrow(/more than one record/i);
  expect(mocks.save).not.toHaveBeenCalled();expect(mocks.event).not.toHaveBeenCalled();
 });
 beforeEach(()=>{vi.clearAllMocks();mocks.read.mockResolvedValue({revision:2,state:state()});mocks.save.mockResolvedValue({ok:true});mocks.reconcile.mockResolvedValue([]);mocks.event.mockResolvedValue(undefined);mocks.cloudbeds.mockResolvedValue({data:{inHouse:[{reservationID:"R-1",guestName:"Canonical Cloudbeds Guest",status:"checked_in"}]},sync:{freshness:"LIVE"}})});
 it("rechecks the original stay and never holds the current room or auto-blacklists a guest",async()=>{
  const stay={reservationID:"R-old",guest:"Previous guest",checkoutDate:"2026-09-12",roomId:"room-1",location:"Current occupant",detail:"Synthetic past incident."};
  const input={...stay,offense:"NOISE_AFTER_QUIET_HOURS" as const,occurredAt:"2026-09-12T03:00:00Z"};
  await expect(createGuestConductCase({...input,guest:"Wrong guest"},user)).rejects.toThrow(/confirm/);
  await expect(createGuestConductCase({...input,occurredAt:"2026-09-13T09:00:00Z"},user)).rejects.toThrow(/original stay/);
  const complaint={...stay,category:"Complaint",severity:"medium" as const,guestOwner:"Reception",opsOwner:"Reception"};
  await expect(createGuestCase({...complaint,containment:true},user)).rejects.toThrow();
  expect(mocks.save).not.toHaveBeenCalled();
  const saved=await createGuestConductCase(input,user);
  expect(saved.roomId).toBeUndefined();expect(saved.location).toContain(stay.checkoutDate);
  expect(saved.conduct?.blacklistReview).toBe('NOT_REQUIRED');
  expect(saved.conduct?.occurredAt).toBe("2026-09-12T03:00:00.000Z");
  const plain=await createGuestCase(complaint,user);
  expect(plain.guest).toBe(stay.guest);expect(plain.roomId).toBeUndefined();
  expect(mocks.cloudbeds).not.toHaveBeenCalled();
 });
 it("creates one canonical case with policy-derived severity, identity, management event, and no automatic external action",async()=>{
  const row=await createGuestConductCase({reservationID:"R-1",offense:"AGGRESSION_OR_THREATS",detail:"Guest made a direct threat.",occurredAt:"2026-09-15T06:00:00.000Z"},user);
  expect(row).toMatchObject({guest:"Canonical Cloudbeds Guest",category:"Guest Conduct & Safety",severity:"high",guestOwner:"Management",conduct:{policyLevel:3,reportingActor:{id:"U-1"},futureManagementNotification:{transport:"UNSPECIFIED"}}});
  expect(mocks.save).toHaveBeenCalledTimes(1);expect(mocks.reconcile).toHaveBeenCalledTimes(1);expect(mocks.event.mock.calls.map(call=>call[0].eventType)).toEqual(["GUEST_CONDUCT_INCIDENT_CREATED","GUEST_CONDUCT_MANAGEMENT_NOTIFICATION_REQUIRED"]);
  expect(JSON.stringify(row)).not.toMatch(/refund|charge|cancelReservation|sendWhatsApp/i);
 });
 it("links repeat context only by the same reservation/stay and never by display name alone",async()=>{
  mocks.read.mockResolvedValue({revision:2,state:state([{id:"GI-SAME",guest:"Other Name",conduct:{reservationID:"R-1"}},{id:"GI-NAME",guest:"Synthetic Guest",conduct:{reservationID:"R-2"}}])});
  const row=await createGuestConductCase({reservationID:"R-1",offense:"REPEATED_LEVEL_1",detail:"Repeated conduct observed.",occurredAt:"2026-09-15T06:00:00.000Z"},user);
  expect(row.conduct?.previousIncidentIds).toEqual(["GI-SAME"]);
 });
 it("updates the same case record for management outcomes rather than creating a second issue",async()=>{
  const original=await createGuestConductCase({reservationID:"R-1",offense:"AGGRESSION_OR_THREATS",detail:"Threat observed.",occurredAt:"2026-09-15T06:00:00.000Z"},user);
  mocks.read.mockResolvedValue({revision:3,state:state([original])});
  const next=await actOnGuestConductCase(original.id,{type:"RECORD_REMOVAL_OUTCOME",note:"Guest left without further incident."},user,{operationId:"outcome-1",expectedVersion:0});
  expect(next.id).toBe(original.id);expect(next.conduct?.outcome).toBe("REMOVAL_OUTCOME_RECORDED");expect(mocks.save.mock.calls.at(-1)?.[1].guestCases).toHaveLength(1);
 });
 it("fails closed when the reservation is not a current canonical Cloudbeds stay",async()=>{mocks.cloudbeds.mockResolvedValue({data:{inHouse:[]},sync:{freshness:"LIVE"}});await expect(createGuestConductCase({reservationID:"R-1",offense:"NOISE_AFTER_QUIET_HOURS",detail:"Noise observed.",occurredAt:"2026-09-15T06:00:00.000Z"},user)).rejects.toThrow(/current canonical Cloudbeds stay/);expect(mocks.save).not.toHaveBeenCalled()});
 it("commits one of two concurrent case transitions and rejects the stale loser",async()=>{
  const original=await createGuestConductCase({reservationID:"R-1",offense:"NOISE_AFTER_QUIET_HOURS",detail:"Observed noise",occurredAt:"2026-09-15T06:00:00.000Z"},user);
  let doc={revision:3,state:state([original])};mocks.read.mockImplementation(async()=>structuredClone(doc));
  mocks.save.mockImplementation(async(_scope,next,revision)=>{if(revision!==doc.revision)return{ok:false};doc={revision:revision+1,state:next};return{ok:true};});
  const results=await Promise.allSettled(["a","b"].map(operationId=>actOnGuestConductCase(original.id,{type:"ADD_EVIDENCE_REFERENCE",note:`Evidence reference ${operationId}`},user,{operationId,expectedVersion:0})));
  expect(results.filter(x=>x.status==="fulfilled")).toHaveLength(1);expect(results.filter(x=>x.status==="rejected")).toHaveLength(1);
  expect(doc.state.guestCases[0]).toMatchObject({lifecycleVersion:1});
 });
 it("deduplicates the same incident submission across concurrent canonical retries",async()=>{
  let doc={revision:1,state:state()};mocks.read.mockImplementation(async()=>structuredClone(doc));mocks.save.mockImplementation(async(_scope,next,revision)=>{if(revision!==doc.revision)return{ok:false};doc={revision:revision+1,state:next};return{ok:true};});
  const input={reservationID:"R-1",offense:"NOISE_AFTER_QUIET_HOURS" as const,detail:"Same observed facts",occurredAt:"2026-09-15T06:00:00.000Z"};
  const [a,b]=await Promise.all([createGuestConductCase(input,user),createGuestConductCase(input,user)]);expect(a.id).toBe(b.id);expect(doc.state.guestCases).toHaveLength(1);
 });
 it("does not change canonical state when the managed write fails",async()=>{
  const original=await createGuestConductCase({reservationID:"R-1",offense:"NOISE_AFTER_QUIET_HOURS",detail:"Observed noise",occurredAt:"2026-09-15T06:00:00.000Z"},user);
  mocks.read.mockResolvedValue({revision:3,state:state([original])});mocks.save.mockRejectedValue(new Error("provider unavailable"));mocks.event.mockClear();
  await expect(actOnGuestConductCase(original.id,{type:"ADD_EVIDENCE_REFERENCE",note:"Evidence reference"},user,{operationId:"failed",expectedVersion:0})).rejects.toThrow("provider unavailable");expect(original.lifecycleVersion).toBeUndefined();expect(mocks.event).not.toHaveBeenCalled();
 });

});
