import {describe,expect,it} from "vitest";
import {dateValue,dueOnDate,nextOperatingDate,tomorrowCoverage} from "@/domain/daily-brief-anticipation";

describe("Daily Brief anticipation rules",()=>{
 it("advances the operating date across month and year boundaries",()=>{
  expect(nextOperatingDate("2026-09-03")).toBe("2026-09-04");
  expect(nextOperatingDate("2026-12-31")).toBe("2027-01-01");
 });

 it("treats an unpublished tomorrow schedule as a planning signal",()=>{
  const result=tomorrowCoverage([],"2026-09-03");
  expect(result.date).toBe("2026-09-04");
  expect(result.schedulePublished).toBe(false);
  expect(result.missingFunctions).toEqual(["Front Desk","Cleaning","Activities","Bar","Night"]);
 });

 it("identifies only the missing functions when tomorrow is partially staffed",()=>{
  const result=tomorrowCoverage([
   {date:"2026-09-04",status:"PUBLISHED",function:"Front Desk"},
   {date:"2026-09-04",status:"PUBLISHED",function:"Cleaning"},
   {date:"2026-09-04",status:"DRAFT",function:"Night"},
   {date:"2026-09-03",status:"PUBLISHED",function:"Bar"},
  ],"2026-09-03");
  expect(result.schedulePublished).toBe(true);
  expect(result.missingFunctions).toEqual(["Activities","Bar","Night"]);
 });

 it("recognizes ISO dates and datetimes without guessing from free text",()=>{
  expect(dateValue("2026-09-04T18:00:00-06:00")).toBe("2026-09-04");
  expect(dueOnDate("2026-09-04T18:00:00-06:00","2026-09-04")).toBe(true);
  expect(dueOnDate("Tomorrow at 18:00","2026-09-04")).toBe(false);
 });
});
