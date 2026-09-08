import {beforeEach,describe,it,expect,vi} from "vitest";
import type {Requirement} from "@/domain/requirement";
const f=vi.hoisted(()=>({rows:new Map<string,Requirement>(),events:[] as unknown[],failAt:0,writes:0,house:{} as Record<string,unknown>,revision:1,tools:{} as Record<string,unknown>}));
vi.mock("@/server/house-store",()=>({getSharedDocument:async(scope:string)=>({revision:f.revision,state:scope==="house"?f.house:f.tools}),saveSharedDocument:async(_scope:string,state:Record<string,unknown>,revision:number)=>{if(revision!==f.revision)return{ok:false};f.house=state;f.revision++;return{ok:true,document:{state,revision:f.revision}};}}));
vi.mock("@/server/binding-store",()=>({getRequirementByKey:async(key:string)=>f.rows.get(key),listRequirements:async()=>[...f.rows.values()],upsertRequirement:async(row:Requirement)=>{f.writes++;if(f.writes===f.failAt)throw new Error("Synthetic temporary persistence failure");f.rows.set(row.key,structuredClone(row));return row;},appendOperationalEvent:async(row:unknown)=>{f.events.push(row);}}));
vi.mock("@/server/cloudbeds-operations",()=>({getCloudbedsOperationsQueue:async()=>{throw new Error("Synthetic source not needed for this regression");}}));
vi.mock("@/server/cloudbeds-sync",()=>({getCanonicalCloudbedsToday:async()=>({data:{date:"2026-09-07",inHouse:[],housekeeping:[]}})}));
vi.mock("@/server/requirement-lifecycle-store",()=>({getRequirementLifecycleControl:async()=>null,listRequirementLifecycleControls:async()=>[]}));
import {reconcileRequirements,evaluateRequirementEscalation} from "@/server/requirement-engine";
import {applyRequirementLifecycle,emptyRequirementLifecycle} from "@/domain/requirement-lifecycle";
import {RequirementReadinessError} from "@/domain/requirement-readiness";
import {applyRequirementLifecycleAction} from "@/server/requirement-lifecycle-service";
beforeEach(()=>{f.rows.clear();f.events=[];f.failAt=0;f.writes=0;f.revision=1;f.house={operatingDate:"2026-09-07",tasks:[],exceptions:[1,2].map((n)=>({id:`EX-GUEST-gi-${Date.parse(`2026-09-07T19:3${n}:00Z`)}`,kind:"GUEST",sourceRef:`SYNTHETIC-${n}`,title:"Synthetic case",detail:"Synthetic only",outcome:"Resolve",owner:"Front Desk",status:"OPEN",createdAt:`01:3${n} PM`})),guestCases:[],handovers:[],eventItems:[],rooms:{},roomControls:{},standardAudits:[]};f.tools={standards:[],checklists:[]};});
describe("partial reconciliation retries",()=>{
 it("preserves earlier writes and creates no duplicate Requirements/events on stale retries",async()=>{f.failAt=2;await expect(reconcileRequirements()).rejects.toThrow("Synthetic temporary");expect(f.rows.size).toBe(1);const first=[...f.rows.values()][0];first.policy.checklistId="SYNTHETIC-CHECKLIST";f.tools.checklists=[{id:"SYNTHETIC-CHECKLIST",status:"PUBLISHED",items:[{id:"SYNTHETIC-ITEM",task:"Synthetic task",outcome:"Synthetic result",criteria:[],evidence:"NONE",verification:"INDEPENDENT"}]}];f.failAt=0;await reconcileRequirements();expect(f.house.tasks).toHaveLength(1);const events=f.events.length;expect(f.rows.size).toBe(2);expect(f.rows.get(first.key)?.id).toBe(first.id);f.house.operatingDate="2026-09-09";await reconcileRequirements();expect(f.rows.size).toBe(2);expect(f.events.length).toBe(events);expect(f.house.tasks).toHaveLength(1);expect(f.rows.get(first.key)?.createdAt).toBe("2026-09-07T19:31:00.000Z");});
 it("fails before the invalid Requirement write without storing display times",async()=>{(f.house.exceptions as Array<Record<string,unknown>>)[1].createdAt="invalid";await expect(reconcileRequirements()).rejects.toThrow("source time");expect(f.rows.size).toBe(0);});
});

const sources=()=>f.house.exceptions as Array<Record<string,unknown>>;
describe("ambiguous legacy deadline quarantine",()=>{
 it("preserves bare Today, recovers creation, and saves independent valid sources",async()=>{
  sources()[0].deadline="Today";sources()[1].deadline="2026-09-08T18:00:00Z";
  await expect(reconcileRequirements()).rejects.toThrow(RequirementReadinessError);
  const rows=[...f.rows.values()];expect(rows).toHaveLength(2);
  expect(rows[0].createdAt).toBe("2026-09-07T19:31:00.000Z");expect(rows[0].deadline).toBeUndefined();
  expect(rows[0].policy.deadlineIssue).toMatchObject({rawDeadline:"Today",sourceRef:sources()[0].id,status:"UNRESOLVED"});
  expect(rows[1].deadline).toBe("2026-09-08T18:00:00Z");expect(sources()[0].deadline).toBe("Today");
 });
 it("retains existing date-anchored Today-with-clock behavior",async()=>{
  sources()[0].deadline="Today 01:30 PM";await reconcileRequirements();
  expect([...f.rows.values()][0].deadline).toBe("2026-09-07T19:30:00.000Z");
  expect([...f.rows.values()][0].policy.deadlineIssue).toBeUndefined();
 });
 it("preserves resolved source status while still reporting incomplete history",async()=>{
  sources()[0].deadline="Today";sources()[0].status="RESOLVED";
  await expect(reconcileRequirements()).rejects.toThrow(String(sources()[0].id));
  expect([...f.rows.values()][0].status).toBe("VERIFIED");
 });
 it("reports all ambiguous source references",async()=>{
  sources().forEach(x=>x.deadline="Today");
  const error=await reconcileRequirements().catch(e=>e) as RequirementReadinessError;
  expect(error.issues.map(x=>x.sourceRef)).toEqual(sources().map(x=>x.id));expect(f.rows.size).toBe(2);
 });
 it("retries without duplicate Requirements, writes or events",async()=>{
  sources()[0].deadline="Today";await reconcileRequirements().catch(()=>{});
  const ids=[...f.rows.values()].map(x=>x.id),events=f.events.length,writes=f.writes;
  f.house.operatingDate="2026-10-12";
  await expect(reconcileRequirements()).rejects.toThrow(RequirementReadinessError);
  expect([...f.rows.values()].map(x=>x.id)).toEqual(ids);expect(f.events).toHaveLength(events);expect(f.writes).toBe(writes);
 });
 it("disables overdue/escalation even with a stale deadline or old lifecycle override",async()=>{
  sources()[0].deadline="Today";await reconcileRequirements().catch(()=>{});
  const row=[...f.rows.values()][0];row.deadline="2020-01-01T00:00:00Z";
  row.policy.escalationPolicy=[{afterMinutes:0,level:"OWNER",notify:["Owner"]}];
  expect(evaluateRequirementEscalation(row)).toMatchObject({level:"NONE",overdueMinutes:null,notify:[]});
  const control={...emptyRequirementLifecycle(row.id),deadlineOverride:{originalDeadline:null,deadline:"2020-02-01T00:00:00Z",approvedAt:"2020-01-01T00:00:00Z",approvedBy:"Synthetic",reason:"Old override",wasAlreadyLate:false}};
  expect(applyRequirementLifecycle(row,control).deadline).toBeUndefined();
 });
 it("keeps invalid creation errors distinct and identifies the source",async()=>{
  sources()[0].createdAt="invalid";sources()[0].deadline="Today";
  const error=await reconcileRequirements().catch(e=>e);
  expect(error.code).toBe("INVALID_CREATION_TIMESTAMP");expect(error.sourceRef).toBe(sources()[0].id);
 });
 it("clears stale derived task due times without changing submitted work or duplicating it",async()=>{
  await reconcileRequirements();const row=[...f.rows.values()][0];
  f.house.tasks=[{id:"synthetic-task",source:"REQUIREMENT",requirementId:row.id,status:"SUBMITTED",dueAt:"2020-01-01T00:00:00Z",evidence:["synthetic-evidence"]}];
  sources()[0].deadline="Today";await expect(reconcileRequirements()).rejects.toThrow(RequirementReadinessError);
  expect(f.house.tasks).toEqual([{id:"synthetic-task",source:"REQUIREMENT",requirementId:row.id,status:"SUBMITTED",dueAt:"",evidence:["synthetic-evidence"]}]);
 });
 it("rejects an ordinary extension rather than falsely resolving the historical deadline",async()=>{
  sources()[0].deadline="Today";await reconcileRequirements().catch(()=>{});const row=[...f.rows.values()][0],events=f.events.length;
  await expect(applyRequirementLifecycleAction(row.id,{type:"EXTEND_DEADLINE",deadline:"2026-09-09T18:00:00Z",reason:"Synthetic correction"},{id:"synthetic-manager",name:"Synthetic Manager"})).rejects.toThrow("audited historical deadline resolution");
  expect(f.events).toHaveLength(events);expect(f.rows.get(row.key)?.deadline).toBeUndefined();
 });
 it("clears a previously calculable canonical deadline without reopening terminal work",async()=>{
  sources()[0].status="RESOLVED";sources()[0].deadline="2026-09-08T18:00:00Z";await reconcileRequirements();
  sources()[0].deadline="Today";await expect(reconcileRequirements()).rejects.toThrow(RequirementReadinessError);
  expect([...f.rows.values()][0]).toMatchObject({status:"VERIFIED",policy:{deadlineIssue:{rawDeadline:"Today"}}});
  expect([...f.rows.values()][0].deadline).toBeUndefined();
 });
});
