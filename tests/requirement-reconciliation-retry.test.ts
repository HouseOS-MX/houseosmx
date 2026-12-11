import {projectSharedRead} from './helpers/project-shared-read';
import {beforeEach,describe,it,expect,vi} from "vitest";
import type {Requirement} from "@/domain/requirement";
import {operatingDateFor} from '@/domain/operating-day';
import {applyGuestRecoveryAction} from '@/domain/guest-recovery';
import type {GuestCase,TaskInstance} from '@/domain/types';
import * as pms from '@/server/cloudbeds-operations';
import * as houseStore from '@/server/house-store';
import * as lifecycle from '@/server/requirement-lifecycle-store';
const f=vi.hoisted(()=>({rows:new Map<string,Requirement>(),events:[] as unknown[],reads:0,failAt:0,writes:0,house:{} as Record<string,unknown>,revision:1,cloudError:null as Error|null,tools:{} as Record<string,unknown>,receipt:null as Record<string,unknown>|null}));
vi.mock("@/server/house-store",()=>({readSharedDocumentFields:async(scope:string,fields:readonly string[])=>projectSharedRead(await (async(scope:string)=>({revision:f.revision,state:scope==="house"?f.house:f.tools}))(scope),fields),storageMode:()=> 'sqlite',sessionUser:async()=>({id:"synthetic-owner"}),getSharedDocument:async(scope:string)=>({revision:f.revision,state:scope==="house"?f.house:f.tools}),saveFrontDeskHouseChanges:async(doc:{revision:number},state:Record<string,unknown>)=>{if(doc.revision!==f.revision)return{ok:false};f.house=state;f.revision++;return{ok:true};},saveSharedDocument:async(scope:string,state:Record<string,unknown>,revision:number)=>{if(revision!==f.revision)return{ok:false};if(scope==="house")f.house=state;f.revision++;return{ok:true,document:{state,revision:f.revision}};}}));
vi.mock("@/server/binding-store",()=>({getRequirementById:async(id:string)=>[...f.rows.values()].find(row=>row.id===id)||null,getRequirementByKey:async(key:string)=>{f.reads++;return f.rows.get(key)},listAllRequirements:async()=>[...f.rows.values()],listRequirementsBySourceRefs:async(input:{propertyId:string;source:string;sourceRefs:string[];activeOnly?:boolean})=>[...f.rows.values()].filter(row=>row.propertyId===input.propertyId&&row.source===input.source&&input.sourceRefs.includes(row.sourceRef)&&(!input.activeOnly||activeRequirement(row))),upsertRequirement:async(row:Requirement)=>{f.writes++;if(f.writes===f.failAt)throw new Error("Synthetic temporary persistence failure");f.rows.set(row.key,structuredClone(row));return row;},appendOperationalEvent:async(row:unknown)=>{f.events.push(row);}}));
vi.mock("@/server/cloudbeds-operations",()=>({getCloudbedsOperationsQueue:async()=>{if(f.cloudError)throw f.cloudError;return {date:"2026-09-07",turnover:[],arrivalReadiness:[]};}}));
vi.mock("@/server/cloudbeds-sync",()=>({getCanonicalCloudbedsToday:async()=>({sync:{freshness:"LIVE"},data:{date:"2026-09-07",inHouse:[],departures:[],housekeeping:[]}})}));
vi.mock("@/server/requirement-lifecycle-store",()=>({getRequirementLifecycleControl:async()=>null,listRequirementLifecycleControls:async()=>[]}));
import {reconcileCreatedGuestCaseRequirements,reconcileClosedGuestCaseRequirements,guestCandidates,reconcileRequirements,reconcileVerbalWarningRequirements,reconcileRequirementsWithReadiness,evaluateRequirementEscalation} from "@/server/requirement-engine";
import {applyRequirementLifecycle,emptyRequirementLifecycle} from "@/domain/requirement-lifecycle";

import {applyRequirementLifecycleAction} from "@/server/requirement-lifecycle-service";
import * as bindingStore from '@/server/binding-store';
import {apapachoFrontDeskLiveStandards} from '@/config/properties/apapacho-front-desk-live-standards';
import {activeRequirement} from '@/domain/requirement';
beforeEach(()=>{f.cloudError=null;f.rows.clear();f.events=[];f.failAt=0;f.writes=0;f.revision=1;f.house={operatingDate:"2026-09-07",tasks:[],exceptions:[1,2].map((n)=>({id:`EX-GUEST-gi-${Date.parse(`2026-09-07T19:3${n}:00Z`)}`,kind:"GUEST",sourceRef:`SYNTHETIC-${n}`,title:"Synthetic case",detail:"Synthetic only",outcome:"Resolve",owner:"Front Desk",status:"OPEN",createdAt:`01:3${n} PM`})),guestCases:[],auditTrail:[],handovers:[],eventItems:[],rooms:{},roomControls:{},standardAudits:[]};f.tools={standards:[],checklists:[]};});
it('creates and replays one complaint with the same work as full review, without polling unrelated sources',async()=>{
 const id='SYNTHETIC-CREATION';
 f.house.operatingDate=operatingDateFor();f.house.exceptions=[];
 f.house.guestCases=[{id,time:'2026-09-07T12:00:00Z',guest:'Synthetic',category:'Complaint',detail:'Report',status:'OPEN',severity:'medium',guestOutcome:'UNKNOWN',followUpStatus:'NOT_REQUIRED'}];
 await reconcileRequirements();
 const work=()=>[...f.rows.values()].map(({key,sourceRef,status,ownerFunction,requiredOutcome})=>({key,sourceRef,status,ownerFunction,requiredOutcome}));
 const expected=work();expect(expected).toHaveLength(1);
 f.rows.clear();f.events=[];
 const full=vi.spyOn(bindingStore,'listAllRequirements'),queue=vi.spyOn(pms,'getCloudbedsOperationsQueue');
 try{
  await reconcileCreatedGuestCaseRequirements(id);
  expect(work()).toEqual(expected);
  const eventCount=f.events.length;
  await reconcileCreatedGuestCaseRequirements(id);
  expect(work()).toEqual(expected);expect(f.events).toHaveLength(eventCount);
  expect(full).not.toHaveBeenCalled();expect(queue).not.toHaveBeenCalled();
 }finally{full.mockRestore();queue.mockRestore();}
});
describe('one saved desk closure',()=>{
 const id='SYNTHETIC-CLOSURE';
 const guest={id,time:'2026-09-07T12:00:00Z',guest:'Synthetic',category:'Complaint',detail:'Report',status:'WAITING_OPS',severity:'medium',guestOutcome:'UNKNOWN',followUpStatus:'NOT_REQUIRED',lifecycleVersion:2};
 beforeEach(async()=>{
  f.house.operatingDate=operatingDateFor();f.house.exceptions=[];
  f.house.guestCases=[guest,{...guest,id:'OTHER'}];
  await reconcileRequirements();
 });
 it.each(['HANDLED_AT_DESK','GUEST_CONFIRMED_RECOVERY'] as const)('matches a full review for %s without polling unrelated work',async outcome=>{
  const target=[...f.rows.values()].find(row=>row.sourceRef===id)!;
  const sibling=[...f.rows.values()].find(row=>row.sourceRef==='OTHER')!;
  const closed=applyGuestRecoveryAction(guest as GuestCase,{type:'CLOSE_GUEST_CASE',outcome,note:'Replacement provided'},'Operator','2026-09-10T18:00:00Z','operator');
  f.house.guestCases=[{...closed,lifecycleVersion:3},{...guest,id:'OTHER'}];
  const rows=structuredClone(f.rows),house=structuredClone(f.house);
  const snapshot=()=>{const {updatedAt:_,...row}=f.rows.get(target.key)!;return {row,events:f.events,tasks:f.house.tasks};};
  f.events=[];await reconcileRequirements();
  const expected=structuredClone(snapshot());
  f.rows=rows;f.house=house;f.events=[];
  const full=vi.spyOn(bindingStore,'listAllRequirements'),queue=vi.spyOn(pms,'getCloudbedsOperationsQueue');
  try{
   await reconcileClosedGuestCaseRequirements(id);
   expect(snapshot()).toEqual(expected);
   expect(f.rows.get(target.key)?.policy.guestCaseVersion).toBe(3);
   expect(f.rows.get(sibling.key)).toEqual(sibling);
   expect(full).not.toHaveBeenCalled();expect(queue).not.toHaveBeenCalled();
  }finally{full.mockRestore();queue.mockRestore();}
 });
 it('requires a full review for independently linked work',async()=>{
  const target=[...f.rows.values()].find(row=>row.sourceRef===id)!;
  f.rows.set(target.key,{...target,relatedRequirementIds:['linked']});
  f.house.guestCases=[{...guest,status:'RESOLVED',caseClosure:{outcome:'HANDLED_AT_DESK'}}];
  f.cloudError=new Error('Full review unavailable');
  await expect(reconcileClosedGuestCaseRequirements(id)).rejects.toThrow('Full review unavailable');
 });
});
describe('one saved verbal warning',()=>{
 const caseId='SYNTHETIC-WARNING',siblingId='SYNTHETIC-OTHER';
 const guest=(id:string,warned=false)=>({id,time:'2026-09-07T12:00:00Z',guest:'Same name',category:'Guest Conduct & Safety',detail:'Synthetic conduct case',status:'OPEN',severity:'low',guestOutcome:'UNKNOWN',lifecycleVersion:warned?1:0,conduct:{policyLevel:1,requiredActions:['Record the warning'],outcome:warned?'VERBAL_WARNING_RECORDED':'OPEN'}});
 beforeEach(()=>{f.house.operatingDate=operatingDateFor();f.house.exceptions=[];f.house.guestCases=[guest(caseId),guest(siblingId)];});
 it.each([false,true])('matches full canonical requirements, current work, attribution and audits (published checklist %s)',async(published)=>{
  const date=String(f.house.operatingDate);
  f.tools.scheduleAssignments=[{date,status:'PUBLISHED',function:'Front Desk',personId:'synthetic-agent'}];
  if(published){
   const base=apapachoFrontDeskLiveStandards[0];
   f.tools.standards=[{...base,id:'warning-standard',execution:{...base.execution!,conditions:[{field:'conduct.policyLevel',operator:'EQ',value:'1'}],checklistId:'warn-list'}}];
   f.tools.checklists=[{id:'warn-list',status:'PUBLISHED',items:[{id:'proof',task:'Review the recorded response',outcome:'Response verified',criteria:[],evidence:'NONE',verification:'INDEPENDENT'}]}];
  }
  await reconcileRequirements();
  const target=[...f.rows.values()].find(row=>row.sourceRef===caseId)!;
  const sibling=[...f.rows.values()].find(row=>row.sourceRef===siblingId)!;
  expect(target.assignedPersonId).toBe('synthetic-agent');
  if(published)expect(target.policy.checklistId).toBe('warn-list');
  const targetTask=(f.house.tasks as TaskInstance[]).find(task=>task.requirementId===target.id);
  if(targetTask){targetTask.status='SUBMITTED';targetTask.evidence=['synthetic-proof'];}
  else f.house.tasks=[{id:'prior-work',requirementId:target.id,status:'SUBMITTED',evidence:['synthetic-proof']}];
  f.house.guestCases=[guest(caseId,true),guest(siblingId)];
  const rows=structuredClone(f.rows),house=structuredClone(f.house);
  const compare=()=>{const {updatedAt:_,...row}=f.rows.get(target.key)!;return{row,tasks:f.house.tasks,events:f.events};};
  const full=vi.spyOn(bindingStore,'listAllRequirements'),scoped=vi.spyOn(bindingStore,'listRequirementsBySourceRefs');
  const queue=vi.spyOn(pms,'getCloudbedsOperationsQueue'),docs=vi.spyOn(houseStore,'getSharedDocument');
  try{
   f.events=[];await reconcileRequirements();
   const expected=structuredClone(compare());
   expect(full.mock.calls.length).toBeGreaterThanOrEqual(3);
   expect(queue).toHaveBeenCalled();expect(docs.mock.calls.some(([scope])=>scope==='tools')).toBe(true);
   f.rows=rows;f.house=house;f.events=[];full.mockClear();queue.mockClear();docs.mockClear();
   await reconcileVerbalWarningRequirements(caseId);
   expect(compare()).toEqual(expected);
   expect(f.rows.get(target.key)).toMatchObject({status:'WAITING_VERIFICATION',policy:{guestCaseVersion:1},evidenceIds:['synthetic-proof']});
   expect(f.rows.get(sibling.key)).toEqual(sibling);
   expect(full).not.toHaveBeenCalled();expect(queue).not.toHaveBeenCalled();
   expect(scoped.mock.calls.map(([input])=>input)).toEqual([
    {propertyId:target.propertyId,source:'GUEST',sourceRefs:[caseId],fresh:true},
    {propertyId:target.propertyId,source:'GUEST',sourceRefs:[caseId],fresh:true,activeOnly:true},
   ]);
   expect(docs.mock.calls.filter(([scope])=>scope==='house')).toHaveLength(published?1:0);
   expect(docs.mock.calls.filter(([scope])=>scope==='tools'||scope.startsWith('housekeeping-'))).toHaveLength(0);
  }finally{full.mockRestore();scoped.mockRestore();queue.mockRestore();docs.mockRestore();}
 });
 it('respects cancelled work and creates governed checklist tasks only for the selected case',async()=>{
  await reconcileRequirements();
  const target=[...f.rows.values()].find(row=>row.sourceRef===caseId)!;
  const control=vi.spyOn(lifecycle,'listRequirementLifecycleControls').mockResolvedValue({[target.id]:{...emptyRequirementLifecycle(target.id),statusOverride:'CANCELLED'}});
  f.house.guestCases=[guest(caseId,true),guest(siblingId)];f.house.tasks=[{id:'cancelled-work',requirementId:target.id,status:'SUBMITTED',evidence:['old-proof']}];
  const base=apapachoFrontDeskLiveStandards[0];
  f.tools.standards=[{...base,id:'warn-only',execution:{...base.execution!,conditions:[{field:'conduct.outcome',operator:'EQ',value:'VERBAL_WARNING_RECORDED'}],checklistId:'warn-checks'}}];
  f.tools.checklists=[{id:'warn-checks',status:'PUBLISHED',items:[{id:'new',task:'Review',outcome:'Reviewed',criteria:[],evidence:'NONE',verification:'INDEPENDENT'}]}];
  try{
   await reconcileVerbalWarningRequirements(caseId);
   const added=[...f.rows.values()].filter(row=>row.policy.standardId==='warn-only');
   expect(added).toHaveLength(1);expect(added[0].sourceRef).toBe(caseId);
   expect(f.rows.get(target.key)?.evidenceIds).not.toContain('old-proof');
   expect((f.house.tasks as TaskInstance[]).map(task=>task.requirementId)).toEqual([target.id,added[0].id]);
   await reconcileVerbalWarningRequirements(caseId);
   expect(f.house.tasks).toHaveLength(2);
  }finally{control.mockRestore();}
 });
 it('uses the full reconciler for a saved cross-case dependency or a concurrently reclassified case',async()=>{
  await reconcileRequirements();const target=[...f.rows.values()].find(row=>row.sourceRef===caseId)!;
  target.relatedRequirementIds=['other-work'];f.house.guestCases=[guest(caseId,true)];
  f.cloudError=new Error('Synthetic broad source failure');
  await expect(reconcileVerbalWarningRequirements(caseId)).rejects.toThrow('Synthetic broad source failure');
  target.relatedRequirementIds=[];f.house.guestCases=[{...guest(caseId,true),category:'Safety'}];
  await expect(reconcileVerbalWarningRequirements(caseId)).rejects.toThrow('Synthetic broad source failure');
 });
 it('cannot reconcile an absent or ambiguous saved identity',async()=>{
  await expect(reconcileVerbalWarningRequirements('absent')).rejects.toThrow(/one saved case/);
  f.house.guestCases=[guest(caseId,true),guest(caseId,true)];
  await expect(reconcileVerbalWarningRequirements(caseId)).rejects.toThrow(/one saved case/);
  expect(f.writes).toBe(0);
 });
});
describe('late checkout routine reconciliation',()=>{
 const incident=()=>({id:'FD-AUTO-LATE-2026-09-07-LOCAL:UNIT',time:'2026-09-07T19:31:00Z',guest:'Synthetic local case',category:'Late checkout',severity:'medium',detail:'Synthetic overdue departure',guestOwner:'Reception',opsOwner:'Reception',status:'OPEN',followUpStatus:'NOT_REQUIRED',guestOutcome:'UNKNOWN'});
 it('freezes existing routine work, preserving all rows, tasks and evidence after reload',async()=>{
  f.house.exceptions=[];f.tools.standards=apapachoFrontDeskLiveStandards;
  // Build the previous governed requirement, then return the case to routine.
  const legacy=guestCandidates({...incident(),severity:'high'} as import('@/domain/types').GuestCase,{standards:apapachoFrontDeskLiveStandards})[0];f.rows.set(legacy.key,legacy);
  const original=[...f.rows.values()][0];original.priority='NORMAL';original.evidenceIds=['prior-evidence'];
  f.house.tasks=[{id:'old-task',requirementId:original.id,status:'OPEN',evidence:['prior-task-evidence']}];
  f.house.guestCases=[{...incident(),status:'RESOLVED',followUpStatus:'COMPLETED',followUpNote:'Cloudbeds no longer reports the overdue departure condition.'}];
  const taskHistory=JSON.stringify(f.house.tasks),eventCount=f.events.length;
  const read=vi.spyOn(bindingStore,'listAllRequirements').mockImplementation(async(input={})=>[...f.rows.values()].filter(row=>!input.activeOnly||activeRequirement(row)));
  await reconcileRequirementsWithReadiness();expect(f.rows.size).toBe(1);expect(f.rows.get(original.key)?.status).toBe(original.status);expect(f.rows.get(original.key)?.evidenceIds).toEqual(['prior-evidence']);expect(JSON.stringify(f.house.tasks)).toBe(taskHistory);expect(f.events.length).toBe(eventCount);
  const writes=f.writes;await reconcileRequirementsWithReadiness();expect(f.writes).toBe(writes);expect(f.rows.size).toBe(1);read.mockRestore();
 });
 it('preserves the case and containment without generating a late-checkout checklist',async()=>{
  f.house.exceptions=[];f.tools.standards=apapachoFrontDeskLiveStandards;f.house.guestCases=[incident()];
  await reconcileRequirementsWithReadiness();expect(f.rows.size).toBe(0);expect(f.house.tasks).toEqual([]);
  f.house.guestCases=[{...incident(),containment:true}];await reconcileRequirementsWithReadiness();expect(f.rows.size).toBe(0);expect(f.house.tasks).toEqual([]);expect(f.house.guestCases).toEqual([{...incident(),containment:true}]);
 });
 it('does not retire a requirement that gained a material obligation after the batch read',async()=>{
  f.house.exceptions=[];f.tools.standards=apapachoFrontDeskLiveStandards;
  const legacy=guestCandidates({...incident(),severity:'high'} as import('@/domain/types').GuestCase,{standards:apapachoFrontDeskLiveStandards})[0];f.rows.set(legacy.key,legacy);
  const row=[...f.rows.values()][0];row.priority='NORMAL';
  f.house.guestCases=[{...incident(),status:'RESOLVED',followUpStatus:'COMPLETED',followUpNote:'Cloudbeds no longer reports the overdue departure condition.'}];
  row.priority='HIGH';row.relatedRequirementIds=['unresolved-turnover'];
  const read=vi.spyOn(bindingStore,'getRequirementByKey');
  await reconcileRequirementsWithReadiness();expect(activeRequirement(f.rows.get(row.key)!)).toBe(true);
  expect(f.rows.get(row.key)?.relatedRequirementIds).toEqual(['unresolved-turnover']);expect(read).not.toHaveBeenCalledWith(row.key);read.mockRestore();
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
import * as arrivalSource from '@/server/cloudbeds-front-desk-source';
import * as todaySource from '@/server/cloudbeds-sync';
import {runFrontDeskAutomation} from '@/server/front-desk-automation';
vi.mock('@/server/scheduled-operational-status',()=>({readScheduledOperationalReceipt:async()=>f.receipt}));
beforeEach(()=>{f.receipt=null});
const produce=async()=>{const value=await runFrontDeskAutomation();f.receipt={state:'CURRENT',confirmedAt:'2026-09-07T20:00:00Z',value};return value};
import {GET as controlQueue} from "@/app/api/control/queue/route";
describe("real readiness producer followed by saved HTTP retrieval with synthetic stores",()=>{
 it('observes an overdue departure and a no-show twice without adding cases, requirements or tasks',async()=>{
  const at="2026-09-07T21:00:00Z",date="2026-09-07";
  const stay={reservationID:"synthetic-departure",guestName:"Synthetic",guestCount:1,guestCountEstimated:false,occupiedUnits:1,roomID:"u1",roomName:"Unit one",assignedRooms:[{roomID:"u1",roomName:"Unit one"}],status:"checked_in",checkIn:"2026-09-05",checkOut:date,estimatedArrivalTime:null};
  f.house.exceptions=[];f.tools.standards=apapachoFrontDeskLiveStandards;
  const before=structuredClone(f.house);
  vi.useFakeTimers();vi.setSystemTime(new Date(at));
  const arrivals=vi.spyOn(arrivalSource,'getCloudbedsFrontDeskArrivalWindow').mockResolvedValue({arrivals:[{...stay,reservationID:"synthetic-no-show",status:"no_show"}],asOf:at} as Awaited<ReturnType<typeof arrivalSource.getCloudbedsFrontDeskArrivalWindow>>);
  const today=vi.spyOn(todaySource,'getCanonicalCloudbedsToday').mockResolvedValue({sync:{freshness:'LIVE'},data:{date,asOf:at,departures:[stay],inHouse:[stay],housekeeping:[]}} as unknown as Awaited<ReturnType<typeof todaySource.getCanonicalCloudbedsToday>>);
  try{
   for(let pass=0;pass<2;pass++){const result=await produce();expect(result.created).toBe(0);expect(result).not.toHaveProperty("noShowDetected");expect(result).not.toHaveProperty("lateCheckoutDetected");}
   expect(arrivals).not.toHaveBeenCalled();
   expect(f.house).toEqual(before);expect([...f.rows.values()].filter(r=>r.source==='GUEST')).toEqual([]);
  }finally{today.mockRestore();arrivals.mockRestore();vi.useRealTimers();}
 });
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

