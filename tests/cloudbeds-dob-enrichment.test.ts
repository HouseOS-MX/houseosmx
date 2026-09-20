import {beforeEach,describe,expect,it,vi} from "vitest";
import type {GuestSignal} from "@/server/cloudbeds-guest-intelligence";

const row:GuestSignal={reservationID:"reservation-1",guestID:"guest-2",guestName:"Guest Two",birthDate:null,checkIn:"2026-09-18",checkOut:"2026-09-22",status:"checked_in",birthdayToday:false,birthdayDate:null,birthdayInDays:null,balance:null,currency:null,stayCount:null,returning:null,lastStayDate:null,nationalityCode:null,nationalityName:null};

beforeEach(()=>{vi.resetModules();vi.unstubAllGlobals();vi.stubEnv("CLOUDBEDS_API_KEY","synthetic");});

describe("Cloudbeds DOB enrichment evidence",()=>{
 it("does not attribute another reservation guest's DOB when the requested guest is absent",async()=>{
  const {extractDobFromPayload}=await import("@/server/cloudbeds-dob");
  const payload={guests:[{guestID:"guest-1",birthDate:"1991-09-20"}]};
  expect(extractDobFromPayload(payload,"guest-2")).toBeNull();
 });

 it("coalesces concurrent identical profile enrichment",async()=>{
  const fetch=vi.fn(async()=>Response.json({guestID:"guest-2",birthDate:"1990-09-20"}));vi.stubGlobal("fetch",fetch);
  const {enrichCloudbedsGuestDobs}=await import("@/server/cloudbeds-dob");
  const [a,b]=await Promise.all([enrichCloudbedsGuestDobs([row]),enrichCloudbedsGuestDobs([row])]);
  expect(fetch).toHaveBeenCalledTimes(1);expect(a.guests[0].birthDate).toBe("1990-09-20");expect(b.guests[0].birthDate).toBe("1990-09-20");
 });

 it("does not cache a failed lookup as an authoritative empty DOB",async()=>{
  const fetch=vi.fn().mockRejectedValueOnce(new Error("timeout")).mockRejectedValueOnce(new Error("timeout")).mockResolvedValue(Response.json({guestID:"guest-2",birthDate:"1990-09-20"}));vi.stubGlobal("fetch",fetch);
  const {enrichCloudbedsGuestDobs}=await import("@/server/cloudbeds-dob");
  const first=await enrichCloudbedsGuestDobs([row]);expect(first.diagnostics).toMatchObject({lookupFailures:1,complete:false});
  const second=await enrichCloudbedsGuestDobs([row]);expect(second.guests[0].birthDate).toBe("1990-09-20");expect(fetch).toHaveBeenCalledTimes(3);
 });
});
