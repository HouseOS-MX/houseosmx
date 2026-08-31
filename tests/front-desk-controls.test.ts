import {describe,expect,it} from "vitest";
import {canVerifyTurnoverBed,lateCheckoutSchedule,lateCheckoutStage,openBedBlockUnitIds} from "@/domain/front-desk-controls";
import type {GuestCase} from "@/domain/types";

const guestCase=(status:GuestCase["status"],blockedUnitIds?:string[]):GuestCase=>({id:"GI-1",time:"12:00",guest:"Guest",category:"Wrong bed",severity:"high",detail:"Mismatch",guestOwner:"Reception",opsOwner:"Reception",status,blockedUnitIds,followUpStatus:"DUE",guestOutcome:"UNKNOWN"});

describe("Front Desk control policy",()=>{
 it("uses the documented 11:00, 12:00 and 13:30 standard late-checkout thresholds",()=>{
  expect(lateCheckoutStage(10*60+59)).toBe("BEFORE_CHECKOUT");
  expect(lateCheckoutStage(11*60)).toBe("OVERDUE");
  expect(lateCheckoutStage(12*60)).toBe("BELONGINGS_DUE");
  expect(lateCheckoutStage(13*60+30)).toBe("EXTRA_NIGHT_DUE");
 });

 it("recalculates the escalation clock from an approved late checkout",()=>{
  const approved=12*60+30;
  expect(lateCheckoutSchedule(approved)).toEqual({checkoutMinute:12*60+30,belongingsMinute:13*60+30,extraNightMinute:15*60});
  expect(lateCheckoutStage(12*60+29,approved)).toBe("BEFORE_CHECKOUT");
  expect(lateCheckoutStage(12*60+30,approved)).toBe("OVERDUE");
  expect(lateCheckoutStage(13*60+30,approved)).toBe("BELONGINGS_DUE");
  expect(lateCheckoutStage(15*60,approved)).toBe("EXTRA_NIGHT_DUE");
 });

 it("authorizes Front Desk, Front Desk Lead, Operations Manager and higher to verify turnover beds",()=>{
  expect(canVerifyTurnoverBed("Reception")).toBe(true);
  expect(canVerifyTurnoverBed("Front Desk Lead")).toBe(true);
  expect(canVerifyTurnoverBed("Operations Manager")).toBe(true);
  expect(canVerifyTurnoverBed("General Manager")).toBe(true);
  expect(canVerifyTurnoverBed("Owner")).toBe(true);
  expect(canVerifyTurnoverBed("Night Staff")).toBe(false);
  expect(canVerifyTurnoverBed("Cleaning Lead")).toBe(false);
  expect(canVerifyTurnoverBed("Cleaning")).toBe(false);
 });

 it("blocks physical units only while the discrepancy remains unresolved",()=>{
  expect([...openBedBlockUnitIds([guestCase("OPEN",["bed-a","bed-b"])])].sort()).toEqual(["bed-a","bed-b"]);
  expect([...openBedBlockUnitIds([guestCase("RESOLVED",["bed-a","bed-b"])])]).toEqual([]);
 });
});
