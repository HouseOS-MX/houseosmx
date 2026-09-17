import {describe,it,expect,vi,afterEach} from "vitest";
import {cloudbedsActivity} from "@/domain/cloudbeds-activity";
import {getCloudbedsTodaySnapshot} from "@/server/cloudbeds";
const today="2026-09-16";
const room=(id:string,extra:Record<string,unknown>={})=>({reservationRoomID:id,roomID:id,roomCheckIn:today,roomCheckOut:"2026-09-20",roomStatus:"not_checked_in",adults:"1",children:"0",...extra});
const booking=(rooms:unknown[],extra:Record<string,unknown>={})=>({reservationID:"SYNTHETIC",status:"checked_in",rooms,...extra});
describe("room-scoped Overview activity",()=>{
 it("counts today's two segments, not four assignments in a split booking",()=>{
  const b=booking([room("old1",{roomCheckIn:"2026-09-14",roomCheckOut:today,roomStatus:"checked_out"}),room("old2",{roomCheckIn:"2026-09-14",roomCheckOut:today,roomStatus:"checked_out"}),room("new1"),room("new2")]);
  expect(cloudbedsActivity(today,[b],[b],[b])).toEqual({arrivalUnits:2,pendingArrivalUnits:2,departureUnits:2,pendingDepartureUnits:0,inHouseUnits:0,inHouseGuests:0});
 });
 it("does not suppress pending rooms when the parent is checked in",()=>{
  const b=booking([room("one",{roomStatus:"in_house"}),room("two")]);
  expect(cloudbedsActivity(today,[b],[],[b])).toMatchObject({arrivalUnits:2,pendingArrivalUnits:1,inHouseUnits:1,inHouseGuests:1});
 });
 it("counts departures by segment date and status, including an extension's past segment",()=>{
  const b=booking([room("one",{roomCheckOut:today,roomStatus:"in_house"}),room("two",{roomCheckOut:today,roomStatus:"checked_out"}),room("future")]);
  expect(cloudbedsActivity(today,[],[b],[b])).toMatchObject({departureUnits:2,pendingDepartureUnits:1,inHouseUnits:1,inHouseGuests:1});
 });
 it("excludes future, departed and cancelled segments from in-house guests",()=>{
  const b=booking([room("now",{roomStatus:"in_house",adults:"2",children:"1"}),room("future",{roomStatus:"in_house",roomCheckIn:"2026-09-17"}),room("past",{roomStatus:"checked_out"}),room("cancel",{roomStatus:"cancelled"})]);
  expect(cloudbedsActivity(today,[],[],[b])).toMatchObject({inHouseUnits:1,inHouseGuests:3});
 });
 it("includes unassigned arrivals using their source segment ID",()=>{
  expect(cloudbedsActivity(today,[booking([room("a",{roomID:null})])],[],[]).arrivalUnits).toBe(1);
 });
 it("deduplicates identical source segments",()=>{
  const b=booking([room("a"),room("a")]);expect(cloudbedsActivity(today,[b,b],[],[]).arrivalUnits).toBe(1);
 });
 it("does not present conflicting duplicate evidence as a complete count",()=>{
  expect(cloudbedsActivity(today,[booking([room("a"),room("a",{roomStatus:"in_house"})])],[],[]).arrivalUnits).toBeNull();
 });
 it("rejects conflicting room assignment identities instead of counting both",()=>{
  expect(cloudbedsActivity(today,[booking([room("a"),room("a",{roomID:"different"})])],[],[]).arrivalUnits).toBeNull();
 });
 it("does not hide conflicting in-house status by filtering the other copy first",()=>{
  expect(cloudbedsActivity(today,[],[],[booking([room("a"),room("a",{roomStatus:"in_house"})])]).inHouseUnits).toBeNull();
 });
 it.each([{}, {rooms:[]}, booking([room("a",{roomStatus:undefined})]),booking([room("a",{roomCheckIn:undefined})]),booking([room("a",{reservationRoomID:undefined})])])("missing segment evidence stays unavailable: %j",b=>{
  expect(cloudbedsActivity(today,[b],[],[])).toMatchObject({arrivalUnits:null,pendingArrivalUnits:null,departureUnits:0});
 });
 it("never substitutes parent guest count or one guest for missing room-level occupancy",()=>{
  expect(cloudbedsActivity(today,[],[],[booking([room("a",{roomStatus:"in_house",children:undefined})],{numberOfGuests:9})])).toMatchObject({inHouseUnits:1,inHouseGuests:null});
 });
 it("preserves genuine zero and excludes cancelled/no-show bookings",()=>{
  expect(cloudbedsActivity(today,[booking([room("a")],{status:"no_show"})],[],[])).toEqual({arrivalUnits:0,pendingArrivalUnits:0,departureUnits:0,pendingDepartureUnits:0,inHouseUnits:0,inHouseGuests:0});
 });
 it("invalid service dates cannot manufacture zero",()=>expect(cloudbedsActivity("bad",[],[],[]).arrivalUnits).toBeNull());
});

describe("existing Cloudbeds request integration",()=>{
 afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();vi.useRealTimers();});
 function mockSource(reservations:unknown){
  vi.stubEnv("CLOUDBEDS_API_KEY","synthetic-local-only");vi.useFakeTimers();vi.setSystemTime(new Date("2026-09-16T18:00:00Z"));
  const fetch=vi.fn(async(input:URL)=>{
   const endpoint=input.pathname.split("/").at(-1);
   return new Response(JSON.stringify(endpoint==="getReservations"?reservations:{success:true,data:[]}));
  });vi.stubGlobal("fetch",fetch);return fetch;
 }
 it("projects existing responses without extra requests or changing legacy action populations",async()=>{
  const b=booking([room("past",{roomCheckIn:"2026-09-14",roomCheckOut:today,roomStatus:"checked_out"}),room("new")],{startDate:"2026-09-14",endDate:"2026-09-20"});
  const fetch=mockSource({success:true,data:[b]});const result=await getCloudbedsTodaySnapshot();
  expect(result.activity).toMatchObject({arrivalUnits:1,pendingArrivalUnits:1,departureUnits:1,pendingDepartureUnits:0});
  expect(result.counts.arrivals).toBe(1);expect(result.counts.arrivalUnits).toBe(2);expect(result.arrivals[0].occupiedUnits).toBe(2);
  expect(fetch).toHaveBeenCalledTimes(6);
  expect(fetch.mock.calls.filter(([url])=>url.pathname.endsWith("getReservations"))).toHaveLength(3);
 });
 it.each([{success:false,data:[]},{success:true},{success:true,data:[null]}])("rejects incomplete provider responses rather than publishing false zero: %j",async payload=>{
  mockSource(payload);await expect(getCloudbedsTodaySnapshot()).rejects.toThrow("incomplete");
 });
 it("does not publish partial populations when the pagination cap is reached",async()=>{
  mockSource({success:true,data:Array.from({length:100},(_,i)=>booking([room(String(i))],{reservationID:String(i)}))});
  await expect(getCloudbedsTodaySnapshot()).rejects.toThrow("pagination did not complete");
 });
});
