import {beforeEach,describe,expect,it,vi} from "vitest";
const mocks=vi.hoisted(()=>({read:vi.fn(),save:vi.fn(),reconcile:vi.fn(),event:vi.fn(),cloudbeds:vi.fn()}));
vi.mock("@/server/house-store",()=>({getSharedDocument:mocks.read,saveSharedDocument:mocks.save}));
vi.mock("@/server/requirement-engine",()=>({reconcileRequirements:mocks.reconcile}));
vi.mock("@/server/binding-store",()=>({appendOperationalEvent:mocks.event}));
vi.mock("@/server/cloudbeds-sync",()=>({getCanonicalCloudbedsToday:mocks.cloudbeds}));
import {actOnGuestConductCase,createGuestConductCase} from "@/server/guest-case-service";

const user={id:"U-1",displayName:"Synthetic Operator"} as never;
const state=(guestCases:unknown[]=[])=>({operatingDate:"2026-09-15",guestCases});
describe("canonical guest conduct persistence",()=>{
 beforeEach(()=>{vi.clearAllMocks();mocks.read.mockResolvedValue({revision:2,state:state()});mocks.save.mockResolvedValue({ok:true});mocks.reconcile.mockResolvedValue([]);mocks.event.mockResolvedValue(undefined);mocks.cloudbeds.mockResolvedValue({data:{inHouse:[{reservationID:"R-1",guestName:"Canonical Cloudbeds Guest",status:"checked_in"}]},sync:{freshness:"LIVE"}})});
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
  const next=await actOnGuestConductCase(original.id,{type:"RECORD_REMOVAL_OUTCOME",note:"Guest left without further incident."},user);
  expect(next.id).toBe(original.id);expect(next.conduct?.outcome).toBe("REMOVAL_OUTCOME_RECORDED");expect(mocks.save.mock.calls.at(-1)?.[1].guestCases).toHaveLength(1);
 });
 it("fails closed when the reservation is not a current canonical Cloudbeds stay",async()=>{mocks.cloudbeds.mockResolvedValue({data:{inHouse:[]},sync:{freshness:"LIVE"}});await expect(createGuestConductCase({reservationID:"R-1",offense:"NOISE_AFTER_QUIET_HOURS",detail:"Noise observed.",occurredAt:"2026-09-15T06:00:00.000Z"},user)).rejects.toThrow(/current canonical Cloudbeds stay/);expect(mocks.save).not.toHaveBeenCalled()});
});
