import {describe,expect,it} from "vitest";
import {barWeekGoal,BAR_DAILY_AVERAGE_TARGET_MXN,BAR_WEEKLY_TARGET_MXN} from "@/domain/bar-performance";

describe("Bar weekly sales target",()=>{
 it("uses a 17K daily average and 119K Monday-Sunday weekly target",()=>{
  expect(BAR_DAILY_AVERAGE_TARGET_MXN).toBe(17_000);
  expect(BAR_WEEKLY_TARGET_MXN).toBe(119_000);
 });

 it("marks success once 119K is secured even before the week closes",()=>{
  const goal=barWeekGoal({revenue:119_000,elapsedDays:6,availableElapsedDays:6,weekComplete:false});
  expect(goal.status).toBe("SUCCESS");
  expect(goal.remainingDailyNeeded).toBe(0);
 });

 it("marks a completed week below target when the seven-day average is under 17K",()=>{
  const goal=barWeekGoal({revenue:118_999,elapsedDays:7,availableElapsedDays:7,weekComplete:true});
  expect(goal.status).toBe("BELOW_TARGET");
  expect(goal.currentAverage).toBeCloseTo(118_999/7);
 });

 it("does not treat a missing elapsed day as zero sales",()=>{
  const goal=barWeekGoal({revenue:null,elapsedDays:3,availableElapsedDays:2,weekComplete:false});
  expect(goal.status).toBe("DATA_INCOMPLETE");
  expect(goal.currentAverage).toBeNull();
 });
});
