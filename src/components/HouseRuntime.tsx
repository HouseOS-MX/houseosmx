"use client";

import {createContext,useContext,useEffect,useMemo,useState} from "react";
import {seedRuntime} from "@/simulator/seed";
import {apapachoShiftTemplates,shiftTemplateForAssignment} from "@/config/operations/apapacho-shifts";
import {consequenceId,makeConsequenceTask,mergeGeneratedTasks,resolveException,roomConsequence,upsertException} from "@/domain/consequences";
import type {AuditCheckStatus,CashRequest,EventReadiness,ExceptionSeverity,ExpenseCategory,GuestCase,GuestCaseStatus,HouseRole,OperationalException,PaymentStatus,PublishedRosterSnapshot,RoomState,RuntimeState,SimulationScenario,TaskInstance,TaskStatus,UiRole} from "@/domain/types";
import {canTransitionTask} from "@/domain/rules";

const STORAGE_KEY="houseos-v0.1-runtime";
const paymentStages:PaymentStatus[]=["REQUESTED","REVIEWED","APPROVED","SCHEDULED","PAID","VERIFIED"];
const now=()=>new Date().toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"});
const audit=(type:string,actor:string,record:string)=>({id:`AU-${Date.now()}-${Math.random().toString(36).slice(2,6)}`,time:now(),type,actor,record});
const timeToMinute=(value:string)=>{const m=value.match(/^(\d{1,2}):(\d{2})$/);return m?Number(m[1])*60+Number(m[2]):null};
const severityForGuest=(value:GuestCase["severity"]):ExceptionSeverity=>value==="critical"?"CRITICAL":value==="high"?"HIGH":value==="medium"?"MEDIUM":"LOW";

const generatedWork:Array<[HouseRole,string]>=[
  ["MANAGER","Review house exceptions and staffing capacity"],["MANAGER","Confirm event blockers have owners"],["MANAGER","Verify cash and guest recovery exposure"],
  ["OWNER","Review financial health and material exceptions"],["OWNER","Review unresolved high-risk ownership"],
  ["RECEPTION","Opening cash + prior handover"],["RECEPTION","Release cleaning list at 11:20"],["RECEPTION","Receive room verification before check-in"],["RECEPTION","Own guest recovery and inbox exceptions"],
  ["CLEANING","Common areas reset"],["CLEANING","Bathroom verification rounds"],["CLEANING","Receive turnover scope at 11:20"],["CLEANING","Room + bed turnover"],["CLEANING","Evening event-sensitive bathroom recovery"],
  ["BARTENDER","Product + POS readiness"],["BARTENDER","Clean service stations"],["BARTENDER","Confirm event dependencies"],["BARTENDER","Return bar to baseline at close"],
  ["BAR_MANAGER","Verify event preflight"],["BAR_MANAGER","Protect payment and sound path"],["BAR_MANAGER","Monitor revenue and house pressure"],["BAR_MANAGER","Complete close + custody handover"],
  ["NIGHT_GUARD","Receive prior-shift handover"],["NIGHT_GUARD","Monitor incidents and cameras"],["NIGHT_GUARD","00:00 and 04:00 bathroom rounds"],["NIGHT_GUARD","Prepare morning readiness + financial handoff"],
  ["MAINTENANCE","Resolve speaker path end-to-end"],["MAINTENANCE","Check Wi-Fi access point"],["MAINTENANCE","Protect payment terminal path"],["MAINTENANCE","Review low-water-pressure recurrence"],
  ["VOLUNTEER","Receive turnover verification scope"],["VOLUNTEER","Inspect cleaned dorm beds and private rooms"],["VOLUNTEER","Return failed items to Cleaning"],["VOLUNTEER","Confirm ready/not-ready handoff to Reception"],
];

const functionForRole=(role:HouseRole)=>{
  if(role==="RECEPTION"||role==="RECEPTION_MANAGER")return "Front Desk";
  if(role==="CLEANING"||role==="CLEANING_MANAGER")return "Cleaning";
  if(role==="BARTENDER"||role==="BAR_MANAGER")return "Bar";
  if(role==="NIGHT_GUARD")return "Night";
  if(role==="MAINTENANCE")return "Maintenance";
  if(role==="VOLUNTEER"||role==="VOLUNTEER_MANAGER")return "Activities";
  if(role==="MANAGER"||role==="OWNER")return "Management";
  return null;
};

function assignmentOwner(current:RuntimeState,role:HouseRole){
  const fn=functionForRole(role);if(!fn||!current.publishedRoster)return role.replaceAll("_"," ");
  const rows=current.publishedRoster.assignments.filter(a=>a.date===current.operatingDate&&a.function===fn);
  const active=rows.find(a=>{const start=timeToMinute(a.start),end=timeToMinute(a.end);return start!==null&&end!==null&&current.simulation.minute>=start&&current.simulation.minute<end});
  return (active??rows[0])?.person||role.replaceAll("_"," ");
}

function generatedTasks(current:RuntimeState):TaskInstance[]{
  return generatedWork.map(([role,title],i)=>({
    id:`generated-${current.operatingDate}-${role}-${i}`,title,role,
    desiredOutcome:`${title} is complete and the resulting house condition is verified.`,
    acceptanceCriteria:["Required condition is observable","Any exception has a named owner","Outcome is verified before closure"],
    evidencePolicy:"NONE",verificationPolicy:role==="VOLUNTEER"?"INDEPENDENT":"SELF",status:"OPEN",
    owner:assignmentOwner(current,role),dueAt:"Today",source:"GENERATED_PLAN",scheduledDate:current.operatingDate,function:functionForRole(role)||undefined,
  }));
}

function rosterTasks(snapshot:PublishedRosterSnapshot,operatingDate:string):TaskInstance[]{
  return snapshot.assignments.filter(a=>a.date===operatingDate).flatMap(assignment=>{
    const key=shiftTemplateForAssignment(assignment.function,assignment.start);if(!key)return [];
    const template=apapachoShiftTemplates[key];
    return template.tasks.map((item,i)=>({
      id:`shift-${assignment.id}-${i}`,title:item.title,role:template.role,desiredOutcome:item.outcome,acceptanceCriteria:item.acceptanceCriteria,
      evidencePolicy:item.evidencePolicy,verificationPolicy:item.verificationPolicy,status:"OPEN" as TaskStatus,owner:assignment.person,dueAt:item.time,
      source:"PUBLISHED_ROSTER" as const,sourceRef:assignment.id,shiftTemplate:key,scheduledDate:assignment.date,scheduledStart:assignment.start,scheduledEnd:assignment.end,
      assignedPersonId:assignment.personId,function:assignment.function,
    }));
  });
}

function addOrReplaceTask(tasks:TaskInstance[],task:TaskInstance,preserve=true){
  const old=tasks.find(x=>x.id===task.id);
  const next=old&&preserve?{...task,status:old.status,evidence:old.evidence,verifier:old.verifier,rejectionReason:old.rejectionReason}:task;
  return [next,...tasks.filter(x=>x.id!==task.id)];
}

function resolveLinkedTask(tasks:TaskInstance[],taskId:string){
  return tasks.map(t=>t.id===taskId?{...t,status:"VERIFIED" as const,rejectionReason:undefined}:t);
}

const nextEventState=(state:EventReadiness):EventReadiness=>state==="READY"?"AT_RISK":state==="AT_RISK"?"BLOCKER":"READY";
const preflightEventMap:Record<string,string>={lead:"team",venue:"venue",sound:"sound",terminal:"payments",bathrooms:"house"};

function normalizeStored(parsed:Partial<RuntimeState>):RuntimeState{
  const guestCases=(parsed.guestCases??seedRuntime.guestCases).map(g=>({...g,followUpStatus:g.followUpStatus??(g.status==="RESOLVED"?"COMPLETED":"NOT_REQUIRED"),guestOutcome:g.guestOutcome??(g.status==="RESOLVED"?"RECOVERED":"UNKNOWN")}));
  return {...seedRuntime,...parsed,
    role:parsed.role??seedRuntime.role,
    operatingDate:parsed.operatingDate??seedRuntime.operatingDate,
    publishedRoster:parsed.publishedRoster??seedRuntime.publishedRoster,
    simulation:{...seedRuntime.simulation,...(parsed.simulation??{})},rooms:{...seedRuntime.rooms,...(parsed.rooms??{})},
    roomControls:{...seedRuntime.roomControls,...(parsed.roomControls??{})},simulationRoomSignals:{...seedRuntime.simulationRoomSignals,...(parsed.simulationRoomSignals??{})},
    eventControls:{...seedRuntime.eventControls,...(parsed.eventControls??{})},simulationEventSignals:{...seedRuntime.simulationEventSignals,...(parsed.simulationEventSignals??{})},
    exceptions:parsed.exceptions??seedRuntime.exceptions,tasks:parsed.tasks??seedRuntime.tasks,
    eventItems:parsed.eventItems??seedRuntime.eventItems,eventPreflight:{...seedRuntime.eventPreflight,...(parsed.eventPreflight??{})},cashRequests:parsed.cashRequests??seedRuntime.cashRequests,
    cashSources:{...seedRuntime.cashSources,...(parsed.cashSources??{})},payments:parsed.payments??seedRuntime.payments,guestCases,auditTrail:parsed.auditTrail??seedRuntime.auditTrail,
    handovers:parsed.handovers??seedRuntime.handovers,standardAudits:parsed.standardAudits??seedRuntime.standardAudits};
}

function applySimulationEffects(current:RuntimeState,minute:number,scenario:SimulationScenario):RuntimeState{
  const simulationRoomSignals:RuntimeState["simulationRoomSignals"]={};
  const simulationEventSignals:RuntimeState["simulationEventSignals"]={};
  if(minute>=11*60+20&&minute<13*60+50)simulationRoomSignals["room-23"]=scenario==="RECOVERY"?"CLEANING":"AT_RISK";
  if(minute>=13*60+50)simulationRoomSignals["room-23"]=scenario==="STRESS"?"AT_RISK":"READY";
  if(minute>=19*60&&scenario==="STRESS")simulationRoomSignals["room-24"]="AT_RISK";
  if(minute>=23*60&&scenario==="RECOVERY")simulationRoomSignals["room-24"]="READY";
  if(minute>=17*60+30)simulationEventSignals.sound=scenario==="STRESS"?"BLOCKER":"READY";
  const occupiedBeds=scenario==="STRESS"?116:scenario==="RECOVERY"?101:105;
  const cleaningRequiredHours=scenario==="STRESS"?27.5:scenario==="RECOVERY"?18.5:21.5;
  const cleaningAvailableHours=scenario==="STRESS"?21:24;
  return {...current,simulationRoomSignals,simulationEventSignals,simulation:{...current.simulation,minute,scenario,occupiedBeds,cleaningRequiredHours,cleaningAvailableHours}};
}

type RuntimeContextValue={
  state:RuntimeState;
  reset:()=>void;
  setRole:(role:UiRole)=>void;
  publishRoster:(snapshot:PublishedRosterSnapshot)=>void;
  setRoomStatus:(roomId:string,status:RoomState,reason:string)=>void;
  advanceSimulation:(minutes:number)=>void;
  setScenario:(scenario:SimulationScenario)=>void;
  setSimulationPlaying:(playing:boolean)=>void;
  generatePlan:(populate?:boolean)=>void;
  transitionTask:(id:string,status:TaskStatus)=>void;
  attachTaskEvidence:(id:string,evidence?:string)=>void;
  verifyTask:(id:string)=>void;
  rejectTask:(id:string,reason:string)=>void;
  cycleEventPreflight:(id:string)=>void;
  addGuestCase:(input:Omit<GuestCase,"id"|"time"|"status">)=>void;
  setGuestCaseStatus:(id:string,status:GuestCaseStatus)=>void;
  scheduleGuestFollowUp:(id:string,due?:string)=>void;
  completeGuestFollowUp:(id:string,outcome:"RECOVERED"|"NOT_RECOVERED",note?:string)=>void;
  createPayment:(vendor:string,purpose:string,amount:number,due:string,owner?:string,category?:ExpenseCategory)=>void;
  advancePayment:(id:string)=>void;
  createCashRequest:(purpose:string,amount:number,due:string,requestor?:string,source?:CashRequest["source"],category?:ExpenseCategory)=>void;
  submitHandover:(facts:string,exceptions:string,nextAction:string)=>void;
  runStandardAudit:(id:string,status:AuditCheckStatus,finding?:string,correctiveAction?:string)=>void;
  addAudit:(type:string,record:string,actor?:string)=>void;
};
const RuntimeContext=createContext<RuntimeContextValue|null>(null);

export function HouseRuntimeProvider({children}:{children:React.ReactNode}){
  const [state,setState]=useState(seedRuntime);
  useEffect(()=>{const stored=window.localStorage.getItem(STORAGE_KEY);if(stored){try{setState(normalizeStored(JSON.parse(stored)))}catch{}}},[]);
  useEffect(()=>{window.localStorage.setItem(STORAGE_KEY,JSON.stringify(state))},[state]);
  useEffect(()=>{if(!state.simulation.playing)return;const timer=window.setInterval(()=>setState(current=>{const minute=Math.min(current.simulation.minute+15,24*60-1);const applied=applySimulationEffects(current,minute,current.simulation.scenario);return minute>=24*60-1?{...applied,simulation:{...applied.simulation,playing:false}}:applied}),1200);return()=>window.clearInterval(timer)},[state.simulation.playing]);

  const value=useMemo<RuntimeContextValue>(()=>({
    state,
    reset:()=>setState(seedRuntime),
    setRole:(role)=>setState(current=>({...current,role,auditTrail:[audit("ROLE",role,`View changed to ${role}`),...current.auditTrail].slice(0,250)})),
    publishRoster:(snapshot)=>setState(current=>{
      const nextBase={...current,publishedRoster:snapshot};
      const kept=current.tasks.filter(t=>t.source!=="PUBLISHED_ROSTER"&&t.source!=="GENERATED_PLAN"&&t.source!=="ROSTER_GAP");
      const previousShift=current.tasks.filter(t=>t.source==="PUBLISHED_ROSTER");
      const previousGenerated=current.tasks.filter(t=>t.source==="GENERATED_PLAN");
      const shiftWork=mergeGeneratedTasks(previousShift,rosterTasks(snapshot,current.operatingDate));
      const generated=current.simulation.populatedChecklists?mergeGeneratedTasks(previousGenerated,generatedTasks(nextBase)):[];
      let exceptions=current.exceptions;
      const gapTasks:TaskInstance[]=[];
      const requiredFunctions=["Front Desk","Cleaning","Night"];
      for(const fn of requiredFunctions){
        const hasCoverage=snapshot.assignments.some(a=>a.date===current.operatingDate&&a.function===fn);
        const ref=`${current.operatingDate}-${fn}`;
        const exId=consequenceId("ROSTER_GAP",ref);
        if(hasCoverage){exceptions=resolveException(exceptions,exId,now());continue;}
        const task=makeConsequenceTask({kind:"ROSTER_GAP",sourceRef:ref,title:`Restore ${fn} staffing coverage`,outcome:`${fn} has a named published assignment for ${current.operatingDate}.`,owner:"Management",dueAt:"Before operating window",scheduledDate:current.operatingDate,source:"ROSTER_GAP"});
        gapTasks.push(task);
        const ex:OperationalException={id:exId,kind:"ROSTER_GAP",title:`Roster gap · ${fn}`,detail:`No published ${fn} assignment exists on the operating date.`,sourceRef:ref,owner:"Management",outcome:task.desiredOutcome,deadline:task.dueAt,severity:fn==="Night"?"CRITICAL":"HIGH",status:"OPEN",createdAt:now(),relatedTaskIds:[task.id],decision:"Assign qualified coverage or explicitly accept the operating risk."};
        exceptions=upsertException(exceptions,ex);
      }
      const todayAssignments=snapshot.assignments.filter(a=>a.date===current.operatingDate).length;
      return {...nextBase,tasks:[...kept,...shiftWork,...generated,...gapTasks],exceptions,auditTrail:[audit("ROSTER",current.role,`Roster published · week ${snapshot.weekStart} · ${snapshot.assignments.length} assignments · ${todayAssignments} active on operating date · ${shiftWork.length} shift outcomes generated`),...current.auditTrail].slice(0,250)};
    }),
    setRoomStatus:(roomId,status,reason)=>setState(current=>{
      const previous=current.rooms[roomId];if(!previous||previous===status)return current;
      const stamp=now();
      let exceptions=current.exceptions;
      let tasks=current.tasks;
      const consequence=roomConsequence(status,roomId,reason||"Manual room control",current.role,stamp,current.operatingDate);
      const exId=consequenceId("ROOM",roomId);
      if(consequence){
        const prior=exceptions.find(x=>x.id===exId);
        exceptions=upsertException(exceptions,consequence.exception);
        tasks=addOrReplaceTask(tasks,consequence.task,prior?.status!=="RESOLVED");
      }else{
        exceptions=resolveException(exceptions,exId,stamp);
        const taskId=current.exceptions.find(x=>x.id===exId)?.relatedTaskIds?.[0];
        if(taskId)tasks=resolveLinkedTask(tasks,taskId);
      }
      return {...current,rooms:{...current.rooms,[roomId]:status},roomControls:{...current.roomControls,[roomId]:{status,reason:reason||"Manual room control",actor:current.role,changedAt:stamp}},exceptions,tasks,auditTrail:[audit("ROOM",current.role,`${roomId} ${previous} → ${status} · ${reason||"Manual room control"}`),audit("CONSEQUENCE",current.role,consequence?`${roomId} created/updated ${consequence.exception.severity} operating consequence`:`${roomId} operating consequence resolved`),...current.auditTrail].slice(0,250)};
    }),
    advanceSimulation:(minutes)=>setState(current=>applySimulationEffects(current,Math.min(24*60-1,current.simulation.minute+minutes),current.simulation.scenario)),
    setScenario:(scenario)=>setState(current=>{const next=applySimulationEffects(current,current.simulation.minute,scenario);return {...next,auditTrail:[audit("SIM",current.role,`Scenario changed to ${scenario} · signals updated without changing operating truth`),...next.auditTrail].slice(0,250)}}),
    setSimulationPlaying:(playing)=>setState(current=>({...current,simulation:{...current.simulation,playing}})),
    generatePlan:(populate=false)=>setState(current=>{const existing=new Set(current.tasks.map(t=>t.id));const generated=populate?generatedTasks(current).filter(t=>!existing.has(t.id)):[];return {...current,tasks:[...current.tasks,...generated],simulation:{...current.simulation,generatedPlan:true,populatedChecklists:populate||current.simulation.populatedChecklists},auditTrail:[audit("PLAN",current.role,populate?`Daily plan generated · ${generated.length} shared outcomes populated into the operating spine`:"Daily operating plan generated"),...current.auditTrail].slice(0,250)}}),
    transitionTask:(id,status)=>setState(current=>{const task=current.tasks.find(x=>x.id===id);if(!task||!canTransitionTask(task.status,status))return current;return {...current,tasks:current.tasks.map(x=>x.id===id?{...x,status,rejectionReason:status==="IN_PROGRESS"?undefined:x.rejectionReason}:x),auditTrail:[audit("TASK",current.role,`${task.title}: ${task.status} → ${status} · owner ${task.owner}`),...current.auditTrail].slice(0,250)}}),
    attachTaskEvidence:(id,evidence)=>setState(current=>{const task=current.tasks.find(x=>x.id===id);if(!task)return current;const proof=evidence||`prototype-evidence-${Date.now()}`;return {...current,tasks:current.tasks.map(x=>x.id===id?{...x,evidence:[...(x.evidence??[]),proof]}:x),auditTrail:[audit("EVIDENCE",current.role,`${task.title} · evidence attached · ${proof}`),...current.auditTrail].slice(0,250)}}),
    verifyTask:(id)=>setState(current=>{
      const task=current.tasks.find(x=>x.id===id);if(!task||task.status!=="SUBMITTED")return current;
      let rooms=current.rooms;
      let exceptions=current.exceptions;
      if(id==="task-turnover-23"){
        rooms={...current.rooms,"room-23":"READY"};
        exceptions=resolveException(exceptions,consequenceId("ROOM","room-23"),now());
      }
      exceptions=resolveException(exceptions,consequenceId("TASK_REJECTION",id),now());
      return {...current,tasks:current.tasks.map(x=>x.id===id?{...x,status:"VERIFIED",verifier:current.role,rejectionReason:undefined}:x),rooms,exceptions,auditTrail:[audit("VERIFY",current.role,`${task.title} verified · owner ${task.owner}`),...current.auditTrail].slice(0,250)};
    }),
    rejectTask:(id,reason)=>setState(current=>{
      const task=current.tasks.find(x=>x.id===id);if(!task||task.status!=="SUBMITTED")return current;
      const recovery=makeConsequenceTask({kind:"TASK_REJECTION",sourceRef:id,title:`Recover failed outcome · ${task.title}`,outcome:task.desiredOutcome,owner:task.owner,dueAt:task.dueAt,scheduledDate:task.scheduledDate||current.operatingDate,source:"RECOVERY",acceptanceCriteria:task.acceptanceCriteria});
      const ex:OperationalException={id:consequenceId("TASK_REJECTION",id),kind:"TASK_REJECTION",title:`Verification failed · ${task.title}`,detail:reason,sourceRef:id,owner:task.owner,outcome:task.desiredOutcome,deadline:task.dueAt,severity:"HIGH",status:"OPEN",createdAt:now(),relatedTaskIds:[id,recovery.id],decision:"Recover the outcome, do not close the original problem as activity completed."};
      let rooms=id==="task-turnover-23"?{...current.rooms,"room-23":"AT_RISK" as const}:current.rooms;
      let exceptions=upsertException(current.exceptions,ex);
      let tasks=addOrReplaceTask(current.tasks.map(x=>x.id===id?{...x,status:"REJECTED" as const,rejectionReason:reason}:x),recovery,false);
      if(id==="task-turnover-23"){
        const room=roomConsequence("AT_RISK","room-23",`Verification failed · ${reason}`,current.role,now(),current.operatingDate);
        if(room){exceptions=upsertException(exceptions,room.exception);tasks=addOrReplaceTask(tasks,room.task,false);}
      }
      return {...current,tasks,rooms,exceptions,auditTrail:[audit("VERIFY",current.role,`${task.title} rejected · ${reason} · owner ${task.owner}`),audit("CONSEQUENCE",current.role,`Recovery work created for rejected outcome · ${task.title}`),...current.auditTrail].slice(0,250)};
    }),
    cycleEventPreflight:(id)=>setState(current=>{
      const previous=current.eventPreflight[id]??"READY";const next=nextEventState(previous);const linked=preflightEventMap[id];
      const eventItems=linked?current.eventItems.map(item=>item.id===linked?{...item,state:next}:item):current.eventItems;
      const sourceRef=linked||id;const exId=consequenceId("EVENT",sourceRef);let exceptions=current.exceptions;let tasks=current.tasks;
      if(next==="READY"){
        exceptions=resolveException(exceptions,exId,now());
        const linkedTask=current.exceptions.find(x=>x.id===exId)?.relatedTaskIds?.[0];if(linkedTask)tasks=resolveLinkedTask(tasks,linkedTask);
      }else{
        const eventItem=eventItems.find(x=>x.id===linked);const owner=eventItem?assignmentOwner(current,eventItem.ownerRole):"Management";
        const task=makeConsequenceTask({kind:"EVENT",sourceRef,title:`Recover event readiness · ${id}`,outcome:`${id} is functionally READY before the event depends on it.`,owner,dueAt:next==="BLOCKER"?"NOW":"Before event start",scheduledDate:current.operatingDate,source:"EVENT"});
        const ex:OperationalException={id:exId,kind:"EVENT",title:`Event readiness · ${id}`,detail:`Preflight moved ${previous} → ${next}.`,sourceRef,owner,outcome:task.desiredOutcome,deadline:task.dueAt,severity:next==="BLOCKER"?"CRITICAL":"HIGH",status:"OPEN",createdAt:now(),relatedTaskIds:[task.id],decision:next==="BLOCKER"?"Do not proceed without mitigation or explicit management override.":undefined};
        exceptions=upsertException(exceptions,ex);tasks=addOrReplaceTask(tasks,task,true);
      }
      return {...current,eventPreflight:{...current.eventPreflight,[id]:next},eventItems,eventControls:linked?{...current.eventControls,[linked]:next}:current.eventControls,exceptions,tasks,auditTrail:[audit("EVENT_PREFLIGHT",current.role,`${id}: ${previous} → ${next}`),audit("CONSEQUENCE",current.role,next==="READY"?`${id} event consequence resolved`:`${id} created ${next==="BLOCKER"?"CRITICAL":"HIGH"} event consequence`),...current.auditTrail].slice(0,250)};
    }),
    addGuestCase:(input)=>setState(current=>{
      const containment=input.containment||input.category==="Bed Bugs";const row:GuestCase={...input,id:`GI-${Date.now()}`,time:now(),status:"OPEN",containment,followUpStatus:input.followUpStatus??"NOT_REQUIRED",guestOutcome:input.guestOutcome??"UNKNOWN"};
      let rooms=current.rooms;let roomControls=current.roomControls;let tasks=current.tasks;let exceptions=current.exceptions;
      const guestTask=makeConsequenceTask({kind:"GUEST",sourceRef:row.id,title:`Resolve guest case · ${row.category}`,outcome:`The operational cause behind ${row.category} is controlled and Guest Care can proceed to verified follow-up.`,owner:row.opsOwner,dueAt:row.severity==="critical"?"NOW":row.severity==="high"?"30 min":"Today",scheduledDate:current.operatingDate,source:"GUEST"});
      const guestEx:OperationalException={id:consequenceId("GUEST",row.id),kind:"GUEST",title:`Guest case · ${row.category}`,detail:row.detail,sourceRef:row.id,owner:row.opsOwner,outcome:guestTask.desiredOutcome,deadline:guestTask.dueAt,severity:severityForGuest(row.severity),status:"OPEN",createdAt:row.time,relatedTaskIds:[guestTask.id]};
      tasks=addOrReplaceTask(tasks,guestTask,false);exceptions=upsertException(exceptions,guestEx);
      if(containment&&input.roomId){
        rooms={...rooms,[input.roomId]:"BED_BUG_CONTAINMENT"};roomControls={...roomControls,[input.roomId]:{status:"BED_BUG_CONTAINMENT",reason:`Guest case ${row.id} · ${row.detail}`,actor:current.role,changedAt:row.time}};
        const room=roomConsequence("BED_BUG_CONTAINMENT",input.roomId,`Guest case ${row.id} · ${row.detail}`,current.role,row.time,current.operatingDate);if(room){exceptions=upsertException(exceptions,room.exception);tasks=addOrReplaceTask(tasks,room.task,false);}
      }
      return {...current,rooms,roomControls,tasks,exceptions,guestCases:[row,...current.guestCases],auditTrail:[audit(containment?"CONTAIN":"GUEST",current.role,`${row.category} · ${row.guest}${row.location?` · ${row.location}`:""} logged and routed to ${row.opsOwner}`),audit("CONSEQUENCE",current.role,`Guest case ${row.id} created operational work for ${row.opsOwner}`),...current.auditTrail].slice(0,250)};
    }),
    setGuestCaseStatus:(id,status)=>setState(current=>{const g=current.guestCases.find(x=>x.id===id);if(!g)return current;const exceptions=status==="RESOLVED"?resolveException(current.exceptions,consequenceId("GUEST",id),now()):current.exceptions;return {...current,exceptions,guestCases:current.guestCases.map(x=>x.id===id?{...x,status}:x),auditTrail:[audit("GUEST",current.role,`${g.id} ${g.status} → ${status}`),...current.auditTrail].slice(0,250)}}),
    scheduleGuestFollowUp:(id,due="Tomorrow 10:00")=>setState(current=>{const g=current.guestCases.find(x=>x.id===id);if(!g)return current;return {...current,guestCases:current.guestCases.map(x=>x.id===id?{...x,status:"FOLLOW_UP_PENDING",followUpStatus:"DUE",followUpDue:due,guestOutcome:"UNKNOWN"}:x),auditTrail:[audit("GUEST_FOLLOWUP",current.role,`${g.id} follow-up scheduled · ${due}`),...current.auditTrail].slice(0,250)}}),
    completeGuestFollowUp:(id,outcome,note)=>setState(current=>{const g=current.guestCases.find(x=>x.id===id);if(!g)return current;return {...current,exceptions:resolveException(current.exceptions,consequenceId("GUEST",id),now()),guestCases:current.guestCases.map(x=>x.id===id?{...x,status:"RESOLVED",followUpStatus:"COMPLETED",guestOutcome:outcome,followUpNote:note}:x),auditTrail:[audit("GUEST_FOLLOWUP",current.role,`${g.id} follow-up completed · ${outcome}${note?` · ${note}`:""}`),...current.auditTrail].slice(0,250)}}),
    createPayment:(vendor,purpose,amount,due,owner,category)=>setState(current=>{const id=`PR-${String(Date.now()).slice(-5)}`;const row={id,vendor,purpose,amount,owner:owner||current.role,due:due||"Today",status:"REQUESTED" as const,factura:"PENDING" as const,category};return {...current,payments:[row,...current.payments],auditTrail:[audit("PAYMENT",current.role,`${id} requested · ${vendor} · $${amount}${category?` · ${category.level1} → ${category.level2} → ${category.level3}`:""}`),...current.auditTrail].slice(0,250)}}),
    advancePayment:(id)=>setState(current=>{const p=current.payments.find(x=>x.id===id);if(!p)return current;const idx=paymentStages.indexOf(p.status);const next=paymentStages[Math.min(idx+1,paymentStages.length-1)];if(next===p.status)return current;return {...current,payments:current.payments.map(x=>x.id===id?{...x,status:next,proof:next==="PAID"?[`Transfer_${id}.pdf`]:x.proof}:x),auditTrail:[audit("PAYMENT",current.role,`${id} ${p.status} → ${next}`),...current.auditTrail].slice(0,250)}}),
    createCashRequest:(purpose,amount,due,requestor,source,category)=>setState(current=>{const id=`CR-${String(Date.now()).slice(-4)}`;const row:CashRequest={id,requestor:requestor||current.role,purpose,amountRequested:amount,cashReleased:0,receipts:0,cashReturned:0,status:"REQUESTED",category:category||{level1:"Operations",level2:"Guest Services",level3:"Toiletries & Consumables"},source:source||"PETTY_CASH",dueAt:due||"Today"};return {...current,cashRequests:[row,...current.cashRequests],auditTrail:[audit("CASH",current.role,`${id} requested · ${purpose} · $${amount} · ${row.source.replaceAll("_"," ")} · ${row.category.level1} → ${row.category.level2} → ${row.category.level3}`),...current.auditTrail].slice(0,250)}}),
    submitHandover:(facts,exceptions,nextAction)=>setState(current=>{const h={id:`HO-${Date.now()}`,time:now(),fromRole:current.role,facts,exceptions,nextAction,submitted:true};return {...current,handovers:[h,...current.handovers],auditTrail:[audit("HANDOVER",current.role,"Shift handover submitted with open ownership preserved"),...current.auditTrail].slice(0,250)}}),
    runStandardAudit:(id,status,finding,correctiveAction)=>setState(current=>{
      const a=current.standardAudits.find(x=>x.id===id);if(!a)return current;
      let exceptions=current.exceptions;let tasks=current.tasks;
      const exId=consequenceId("STANDARD",id);
      if(status==="FAILED"){
        const task=makeConsequenceTask({kind:"STANDARD",sourceRef:id,title:`Correct failed standard · ${a.area}`,outcome:correctiveAction||`The ${a.area} standard is restored and reverified.`,owner:a.verifier,dueAt:a.due,scheduledDate:current.operatingDate,source:"RECOVERY"});
        const ex:OperationalException={id:exId,kind:"STANDARD",title:`Standard failed · ${a.area}`,detail:finding||"Standard below required condition.",sourceRef:id,owner:a.verifier,outcome:task.desiredOutcome,deadline:a.due,severity:"HIGH",status:"OPEN",createdAt:now(),relatedTaskIds:[task.id]};
        exceptions=upsertException(exceptions,ex);tasks=addOrReplaceTask(tasks,task,false);
      }else if(status==="PASSED")exceptions=resolveException(exceptions,exId,now());
      return {...current,tasks,exceptions,standardAudits:current.standardAudits.map(x=>x.id===id?{...x,status,finding:finding||x.finding,correctiveAction:correctiveAction||x.correctiveAction}:x),auditTrail:[audit("AUDIT",current.role,`${a.area}: ${a.status} → ${status}${finding?` · ${finding}`:""}`),...current.auditTrail].slice(0,250)};
    }),
    addAudit:(type,record,actor)=>setState(current=>({...current,auditTrail:[audit(type,actor||current.role,record),...current.auditTrail].slice(0,250)})),
  }),[state]);

  return <RuntimeContext.Provider value={value}>{children}</RuntimeContext.Provider>;
}

export function useHouseRuntime(){const value=useContext(RuntimeContext);if(!value)throw new Error("useHouseRuntime must be used inside HouseRuntimeProvider");return value;}
