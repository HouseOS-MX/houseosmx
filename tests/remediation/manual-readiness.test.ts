import {describe,expect,it} from "vitest";
import {manualReadinessView,manualReadinessWriteError} from "@/domain/manual-readiness-boundary";
import {withRuntimeStateCollections} from "@/domain/runtime-state-compat";
import {sharedWriteBoundaryError} from "@/server/shared-write-boundary";
describe("manual READY containment",()=>{
 it("never treats a legacy manual label as verified physical release",()=>{
  const source={rooms:{r1:"READY",r2:"BLOCKED"},roomControls:{r1:{status:"READY",actor:"Manager",changedAt:"2026-09-05T10:00:00Z",reason:"Manual label"}}};
  const view=manualReadinessView(source.rooms,source.roomControls);expect(view.rooms).toEqual({r1:"INSPECTION_DUE",r2:"BLOCKED"});expect(view.roomControls.r1).toMatchObject({status:"INSPECTION_DUE",legacyManualStatus:"READY",actor:"Manager"});expect(source.rooms.r1).toBe("READY");expect(source.roomControls.r1.reason).toBe("Manual label");
 });
 it("does not silently rewrite canonical historical House state during schema normalization",()=>{expect(withRuntimeStateCollections({rooms:{r:"READY"}})).toMatchObject({rooms:{r:"READY"}});});
 it("blocks new READY values through generic snapshots, including forged inspection metadata",()=>{
  for(const state of [{rooms:{r:"READY"}},{roomControls:{r:{status:"READY",verifiedBy:"invented",reason:"override"}}}])expect(sharedWriteBoundaryError("house",{},state)).toMatch(/Manual READY/);
 });
 it("allows conservative holds and inspection requests without inventing emergency authority",()=>{expect(manualReadinessWriteError({}, {rooms:{r:"BLOCKED"},roomControls:{r:{status:"INSPECTION_DUE"}}})).toBeNull();});
 it("preserves unrelated partial edits and existing unchanged raw history",()=>{const before={rooms:{r:"READY"}};expect(manualReadinessWriteError(before,{eventPreflight:{x:"READY"}})).toBeNull();expect(manualReadinessWriteError(before,before)).toBeNull();});
});

import {hasPhysicalReadyProof,manualReadinessStatus} from "@/domain/manual-readiness-boundary";
import {TURNOVER_ACCEPTANCE_CRITERIA,TURNOVER_VERIFIED_READY_STANDARD} from "@/domain/turnover-acceptance";
import type {CloudbedsWorkItem,CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {readFileSync} from "node:fs";
const item={id:"bed-work",kind:"TURNOVER",roomID:"bed-1",assignmentChangedAt:"2026-09-05T10:00:00Z"} as CloudbedsWorkItem;
const state:CloudbedsWorkState={status:"VERIFIED",evidence:[],startedById:"cleaner",submittedById:"cleaner",verifiedById:"verifier",updatedAt:"2026-09-05T11:00:00Z",acceptance:{standard:TURNOVER_VERIFIED_READY_STANDARD,criteria:TURNOVER_ACCEPTANCE_CRITERIA.map(row=>row.id),verifiedAt:"2026-09-05T11:00:00Z",verifiedBy:"Front Desk"}};
describe("physical READY display proof",()=>{
 it("requires a complete independent acceptance record, not just a status string",()=>{expect(hasPhysicalReadyProof(item,state)).toBe(true);expect(hasPhysicalReadyProof(item,{status:"VERIFIED",evidence:[]})).toBe(false);expect(hasPhysicalReadyProof(item,{...state,verifiedById:"cleaner"})).toBe(false);});
 it("does not transfer proof across a later demand or accept newer metadata as newer inspection",()=>{expect(hasPhysicalReadyProof({...item,assignmentChangedAt:"2026-09-05T12:00:00Z"},{...state,updatedAt:"2026-09-05T13:00:00Z"})).toBe(false);});
 it("an occupied, held or blocked bed is not available merely because earlier cleaning passed",()=>{for(const flags of [{roomOccupied:true},{roomBlocked:true},{workReleased:false}])expect(hasPhysicalReadyProof({...item,...flags},state)).toBe(false);expect(hasPhysicalReadyProof(item,state,true)).toBe(false);});
 it("applies common release-proof checking to all three physical house-map surfaces",()=>{for(const file of ["src/components/FrontDeskCommand311.tsx","src/app/operations/overview/page.tsx","src/app/operations/rooms/page.tsx"])expect(readFileSync(file,"utf8")).toContain("hasPhysicalReadyProof(");expect(manualReadinessStatus("READY")).toBe("INSPECTION_DUE");});
});
