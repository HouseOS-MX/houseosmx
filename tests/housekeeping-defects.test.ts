import {describe,expect,it} from "vitest";
import {activeBlockingTurnoverDefects,defectSeverity,validateTurnoverDefect} from "@/domain/housekeeping-defects";
import type {MaintenanceTicket} from "@/domain/tools";

const ticket=(patch:Partial<MaintenanceTicket>={}):MaintenanceTicket=>({id:"M-1",title:"Turnover defect",area:"Room 7 · Bed 1",problemClass:"OTHER_BLOCKING",severity:"CRITICAL",owner:"Maintenance",status:"OPEN",reportedAt:"2026-09-05T08:00:00.000Z",due:"2026-09-05T14:00:00.000Z",detail:"Lock does not latch",evidence:[],sourceWorkId:"turnover-1",sourceRequirementId:"REQ-1",defectImpact:"BLOCKING",...patch});

describe("turnover defects",()=>{
 it("treats every blocking defect as critical maintenance",()=>{expect(defectSeverity("BLOCKING")).toBe("CRITICAL")});
 it("rejects a safety issue classified as non-blocking",()=>{expect(()=>validateTurnoverDefect({impact:"NON_BLOCKING",problemClass:"SAFETY",detail:"Loose live wire"})).toThrow(/must be classified BLOCKING/)});
 it("allows cosmetic defects to remain non-blocking",()=>{expect(validateTurnoverDefect({impact:"NON_BLOCKING",problemClass:"COSMETIC",detail:"Small paint chip"}).severity).toBe("NORMAL")});
 it("blocks READY only while the linked blocking maintenance work remains unresolved",()=>{
  expect(activeBlockingTurnoverDefects([ticket()],"turnover-1")).toHaveLength(1);
  expect(activeBlockingTurnoverDefects([ticket({status:"VERIFIED"})],"turnover-1")).toHaveLength(0);
  expect(activeBlockingTurnoverDefects([ticket({defectImpact:"NON_BLOCKING"})],"turnover-1")).toHaveLength(0);
 });
});
