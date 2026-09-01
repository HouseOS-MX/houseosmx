import {describe,expect,it} from "vitest";
import {barWeekGoal,BAR_DAILY_AVERAGE_TARGET_MXN,BAR_WEEKLY_TARGET_MXN} from "@/domain/bar-performance";

describe("Bar weekly sales target",()=>{
 it("uses a 17K daily average and 119K Monday-Sunday weekly target",()=>{
  expect(BAR_DAILY_AVERAGE_TARGET_MXN).toBe(17_000);
  expect(BAR_WEEKLY_TARGET_MXN).toBe(119_000);
 });

 it("marks success once 119K is secured even before the week closes",()=>{
  const goal=barWeekGoal({currentRevenue:119_000,closedRevenue:105_000,closedDays:6,closedDaysAvailable:6,weekComplete:false});
  expect(goal.status).toBe("SUCCESS");
  expect(goal.gapToTarget).toBe(0);
  expect(goal.progressPct).toBe(100);
 });

 it("marks a completed week below target when the seven-day average is under 17K",()=>{
  const goal=barWeekGoal({currentRevenue:118_999,closedRevenue:118_999,closedDays:7,closedDaysAvailable:7,weekComplete:true});
  expect(goal.status).toBe("BELOW_TARGET");
  expect(goal.closedDayAverage).toBeCloseTo(118_999/7);
 });

 it("does not count a live Tuesday as a closed day",()=>{
  const goal=barWeekGoal({currentRevenue:12_445,closedRevenue:12_445,closedDays:1,closedDaysAvailable:1,weekComplete:false});
  expect(goal.status).toBe("IN_PROGRESS");
  expect(goal.pace).toBe("BEHIND_PACE");
  expect(goal.closedDayAverage).toBe(12_445);
  expect(goal.remainingDays).toBe(6);
  expect(goal.remainingDailyNeeded).toBeCloseTo((119_000-12_445)/6);
 });

 it("does not treat missing closed-day data as zero sales",()=>{
  const goal=barWeekGoal({currentRevenue:null,closedRevenue:null,closedDays:2,closedDaysAvailable:1,weekComplete:false});
  expect(goal.status).toBe("DATA_INCOMPLETE");
  expect(goal.closedDayAverage).toBeNull();
  expect(goal.gapToTarget).toBeNull();
 });
});
