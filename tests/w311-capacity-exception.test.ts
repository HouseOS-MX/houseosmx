import {describe,expect,it} from "vitest";
import {capacityResolutionCoverage,evaluateCapacitySignals,validateCapacityResolution,type CapacityReservationDemand} from "@/domain/capacity-exception";

const roomTypes=[{roomTypeID:"rt-12",roomTypeName:"12-bed dorm",capacity:2},{roomTypeID:"rt-8",roomTypeName:"8-bed dorm",capacity:2}];
const reservation=(id:string,input:Partial<CapacityReservationDemand>={}):CapacityReservationDemand=>({reservationID:id,guestName:id,checkIn:"2026-09-05",checkOut:"2026-09-06",units:1,maxUnits:1,unitCountExact:true,roomTypes:[{roomTypeID:"rt-12",roomTypeName:"12-bed dorm",units:1}],unknownCategoryUnits:0,unknownCategoryMaxUnits:0,...input});

describe("W3.11 capacity exception proof",()=>{
 it("confirms property overbooking only from minimum provable demand",()=>{
  const result=evaluateCapacitySignals({from:"2026-09-05",to:"2026-09-05",physicalCapacity:2,unknownPhysicalCategoryUnits:0,roomTypes,reservations:[reservation("A"),reservation("B"),reservation("C")]});
  const signal=result.signals.find(row=>row.scope==="PROPERTY");expect(signal?.state).toBe("CONFIRMED_OVERBOOKING");expect(signal?.excessUnits).toBe(1);expect(signal?.reservations).toHaveLength(3);
 });

 it("uses uncertain unit counts as risk rather than confirmed overbooking",()=>{
  const result=evaluateCapacitySignals({from:"2026-09-05",to:"2026-09-05",physicalCapacity:2,unknownPhysicalCategoryUnits:0,roomTypes,reservations:[reservation("A"),reservation("B",{units:1,maxUnits:2,unitCountExact:false,roomTypes:[],unknownCategoryUnits:1,unknownCategoryMaxUnits:2})]});
  expect(result.signals.some(row=>row.state==="CONFIRMED_OVERBOOKING")).toBe(false);
  const risk=result.signals.find(row=>row.state==="CAPACITY_RISK");expect(risk?.propertyDemandUnits).toBe(2);expect(risk?.propertyMaxDemandUnits).toBe(3);
 });

 it("confirms a room-type overbooking when demand exceeds even maximum possible category capacity",()=>{
  const result=evaluateCapacitySignals({from:"2026-09-05",to:"2026-09-05",physicalCapacity:5,unknownPhysicalCategoryUnits:1,roomTypes,reservations:[reservation("A"),reservation("B"),reservation("C"),reservation("D")]});
  const signal=result.signals.find(row=>row.scope==="ROOM_TYPE");expect(signal?.roomTypeID).toBe("rt-12");expect(signal?.excessUnits).toBe(1);expect(signal?.state).toBe("CONFIRMED_OVERBOOKING");
 });

 it("downgrades category pressure to risk when uncategorized physical capacity could explain the apparent conflict",()=>{
  const result=evaluateCapacitySignals({from:"2026-09-05",to:"2026-09-05",physicalCapacity:5,unknownPhysicalCategoryUnits:2,roomTypes,reservations:[reservation("A"),reservation("B"),reservation("C")]});
  expect(result.signals.some(row=>row.scope==="ROOM_TYPE")).toBe(false);
  expect(result.signals.some(row=>row.state==="CAPACITY_RISK")).toBe(true);
 });

 it("stays silent when property and category capacity are both provably sufficient",()=>{
  const result=evaluateCapacitySignals({from:"2026-09-05",to:"2026-09-05",physicalCapacity:4,unknownPhysicalCategoryUnits:0,roomTypes,reservations:[reservation("A"),reservation("B",{roomTypes:[{roomTypeID:"rt-8",roomTypeName:"8-bed dorm",units:1}]})]});
  expect(result.signals).toEqual([]);
 });

 it("requires explicit resolution coverage and bounded reservation units",()=>{
  const items=[{reservationID:"A",units:1,outcome:"REASSIGNED_WITHIN_PROPERTY" as const,note:"Moved to available verified inventory"},{reservationID:"B",units:1,outcome:"SOURCE_CORRECTION_CONFIRMED" as const,note:"Duplicate reservation corrected in Cloudbeds"}];
  expect(capacityResolutionCoverage(items)).toBe(2);
  expect(validateCapacityResolution({items,requiredUnits:2,allowedUnits:{A:1,B:1}})).toEqual({ok:true,errors:[],coveredUnits:2});
  const invalid=validateCapacityResolution({items:[{...items[0],units:2}],requiredUnits:2,allowedUnits:{A:1}});expect(invalid.ok).toBe(false);expect(invalid.errors.join(" ")).toMatch(/only 1 unit/);
 });
});
