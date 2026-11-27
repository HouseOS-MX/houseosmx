import {projectSharedRead} from './helpers/project-shared-read';
import {beforeEach,describe,it,expect,vi} from "vitest";
import type {Requirement} from "@/domain/requirement";
const f=vi.hoisted(()=>({rows:new Map<string,Requirement>(),events:[] as unknown[],reads:0,failAt:0,writes:0,house:{} as Record<string,unknown>,revision:1,cloudError:null as Error|null,tools:{} as Record<string,unknown>,receipt:null as Record<string,unknown>|null}));
vi.mock("@/server/house-store",()=>({readSharedDocumentFields:async(scope:string,fields:readonly string[])=>projectSharedRead(await (async(scope:string)=>({revision:f.revision,state:scope==="house"?f.house:f.tools}))(scope),fields),storageMode:()=> 'sqlite',sessionUser:async()=>({id:"synthetic-owner"}),getSharedDocument:async(scope:string)=>({revision:f.revision,state:scope==="house"?f.house:f.tools}),saveFrontDeskHouseChanges:async(doc:{revision:number},state:Record<string,unknown>)=>{if(doc.revision!==f.revision)return{ok:false};f.house=state;f.revision++;return{ok:true};},saveSharedDocument:async(scope:string,state:Record<string,unknown>,revision:number)=>{if(revision!==f.revision)return{ok:false};if(scope==="house")f.house=state;f.revision++;return{ok:true,document:{state,revision:f.revision}};}}));
vi.mock("@/server/binding-store",()=>({getRequirementById:async(id:string)=>[...f.rows.values()].find(row=>row.id===id)||null,getRequirementByKey:async(key:string)=>{f.reads++;return f.rows.get(key)},listAllRequirements:async()=>[...f.rows.values()],upsertRequirement:async(row:Requirement)=>{f.writes++;if(f.writes===f.failAt)throw new Error("Synthetic temporary persistence failure");f.rows.set(row.key,structuredClone(row));return row;},appendOperationalEvent:async(row:unknown)=>{f.events.push(row);}}));
vi.mock("@/server/cloudbeds-operations",()=>({getCloudbedsOperationsQueue:async()=>{if(f.cloudError)throw f.cloudError;return {date:"2026-09-07",turnover:[],arrivalReadiness:[]};}}));
vi.mock("@/server/cloudbeds-sync",()=>({getCanonicalCloudbedsToday:async()=>({sync:{freshness:"LIVE"},data:{date:"2026-09-07",inHouse:[],departures:[],housekeeping:[]}})}));
vi.mock("@/server/requirement-lifecycle-store",()=>({getRequirementLifecycleControl:async()=>null,listRequirementLifecycleControls:async()=>[]}));
import {reconcileRequirements,reconcileRequirementsWithReadiness,evaluateRequirementEscalation} from "@/server/requirement-engine";
import {applyRequirementLifecycle,emptyRequirementLifecycle} from "@/domain/requirement-lifecycle";

import {applyRequirementLifecycleAction} from "@/server/requirement-lifecycle-service";
import * as bindingStore from '@/server/binding-store';
import {apapachoFrontDeskLiveStandards} from '@/config/properties/apapacho-front-desk-live-standards';
import {activeRequirement} from '@/domain/requirement';
beforeEach(()=>{f.cloudError=null;f.rows.clear();f.events=[];f.failAt=0;f.writes=0;f.revision=1;f.house={operatingDate:"2026-09-07",tasks:[],exceptions:[1,2].map((n)=>({id:`EX-GUEST-gi-${Date.parse(`2026-09-07T19:3${n}:00Z`)}`,kind:"GUEST",sourceRef:`SYNTHETIC-${n}`,title:"Synthetic case",detail:"Synthetic only",outcome:"Resolve",owner:"Front Desk",status:"OPEN",createdAt:`01:3${n} PM`})),guestCases:[],auditTrail:[],handovers:[],eventItems:[],rooms:{},roomControls:{},standardAudits:[]};f.tools={standards:[],checklists:[]};});
describe('late checkout routine reconciliation',()=>{
 const incident=()=>({id:'FD-AUTO-LATE-2026-09-07-LOCAL:UNIT',time:'2026-09-07T19:31:00Z',guest:'Synthetic local case',category:'Late checkout',severity:'medium',detail:'Synthetic overdue departure',guestOwner:'Reception',opsOwner:'Reception',status:'OPEN',followUpStatus:'NOT_REQUIRED',guestOutcome:'UNKNOWN'});
 it('retires existing routine work once, preserving all rows, tasks and evidence after reload',async()=>{
  f.house.exceptions=[];f.tools.standards=apapachoFrontDeskLiveStandards;
  // Build the previous governed requirement, then return the case to routine.
  f.house.guestCases=[{...incident(),severity:'high'}];await reconcileRequirementsWithReadiness();
  const original=[...f.rows.values()][0];original.priority='NORMAL';original.evidenceIds=['prior-evidence'];
  f.house.tasks=[{id:'old-task',requirementId:original.id,status:'OPEN',evidence:['prior-task-evidence']}];
  f.house.guestCases=[{...incident(),status:'RESOLVED',followUpStatus:'COMPLETED',followUpNote:'Cloudbeds no longer reports the overdue departure condition.'}];
  const taskHistory=JSON.stringify(f.house.tasks),eventCount=f.events.length;
  const read=vi.spyOn(bindingStore,'listAllRequirements').mockImplementation(async(input={})=>[...f.rows.values()].filter(row=>!input.activeOnly||activeRequirement(row)));
  await reconcileRequirementsWithReadiness();expect(f.rows.size).toBe(1);expect(f.rows.get(original.key)?.status).toBe('SUPERSEDED');expect(f.rows.get(original.key)?.evidenceIds).toEqual(['prior-evidence']);expect(JSON.stringify(f.house.tasks)).toBe(taskHistory);expect(f.events.length).toBe(eventCount+1);
  const writes=f.writes;await reconcileRequirementsWithReadiness();expect(f.writes).toBe(writes);expect(f.rows.size).toBe(1);read.mockRestore();
 });
 it('creates no new requirement/checklist for routine events, but retains material work',async()=>{
  f.house.exceptions=[];f.tools.standards=apapachoFrontDeskLiveStandards;f.house.guestCases=[incident()];
  await reconcileRequirementsWithReadiness();expect(f.rows.size).toBe(0);expect(f.house.tasks).toEqual([]);
  f.house.guestCases=[{...incident(),containment:true}];await reconcileRequirementsWithReadiness();expect(f.rows.size).toBe(1);expect(activeRequirement([...f.rows.values()][0])).toBe(true);
 });
 it('does not retire a requirement that gained a material obligation after the batch read',async()=>{
  f.house.exceptions=[];f.tools.standards=apapachoFrontDeskLiveStandards;
  f.house.guestCases=[{...incident(),severity:'high'}];await reconcileRequirementsWithReadiness();
  const row=[...f.rows.values()][0];row.priority='NORMAL';
  f.house.guestCases=[{...incident(),status:'RESOLVED',followUpStatus:'COMPLETED',followUpNote:'Cloudbeds no longer reports the overdue departure condition.'}];
  const read=vi.spyOn(bindingStore,'getRequirementByKey').mockImplementationOnce(async key=>{
   const current=f.rows.get(key)!;current.priority='HIGH';current.relatedRequirementIds=['unresolved-turnover'];return current;
  });
  await reconcileRequirementsWithReadiness();expect(activeRequirement(f.rows.get(row.key)!)).toBe(true);
  expect(f.rows.get(row.key)?.relatedRequirementIds).toEqual(['unresolved-turnover']);read.mockRestore();
 });
});
describe("partial reconciliation retries",()=>{
 it("preserves earlier writes and creates no duplicate Requirements/events on stale retries",async()=>{f.failAt=2;await expect(reconcileRequirements()).rejects.toThrow("Synthetic temporary");expect(f.rows.size).toBe(1);const first=[...f.rows.values()][0];first.policy.checklistId="SYNTHETIC-CHECKLIST";f.tools.checklists=[{id:"SYNTHETIC-CHECKLIST",status:"PUBLISHED",items:[{id:"SYNTHETIC-ITEM",task:"Synthetic task",outcome:"Synthetic result",criteria:[],evidence:"NONE",verification:"INDEPENDENT"}]}];f.failAt=0;await reconcileRequirements();expect(f.house.tasks).toHaveLength(1);const events=f.events.length;expect(f.rows.size).toBe(2);expect(f.rows.get(first.key)?.id).toBe(first.id);f.house.operatingDate="2026-09-09";await reconcileRequirements();expect(f.rows.size).toBe(2);expect(f.events.length).toBe(events);expect(f.house.tasks).toHaveLength(1);expect(f.rows.get(first.key)?.createdAt).toBe("2026-09-07T19:31:00.000Z");});
 it("fails before the invalid Requirement write without storing display times",async()=>{(f.house.exceptions as Array<Record<string,unknown>>)[1].createdAt="invalid";expect((await reconcileRequirementsWithReadiness()).issues[0].code).toBe("UNRESOLVED_CREATION_TIMESTAMP");expect(f.rows.size).toBe(1);});
});

const sources=()=>f.house.exceptions as Array<Record<string,unknown>>;
describe('reconciliation read profile',()=>{
 it('does not rewrite verified JSONB facts merely because object keys were reordered',async()=>{
  f.house.exceptions=[];
  f.house.guestCases=[{id:'SYNTHETIC-JSONB',time:'2026-09-07T12:00:00Z',guest:'Synthetic guest',category:'Service',detail:'Synthetic only',status:'RESOLVED',guestOwner:'Reception',guestOutcome:'RECOVERED',operationalOutcome:'RESTORED',followUpStatus:'COMPLETED',followUpHistory:[{at:'2026-09-07T13:00:00Z',actor:'Synthetic verifier',outcome:'RECOVERED',note:'Confirmed'}]}];
  await reconcileRequirementsWithReadiness();
  const reorder=(value:unknown):unknown=>Array.isArray(value)?value.map(reorder):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).reverse().map(([k,v])=>[k,reorder(v)])):value;
  for(const [key,row] of f.rows)f.rows.set(key,reorder(JSON.parse(JSON.stringify(row))) as Requirement);
  const before=JSON.stringify([...f.rows.values()]),writes=f.writes,events=f.events.length;
  await reconcileRequirementsWithReadiness();await reconcileRequirementsWithReadiness();
  expect(f.writes).toBe(writes);expect(f.events).toHaveLength(events);expect(JSON.stringify([...f.rows.values()])).toBe(before);
 });
 it('profiles unchanged full-volume candidates without duplicate writes',async()=>{
  f.house.exceptions=Array.from({length:64},(_,n)=>({id:`SYNTHETIC-PERF-${n}`,kind:'EVENT',sourceRef:`SYNTHETIC-PERF-${n}`,title:'Synthetic valid work',detail:'Synthetic only',outcome:'Resolve',owner:'Front Desk',status:'OPEN',createdAt:'2026-09-07T19:31:00Z'}));
  await reconcileRequirementsWithReadiness();f.reads=0;const writes=f.writes,events=f.events.length;
  await reconcileRequirementsWithReadiness();
  console.info('RECONCILIATION_READ_PROFILE',JSON.stringify({candidates:64,pointReads:f.reads,writes:f.writes-writes}));
  expect(f.reads).toBe(0);expect(f.writes).toBe(writes);expect(f.events).toHaveLength(events);expect(f.rows.size).toBe(64);
 });
 it('re-reads changed rows and preserves concurrent terminal verification and evidence',async()=>{
  await reconcileRequirementsWithReadiness();sources()[0].title='Changed observation';
  const read=vi.spyOn(bindingStore,'getRequirementByKey').mockImplementationOnce(async key=>{
   const row=f.rows.get(key)!;row.status='VERIFIED';row.evidenceIds=['SYNTHETIC-CONCURRENT-EVIDENCE'];
   row.verification={result:'VERIFIED',verifiedAt:'2026-09-07T20:00:00Z',verifiedBy:'Synthetic independent verifier'};return row;
  });
  const writes=f.writes;await reconcileRequirementsWithReadiness();expect(read).toHaveBeenCalledTimes(1);
  const row=[...f.rows.values()][0];expect(row.status).toBe('VERIFIED');expect(row.evidenceIds).toContain('SYNTHETIC-CONCURRENT-EVIDENCE');expect(f.writes).toBe(writes);read.mockRestore();
 });
 it('falls back to a fresh key read for rows outside the batch window',async()=>{
  await reconcileRequirementsWithReadiness();const ids=[...f.rows.values()].map(x=>x.id);f.reads=0;
  vi.spyOn(bindingStore,'listAllRequirements').mockResolvedValueOnce([]);
  await reconcileRequirementsWithReadiness();expect(f.reads).toBe(2);expect([...f.rows.values()].map(x=>x.id)).toEqual(ids);vi.restoreAllMocks();
 });
 it('preserves duplicate-key source ordering without duplicate rows or events',async()=>{
  f.house.exceptions=[sources()[0],{...sources()[0]}];await reconcileRequirementsWithReadiness();expect(f.rows.size).toBe(1);expect(f.events).toHaveLength(1);
 });
 it('does not downgrade batch storage failure to incomplete readiness',async()=>{
  vi.spyOn(bindingStore,'listAllRequirements').mockRejectedValueOnce(new Error('Synthetic batch storage failure'));
  await expect(reconcileRequirementsWithReadiness()).rejects.toThrow('Synthetic batch storage failure');expect(f.writes).toBe(0);vi.restoreAllMocks();
 });
});
describe("ambiguous legacy deadline quarantine",()=>{
 it("preserves bare Today, recovers creation, and saves independent valid sources",async()=>{
  sources()[0].deadline="Today";sources()[1].deadline="2026-09-08T18:00:00Z";
  expect((await reconcileRequirementsWithReadiness()).readiness).toBe("INCOMPLETE");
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
  expect((await reconcileRequirementsWithReadiness()).message).toContain(String(sources()[0].id));
  expect([...f.rows.values()][0].status).toBe("VERIFIED");
 });
 it("reports all ambiguous source references",async()=>{
  sources().forEach(x=>x.deadline="Today");
  const error=await reconcileRequirementsWithReadiness();
  expect(error.issues.map(x=>x.sourceRef)).toEqual(sources().map(x=>x.id));expect(f.rows.size).toBe(2);
 });
 it("retries without duplicate Requirements, writes or events",async()=>{
  sources()[0].deadline="Today";await reconcileRequirements().catch(()=>{});
  const ids=[...f.rows.values()].map(x=>x.id),events=f.events.length,writes=f.writes;
  f.house.operatingDate="2026-10-12";
  expect((await reconcileRequirementsWithReadiness()).readiness).toBe("INCOMPLETE");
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
  const result=await reconcileRequirementsWithReadiness();
  expect(result.issues[0]).toMatchObject({code:"UNRESOLVED_CREATION_TIMESTAMP",sourceRef:sources()[0].id,rawCreation:"invalid"});
 });
 it("clears stale derived task due times without changing submitted work or duplicating it",async()=>{
  await reconcileRequirements();const row=[...f.rows.values()][0];
  f.house.tasks=[{id:"synthetic-task",source:"REQUIREMENT",requirementId:row.id,status:"SUBMITTED",dueAt:"2020-01-01T00:00:00Z",evidence:["synthetic-evidence"]}];
  sources()[0].deadline="Today";expect((await reconcileRequirementsWithReadiness()).readiness).toBe("INCOMPLETE");
  expect(f.house.tasks).toEqual([{id:"synthetic-task",source:"REQUIREMENT",requirementId:row.id,status:"SUBMITTED",dueAt:"",evidence:["synthetic-evidence"]}]);
 });
 it("rejects an ordinary extension rather than falsely resolving the historical deadline",async()=>{
  sources()[0].deadline="Today";await reconcileRequirements().catch(()=>{});const row=[...f.rows.values()][0],events=f.events.length;
  await expect(applyRequirementLifecycleAction(row.id,{type:"EXTEND_DEADLINE",deadline:"2026-09-09T18:00:00Z",reason:"Synthetic correction"},{id:"synthetic-manager",name:"Synthetic Manager"})).rejects.toThrow("audited historical deadline resolution");
  expect(f.events).toHaveLength(events);expect(f.rows.get(row.key)?.deadline).toBeUndefined();
 });
 it("clears a previously calculable canonical deadline without reopening terminal work",async()=>{
  sources()[0].status="RESOLVED";sources()[0].deadline="2026-09-08T18:00:00Z";await reconcileRequirements();
  sources()[0].deadline="Today";expect((await reconcileRequirementsWithReadiness()).readiness).toBe("INCOMPLETE");
  expect([...f.rows.values()][0]).toMatchObject({status:"VERIFIED",policy:{deadlineIssue:{rawDeadline:"Today"}}});
  expect([...f.rows.values()][0].deadline).toBeUndefined();
 });
});

vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"synthetic"})})}));
vi.mock("@/server/cloudbeds-front-desk-source",()=>({getCloudbedsFrontDeskArrivalWindow:async()=>({arrivals:[],asOf:"2026-09-07T20:00:00Z"})}));
vi.mock("@/server/guest-data-completeness-control",()=>({refreshGuestDataCompletenessControl:async()=>{}}));
vi.mock("@/server/guest-birthday-preparation-control",()=>({refreshBirthdayPreparationControls:async()=>{}}));
vi.mock("@/server/operating-mode",()=>({readOperatingMode:async()=>({state:{mode:"LIVE"}})}));
vi.mock("@/server/requirement-lifecycle-reconciler",()=>({reconcileRequirementLifecycleControls:async()=>({controls:{}})}));
vi.mock("@/server/access-control",()=>({userHasPermissionResolved:async()=>true,resolvedAccessProfileForUser:async()=>({id:"synthetic",label:"Synthetic Front Desk",mode:"USER",permissions:["FRONT_DESK_VIEW"],properties:["8335835769864192"]})}));
import {POST as automate} from "@/app/api/front-desk/automation/route";
import {runFrontDeskAutomation} from '@/server/front-desk-automation';
vi.mock('@/server/scheduled-operational-status',()=>({readScheduledOperationalReceipt:async()=>f.receipt}));
beforeEach(()=>{f.receipt=null});
const produce=async()=>{const value=await runFrontDeskAutomation();f.receipt={state:'CURRENT',confirmedAt:'2026-09-07T20:00:00Z',value};return value};
import {GET as controlQueue} from "@/app/api/control/queue/route";
describe("real readiness producer followed by saved HTTP retrieval with synthetic stores",()=>{
 it.each([1,2])("completes automation and reads canonical queue with %s quarantined source(s)",async(count)=>{
  for(let i=0;i<count;i++)sources()[i].deadline="Today";
  if(count===1)sources()[1].deadline="2026-09-08T18:00:00Z";
  await produce();const response=await automate(),body=await response.json();
  expect(response.status,JSON.stringify(body)).toBe(200);expect(body).toMatchObject({ok:true,readiness:"INCOMPLETE",activeRequirements:2});
  expect(body.issues).toHaveLength(count);expect(body.message).toContain(String(sources()[0].id));
  expect(f.rows.size).toBe(2);expect([...f.rows.values()][0].deadline).toBeUndefined();
  expect(evaluateRequirementEscalation([...f.rows.values()][0])).toMatchObject({level:"NONE",overdueMinutes:null});
  const ids=[...f.rows.values()].map(x=>x.id),events=f.events.length;
  const q=await controlQueue(),queue=await q.json();expect(q.status).toBe(200);
  expect(queue).toMatchObject({ok:true,readiness:"INCOMPLETE"});expect(queue.items).toHaveLength(2);expect(queue.issues).toHaveLength(count);
  if(count===1)expect(queue.items.find((x:any)=>x.sourceRef===sources()[1].id).deadline).toBe("2026-09-08T18:00:00Z");
  expect((await automate()).status).toBe(200);expect([...f.rows.values()].map(x=>x.id)).toEqual(ids);expect(f.events).toHaveLength(events);
 });
 it("does not downgrade missing creation timestamps in either consumer",async()=>{
  sources()[0].id="SYNTHETIC-NO-INSTANT";sources()[0].createdAt="01:30 PM";sources()[0].deadline="Today";
  await produce();const response=await automate();expect(response.status).toBe(200);expect(await response.json()).toMatchObject({ok:true,readiness:"INCOMPLETE",issues:[{code:"UNRESOLVED_CREATION_TIMESTAMP",rawCreation:"01:30 PM",sourceRef:"SYNTHETIC-NO-INSTANT"}]});
  expect((await controlQueue()).status).toBe(200);expect(f.rows.size).toBe(1);
 });
 it("retains storage failure and recovers safely on retry",async()=>{
  sources()[0].deadline="Today";f.failAt=2;
  await expect(produce()).rejects.toThrow('Synthetic temporary persistence failure');expect((await automate()).status).toBe(503);expect(f.rows.size).toBe(1);
  f.failAt=0;await produce();const response=await automate();expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ok:true,readiness:"INCOMPLETE"});expect(f.rows.size).toBe(2);
 });
});

vi.mock("@/server/room-move-store",()=>({getCloudbedsRoomMoveLedger:async()=>({moves:[]})}));

import {requirementResponseState} from "@/domain/requirement-response";
describe("creation-time quarantine",()=>{
 it("quarantines creation before a published Standard calculates its response deadline",async()=>{
  f.tools.standards=[{id:"synthetic-standard",title:"Synthetic",version:1,status:"PUBLISHED",execution:{enabled:true,trigger:"GUEST_CASE",checklistId:"synthetic-checklist",conditions:[],requiredOutcome:"Synthetic recovery",ownerFunction:"Front Desk",evidencePolicy:[],verificationPolicy:"INDEPENDENT",independentVerification:true,deadline:{source:"FIXED_OFFSET",offsetMinutes:15},escalation:[]}}];
  f.house.guestCases=[{id:"SYNTHETIC-NO-DATE-GUEST",time:"03:27 AM",category:"Noise",status:"OPEN",guest:"Synthetic",detail:"Synthetic only",guestOwner:"Front Desk"}];
  const r=await reconcileRequirementsWithReadiness();expect(r).toMatchObject({readiness:"INCOMPLETE",issues:[{code:"UNRESOLVED_CREATION_TIMESTAMP",sourceRef:"SYNTHETIC-NO-DATE-GUEST",rawCreation:"03:27 AM"}]});expect(f.rows.size).toBe(2);
 });
 it.each(["",undefined,"03:27 AM"])("never substitutes now for unanchored %s",async(raw)=>{
  sources()[0].id="SYNTHETIC-EVENT-payments";sources()[0].createdAt=raw;sources()[0].deadline="Today";
  const r=await reconcileRequirementsWithReadiness();expect(r.readiness).toBe("INCOMPLETE");expect(r.issues[0]).toMatchObject({code:"UNRESOLVED_CREATION_TIMESTAMP",rawCreation:raw??null,rawDeadline:"Today"});expect(f.rows.size).toBe(1);
  const ids=[...f.rows.values()].map(x=>x.id);await reconcileRequirements();expect([...f.rows.values()].map(x=>x.id)).toEqual(ids);
 });
 it("recovers only the deterministic minted-ID anchor and accepts full timestamps",async()=>{
  sources()[0].createdAt="03:27 AM";sources()[1].createdAt="2026-09-04T03:27:00Z";
  expect((await reconcileRequirementsWithReadiness()).readiness).toBe("COMPLETE");
  expect([...f.rows.values()].map(x=>x.createdAt)).toEqual(["2026-09-07T09:27:00.000Z","2026-09-04T03:27:00Z"]);
 });
 it("retains existing chronology/status and excludes it from timing and queue",async()=>{
  await reconcileRequirements();const row=[...f.rows.values()][0];row.status="VERIFIED";const original=structuredClone(row);
  sources()[0].createdAt="invalid";await reconcileRequirements();const retained=f.rows.get(row.key)!;
  expect({...retained,policy:original.policy}).toEqual(original);expect(retained.policy.creationIssue?.rawCreation).toBe("invalid");
  expect(requirementResponseState(retained)).toMatchObject({clockAvailable:false,breach:"CLOCK_UNAVAILABLE"});expect(evaluateRequirementEscalation({...retained,status:"OPEN"})).toMatchObject({level:"NONE",overdueMinutes:null});
  const q=await (await controlQueue()).json();expect(q.items.some((x:any)=>x.id===row.id)).toBe(false);
  const writes=f.writes;await reconcileRequirements();expect(f.writes).toBe(writes);
 });
 it("keeps multiple bad sources separate from valid canonical work",async()=>{
  sources()[0].createdAt="invalid";sources().push({...sources()[0],id:"SYNTHETIC-BAD-SECOND",createdAt:"03:27 AM",deadline:"Today"});
  const r=await reconcileRequirementsWithReadiness();expect(r.issues).toHaveLength(2);expect(f.rows.size).toBe(1);
 });
 it("does not disguise real external failure as incomplete success",async()=>{
  sources()[0].createdAt="invalid";f.cloudError=new Error("Synthetic external failure");
  expect((await automate()).status).toBe(503);expect((await controlQueue()).status).toBe(503);
 });
});

