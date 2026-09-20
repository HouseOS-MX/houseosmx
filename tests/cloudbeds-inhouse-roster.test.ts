import {beforeEach,describe,expect,it,vi} from "vitest";

const rows=(start:number,count:number)=>Array.from({length:count},(_,offset)=>({guestID:`guest-${start+offset}`,reservationID:`reservation-${start+offset}`,guestFirstName:"Synthetic",guestLastName:String(start+offset),birthDate:"1990-09-20",startDate:"2026-09-18",endDate:"2026-09-22"}));

beforeEach(()=>{vi.resetModules();vi.unstubAllGlobals();vi.stubEnv("CLOUDBEDS_API_KEY","synthetic");});

describe("Cloudbeds in-house DOB source population",()=>{
 it("marks a 33-row response partial against an expected population of 110",async()=>{
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json({data:rows(0,33)})));
  const {getCloudbedsInHouseGuestRoster}=await import("@/server/cloudbeds-inhouse-guest-roster");const result=await getCloudbedsInHouseGuestRoster([],"2026-09-20",110);
  expect(result.guests).toHaveLength(33);expect(result.populationComplete).toBe(false);
 });

 it("reads all pages before accepting the 110-person population as complete",async()=>{
  const fetch=vi.fn(async(input:string|URL|Request)=>{const page=Number(new URL(String(input)).searchParams.get("pageNumber"));return Response.json({data:page===1?rows(0,100):rows(100,10)});});vi.stubGlobal("fetch",fetch);
  const {getCloudbedsInHouseGuestRoster}=await import("@/server/cloudbeds-inhouse-guest-roster");const result=await getCloudbedsInHouseGuestRoster([],"2026-09-20",110);
  expect(result.guests).toHaveLength(110);expect(result.populationComplete).toBe(true);expect(fetch).toHaveBeenCalledTimes(2);
 });
});
