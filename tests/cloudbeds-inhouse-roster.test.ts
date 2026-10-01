import {beforeEach,describe,expect,it,vi} from "vitest";
import type {GuestSignal} from "@/server/cloudbeds-guest-intelligence";

const rows=(start:number,count:number)=>Array.from({length:count},(_,offset)=>({guestID:`guest-${start+offset}`,reservationID:`reservation-${start+offset}`,guestFirstName:"Synthetic",guestLastName:String(start+offset),birthDate:"1990-09-20",startDate:"2026-09-18",endDate:"2026-09-22"}));

beforeEach(()=>{vi.resetModules();vi.unstubAllGlobals();vi.stubEnv("CLOUDBEDS_API_KEY","synthetic");});

describe("Cloudbeds in-house DOB source population",()=>{
 it("keeps checkout-today fallback profiles and remains partial when the roster source is unavailable",async()=>{
  const fallback:GuestSignal={guestID:"today",reservationID:"r-today",guestName:"Synthetic",birthDate:"1990-09-20",checkIn:"2026-09-18",checkOut:"2026-09-20",status:"checked_in",birthdayToday:false,birthdayDate:null,birthdayInDays:null,balance:null,currency:null,stayCount:null,returning:null,lastStayDate:null,nationalityCode:null,nationalityName:null};
  vi.stubGlobal("fetch",vi.fn(async()=>{throw new Error("Synthetic provider unavailable")}));
  const {getCloudbedsInHouseGuestRoster}=await import("@/server/cloudbeds-inhouse-guest-roster");
  const result=await getCloudbedsInHouseGuestRoster([fallback],"2026-09-20",2);
  expect(result.guests).toEqual([fallback]);expect(result.populationComplete).toBe(false);expect(result.evidence["g:today"]).toBe("DOB_PRESENT");
 });
 it("honors explicit checkout state in provider rows and preserves duplicate DOB evidence",async()=>{
  const active=rows(0,1)[0],extension={...active,reservationID:"extension",birthDate:null,startDate:"2026-09-20",endDate:"2026-09-25"};
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json({data:[extension,active,{...rows(1,1)[0],status:"checked_out"}]})));
  const {getCloudbedsInHouseGuestRoster}=await import("@/server/cloudbeds-inhouse-guest-roster");
  const result=await getCloudbedsInHouseGuestRoster([],"2026-09-20",1);
  expect(result.guests).toMatchObject([{reservationID:"extension",birthDate:"1990-09-20"}]);expect(result.populationComplete).toBe(true);expect(result.evidence["g:guest-0"]).toBe("DOB_PRESENT");expect(result.departedGuestKeys).toEqual(["g:guest-1"]);
 });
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
