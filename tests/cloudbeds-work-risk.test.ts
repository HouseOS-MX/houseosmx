import {describe,expect,it} from "vitest";
import {deadlineMinutes,workRisk,type CloudbedsWorkItem} from "@/domain/cloudbeds-work";

const item=(patch:Partial<CloudbedsWorkItem>={}):CloudbedsWorkItem=>({
 id:"turnover-1",kind:"TURNOVER",readinessReason:"DEPARTURE",reservationID:"DEP-1",guestName:"Departed Guest",roomID:"bed-1",roomName:"Bed 1",units:1,priority:"SAME_DAY_ARRIVAL",ownerFunction:"Cleaning",dueAt:"Before 14:00 · ETA unknown",arrivalDeadline:"14:00",outcome:"Verified ready",evidence:"Departure confirmed",...patch,
});

describe("turnover risk truth",()=>{
 it("uses the approved timing bands rather than same-day status alone",()=>{
  expect(workRisk(item(),"OPEN",10*60+59)).toBe("ON_TRACK");
  expect(workRisk(item(),"OPEN",11*60)).toBe("ATTENTION");
  expect(workRisk(item(),"OPEN",12*60+30)).toBe("AT_RISK");
  expect(workRisk(item(),"OPEN",13*60+30)).toBe("CRITICAL");
 });
 it("becomes overdue only when the real deadline is reached",()=>{
  expect(workRisk(item(),"OPEN",14*60)).toBe("OVERDUE");
 });
 it("keeps verified turnover clear even after the deadline",()=>{
  expect(workRisk(item(),"VERIFIED",15*60)).toBe("ON_TRACK");
 });
 it("uses the official check-in deadline when ETA is unknown",()=>{
  expect(workRisk(item({nextArrivalTime:null,etaKnown:false,arrivalDeadline:"14:00"}),"OPEN",12*60+30)).toBe("AT_RISK");
 });
 it("does not lose a midnight deadline because zero is a valid clock value",()=>{
  expect(deadlineMinutes(item({arrivalDeadline:"00:00",nextArrivalTime:"10:00",dueAt:"Before 14:00"}))).toBe(0);
 });
});
