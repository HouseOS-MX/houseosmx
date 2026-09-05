import {describe,expect,it} from "vitest";
import type {CloudbedsStay} from "@/server/cloudbeds";
import {applyNoShowResolution,newNoShowCaseControl,noShowResolutionComplete,noShowSourceObservation,reservationNights} from "@/domain/front-desk-no-show";
import {apapachoFrontDeskLiveChecklists,apapachoFrontDeskLiveStandards} from "@/config/properties/apapacho-front-desk-live-standards";

const stay=(patch:Partial<CloudbedsStay>={}):CloudbedsStay=>({reservationID:"NS-1",guestName:"No Show Guest",guestCount:1,guestCountEstimated:false,occupiedUnits:1,roomID:"U1",roomName:"01 - bed 1",assignedRooms:[{roomID:"U1",roomName:"01 - bed 1"}],status:"confirmed",checkIn:"2026-09-04",checkOut:"2026-09-05",estimatedArrivalTime:null,...patch});

describe("W3.10 no-show",()=>{
 it("accepts explicit Cloudbeds no-show status without inventing a time cutoff",()=>{
  const observation=noShowSourceObservation(stay({status:"no_show",checkIn:"2026-09-05",checkOut:"2026-09-06"}),"2026-09-05","2026-09-05T12:00:00.000Z");
  expect(observation?.detectionKind).toBe("EXPLICIT_NO_SHOW");expect(observation?.path).toBe("ONE_NIGHT");expect(observation?.nights).toBe(1);
 });

 it("detects an objectively overdue non-arrival only after the check-in date has passed",()=>{
  expect(noShowSourceObservation(stay({status:"confirmed",checkIn:"2026-09-05",checkOut:"2026-09-07"}),"2026-09-05")).toBeNull();
  const observation=noShowSourceObservation(stay({status:"confirmed",checkIn:"2026-09-04",checkOut:"2026-09-07"}),"2026-09-05");
  expect(observation?.detectionKind).toBe("OVERDUE_NON_ARRIVAL");expect(observation?.path).toBe("MULTI_NIGHT");expect(observation?.nights).toBe(3);
 });

 it("excludes arrived, checked-out and cancelled reservations from no-show detection",()=>{
  for(const status of ["checked_in","checked_out","cancelled","canceled"])expect(noShowSourceObservation(stay({status}),"2026-09-05")).toBeNull();
 });

 it("fails closed when reservation length cannot be determined",()=>{
  expect(reservationNights("2026-09-04",null)).toBeNull();
  const observation=noShowSourceObservation(stay({status:"no_show",checkOut:null}),"2026-09-05")!;const control=newNoShowCaseControl(observation);
  expect(()=>applyNoShowResolution(control,{contactOutcome:"NOT_REQUIRED",paymentOutcome:"NO_CHARGE",inventoryOutcome:"NOT_APPLICABLE",reservationOutcome:"NO_SHOW_CONFIRMED",resolutionNote:"Confirmed no-show truth"},"Front Desk","2026-09-05T13:00:00.000Z")).toThrow(/Reservation length is unavailable/);
 });

 it("requires explicit contact, payment, inventory and truthful reservation outcomes",()=>{
  const control=newNoShowCaseControl(noShowSourceObservation(stay({status:"no_show"}),"2026-09-05")!);
  expect(()=>applyNoShowResolution(control,{contactOutcome:"NOT_RECORDED",paymentOutcome:"NO_CHARGE",inventoryOutcome:"RELEASED",reservationOutcome:"NO_SHOW_CONFIRMED",resolutionNote:"No-show confirmed"},"Front Desk","2026-09-05T13:00:00.000Z")).toThrow(/contact outcome/i);
  expect(()=>applyNoShowResolution(control,{contactOutcome:"ATTEMPTED_NO_RESPONSE",contactNote:"Email sent",paymentOutcome:"APPROVED_CHARGE_SUCCEEDED",paymentNote:"ok",inventoryOutcome:"RELEASED",reservationOutcome:"NO_SHOW_CONFIRMED",resolutionNote:"No-show confirmed"},"Front Desk","2026-09-05T13:00:00.000Z")).toThrow(/authorization\/payment outcome note/i);
  const resolved=applyNoShowResolution(control,{contactOutcome:"ATTEMPTED_NO_RESPONSE",contactNote:"Email sent; no response",paymentOutcome:"NO_CHARGE",paymentNote:"No charge action taken",inventoryOutcome:"RELEASED",inventoryNote:"Inventory released by Front Desk",reservationOutcome:"NO_SHOW_CONFIRMED",resolutionNote:"Guest did not arrive; no charge recorded and inventory consequence is explicit."},"Front Desk Lead","2026-09-05T13:00:00.000Z");
  expect(noShowResolutionComplete(resolved)).toBe(true);expect(resolved.resolutionSubmittedBy).toBe("Front Desk Lead");
 });

 it("binds to the published no-show checklist and functional-lead verification",()=>{
  const standard=apapachoFrontDeskLiveStandards.find(row=>row.id==="std-frontdesk-noshow"),checklist=apapachoFrontDeskLiveChecklists.find(row=>row.id==="cl-frontdesk-noshow-resolution");
  expect(standard?.status).toBe("PUBLISHED");expect(standard?.execution?.trigger).toBe("GUEST_CASE");expect(standard?.execution?.verificationPolicy).toBe("FUNCTIONAL_LEAD");expect(standard?.execution?.checklistId).toBe(checklist?.id);expect(checklist?.items).toHaveLength(3);
  expect(JSON.stringify(standard).toLowerCase()).toContain("no automatic charge");
 });
});
