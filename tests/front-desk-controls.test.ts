import {describe,expect,it} from "vitest";
import {openBedBlockUnitIds,reconcileDepartureSubjects} from "@/domain/front-desk-controls";
import type {GuestCase} from "@/domain/types";

const guestCase=(status:GuestCase["status"],blockedUnitIds?:string[]):GuestCase=>({id:"GI-1",time:"12:00",guest:"Guest",category:"Wrong bed",severity:"high",detail:"Mismatch",guestOwner:"Reception",opsOwner:"Reception",status,blockedUnitIds,followUpStatus:"DUE",guestOutcome:"UNKNOWN"});
const departureStay=(reservationID:string,checkOut:string|null,unitIDs:string[],status="checked_in")=>({reservationID,status,checkOut,assignedRooms:unitIDs.map(roomID=>({roomID,roomName:roomID}))});

describe("Front Desk control truth",()=>{
 it("reconciles a split reservation at physical-unit level",()=>{
  const departure=departureStay("R-1","2026-09-01",["bed-a","bed-b"]);
  const current=departureStay("R-1","2026-09-03",["bed-b"]);
  const subjects=reconcileDepartureSubjects([departure],[current],"2026-09-01");
  expect(subjects.map(subject=>[subject.unitID,subject.state])).toEqual([["bed-a","DEPARTED"],["bed-b","EXTENDED"]]);
  expect(subjects.filter(subject=>subject.state==="OVERDUE")).toHaveLength(0);
 });

 it("detects a continuing unit even when an extension has a different reservation id",()=>{
  const departure=departureStay("R-OLD","2026-09-01",["bed-a"]);
  const extension=departureStay("R-NEW","2026-09-03",["bed-a"]);
  expect(reconcileDepartureSubjects([departure],[extension],"2026-09-01")[0].state).toBe("EXTENDED");
 });

 it("keeps a genuinely unresolved checked-in unit overdue",()=>{
  const departure=departureStay("R-1","2026-09-01",["bed-a"]);
  const current=departureStay("R-1","2026-09-01",["bed-a"]);
  expect(reconcileDepartureSubjects([departure],[current],"2026-09-01")[0].state).toBe("OVERDUE");
 });

 it("blocks physical units only while the discrepancy remains unresolved",()=>{
  expect([...openBedBlockUnitIds([guestCase("OPEN",["bed-a","bed-b"])])].sort()).toEqual(["bed-a","bed-b"]);
  expect([...openBedBlockUnitIds([guestCase("RESOLVED",["bed-a","bed-b"])])]).toEqual([]);
 });
});
