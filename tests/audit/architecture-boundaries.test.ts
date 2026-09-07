import {describe,expect,it} from "vitest";
import {expandPermissionCompatibility} from "@/config/access/permission-compat";
import {mergeAuthorizedHouseState} from "@/server/shared-state-policy";
import type {AccessProfile} from "@/config/access/permissions";
import {evaluateRequirementEscalation} from "@/server/requirement-engine";
import {reconcileRoomMoveLedger,emptyRoomMoveLedger} from "@/domain/room-move";
import type {CloudbedsTodaySnapshot} from "@/server/cloudbeds";
import type {Requirement} from "@/domain/requirement";

const owner:AccessProfile={id:"owner",label:"Owner",mode:"USER",permissions:"ALL",properties:"ALL"};
const requirement:Requirement={id:"r1",key:"r1",propertyId:"p",source:"SYSTEM",sourceRef:"r1",subjectType:"HOUSE",subjectId:"p",observation:"Test",requiredOutcome:"True",priority:"NORMAL",status:"OPEN",ownerFunction:"Management",deadline:"2099-01-01T14:00:00-06:00",policy:{source:"PUBLISHED_STANDARD",evidencePolicy:[],verificationPolicy:"INDEPENDENT",independentVerification:true,deadlinePolicy:"SOURCE",escalationPolicy:[{afterMinutes:0,level:"MANAGER",notify:["Manager"]}]},evidenceIds:[],createdAt:"2026-09-05T10:00:00-06:00",updatedAt:"2026-09-05T10:00:00-06:00"};
function snapshot(unit:string,at:string){return{date:"2026-09-05",asOf:at,arrivals:[],inHouse:[{reservationID:"repeat-move",guestName:"Test",status:"checked_in",assignedRooms:[{roomID:unit,roomName:unit}]}]} as unknown as CloudbedsTodaySnapshot;}

describe("canonical architecture negative boundaries",()=>{
 it("does not convert read-only user visibility into administrative write authority",()=>{
  expect(expandPermissionCompatibility(["USER_VIEW"])).not.toContain("USER_ADMIN");
 });
 it("an owner partial snapshot cannot erase server-owned guest history",()=>{
  const current={guestCases:[{id:"case1"}],tasks:[],rooms:{a:"UNKNOWN"}};
  const next=mergeAuthorizedHouseState(current,{rooms:{a:"CLEANING"}},owner).state as Record<string,unknown>;
  expect(next.guestCases).toEqual(current.guestCases);
 });
 it("generic shared state cannot forge a verified task even with an owner profile",()=>{
  const current={tasks:[{id:"task1",status:"SUBMITTED"}]};
  const next=mergeAuthorizedHouseState(current,{tasks:[{id:"task1",status:"VERIFIED"}]},owner).state as Record<string,unknown>;
  expect(next.tasks).toEqual(current.tasks);
 });
 it("a zero-minute overdue step does not fire before its actual deadline",()=>{
  expect(evaluateRequirementEscalation(requirement).level).toBe("NONE");
 });
 it("counts repeated A-to-B moves as separate occurrences without duplicating a replay",()=>{
  let ledger=emptyRoomMoveLedger();
  for(const [index,unit] of ["a","b","a","b"].entries())ledger=reconcileRoomMoveLedger(ledger,snapshot(unit,`2026-09-05T1${index}:00:00.000Z`));
  expect(ledger.moves).toHaveLength(3);
  expect(new Set(ledger.moves.map(x=>x.id)).size).toBe(3);
  expect(reconcileRoomMoveLedger(ledger,snapshot("b","2026-09-05T13:00:00.000Z")).moves).toHaveLength(3);
 });
 it("ignores an older source snapshot instead of inventing a reverse move",()=>{
  let ledger=reconcileRoomMoveLedger(emptyRoomMoveLedger(),snapshot("a","2026-09-05T11:00:00.000Z"));
  ledger=reconcileRoomMoveLedger(ledger,snapshot("b","2026-09-05T12:00:00.000Z"));
  const next=reconcileRoomMoveLedger(ledger,snapshot("a","2026-09-05T11:30:00.000Z"));
  expect(next.moves).toHaveLength(1);expect(next.assignments["repeat-move"].units[0].roomID).toBe("b");
 });
});
