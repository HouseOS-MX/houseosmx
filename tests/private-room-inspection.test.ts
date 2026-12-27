import {describe, expect, it} from "vitest";
import {PRIVATE_ROOM_CRITERIA, PRIVATE_ROOM_SECTIONS} from "@/domain/private-room-inspection";
import {turnoverStandardFor} from "@/domain/turnover-room-standard";
import {createTurnoverAcceptanceRecord, turnoverAcceptanceRecord, TURNOVER_ACCEPTANCE_CRITERIA, TURNOVER_VERIFIED_READY_STANDARD, PRIVATE_ROOM_STANDARD} from "@/domain/turnover-acceptance";

const ids=PRIVATE_ROOM_CRITERIA.map(check=>check.id);
const original=TURNOVER_ACCEPTANCE_CRITERIA.map(check=>check.id);
const at="2026-12-27T18:00:00Z";

describe("private-room inspections",()=>{
 it("selects only the six Apapacho private rooms, including exact label fallback",()=>{
  for(let n=1;n<=27;n++){
   const expected=[1,3,18,22,26,27].includes(n)?PRIVATE_ROOM_STANDARD:TURNOVER_VERIFIED_READY_STANDARD;
   expect(turnoverStandardFor({roomID:"synthetic",roomName:null,houseRoomId:"room-"+n})).toBe(expected);
   expect(turnoverStandardFor({roomID:"synthetic",roomName:n+" - unit"})).toBe(expected);
  }
 });
 it("requires 23 water-free bathroom checks and 32 bedroom checks",()=>{
  expect(PRIVATE_ROOM_SECTIONS.map(s=>s.groups.map(g=>g.checks.length).reduce((a,b)=>a+Number(b),0))).toEqual([23,32]);
  expect(new Set(ids).size).toBe(55);
  expect(PRIVATE_ROOM_CRITERIA.map(c=>c.label).join(" ")).not.toMatch(/flush|run (the )?water|water pressure|hot water/i);
  for(const id of ids){
   const partial=ids.filter(other=>other!==id);
   expect(()=>createTurnoverAcceptanceRecord([...partial,partial[0]],"Inspector",at,PRIVATE_ROOM_STANDARD)).toThrow();
  }
 });
 it("keeps historical checks intact and rejects incomplete or mislabeled records",()=>{
  const past=createTurnoverAcceptanceRecord(original,"Inspector",at);
  const current=createTurnoverAcceptanceRecord(ids,"Inspector",at,PRIVATE_ROOM_STANDARD);
  expect(turnoverAcceptanceRecord(past)?.criteria).toEqual(original);
  expect(original).toHaveLength(12);
  expect(turnoverAcceptanceRecord(current)?.criteria).toEqual(ids);
  expect(turnoverAcceptanceRecord({...current,criteria:ids.slice(1)})).toBeNull();
  expect(turnoverAcceptanceRecord({...current,criteria:original})).toBeNull();
  expect(turnoverAcceptanceRecord({...past,criteria:ids})).toBeNull();
 });
});
