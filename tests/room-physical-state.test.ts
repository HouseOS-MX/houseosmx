import {describe,expect,it} from "vitest";
import {physicalOccupancyState,physicalUnitAxes} from "@/domain/room-physical-state";

describe("room physical state presentation",()=>{
 it("keeps guest occupancy, housekeeping readiness and inventory availability explicit",()=>{
  expect(physicalUnitAxes({roomOccupied:false,occupancyState:"VACANT",roomCondition:"dirty",roomBlocked:false})).toBe("Guest VACANT · Readiness DIRTY · Inventory AVAILABLE");
  expect(physicalUnitAxes({roomOccupied:false,occupancyState:"VACANT",roomCondition:"clean",roomBlocked:false})).toBe("Guest VACANT · Readiness CLEAN · Inventory AVAILABLE");
  expect(physicalUnitAxes({roomOccupied:false,occupancyState:"VACANT",roomCondition:"dirty",roomBlocked:true})).toBe("Guest VACANT · Readiness DIRTY · Inventory BLOCKED");
 });

 it("renders contradictory occupancy as incomplete rather than guessing",()=>{
  const unit={roomOccupied:true,occupancyState:"INCOMPLETE" as const,roomCondition:"clean",roomBlocked:false};
  expect(physicalOccupancyState(unit)).toBe("INCOMPLETE");
  expect(physicalUnitAxes(unit)).toContain("Guest INCOMPLETE");
 });
});
