import {describe,expect,it} from "vitest";
import {workRisk,type CloudbedsWorkItem} from "@/domain/cloudbeds-work";

const item=(patch:Partial<CloudbedsWorkItem>={}):CloudbedsWorkItem=>({
 id:"turnover-1",kind:"TURNOVER",readinessReason:"DEPARTURE",reservationID:"DEP-1",guestName:"Departed Guest",roomID:"bed-1",roomName:"Bed 1",units:1,priority:"SAME_DAY_ARRIVAL",ownerFunction:"Cleaning",dueAt:"Before 14:00 · ETA unknown",arrivalDeadline:"14:00",outcome:"Verified ready",evidence:"Departure confirmed",...patch,
});

describe("turnover risk truth",()=>{
 it("does not call a same-day turnover at risk merely because another guest arrives today",()=>{
  expect(workRisk(item(),"OPEN",10*60)).toBe("ON_TRACK");
 });
 it("becomes overdue only when the real deadline is reached",()=>{
  expect(workRisk(item(),"OPEN",14*60)).toBe("OVERDUE");
 });
 it("keeps verified turnover clear even after the deadline",()=>{
  expect(workRisk(item(),"VERIFIED",15*60)).toBe("ON_TRACK");
 });
});
