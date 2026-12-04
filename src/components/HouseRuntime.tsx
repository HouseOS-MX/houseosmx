"use client";

import {createContext,useCallback,useContext,useEffect,useMemo,useState} from "react";
import {seedRuntime} from "@/simulator/seed";
import type {AuditCheckStatus,CashRequest,EventReadiness,ExpenseCategory,GuestCase,GuestCaseStatus,PaymentStatus,PublishedRosterSnapshot,RoomState,RuntimeState,SimulationScenario,TaskStatus,UiRole} from "@/domain/types";
import {canTransitionTask} from "@/domain/rules";
import {guestContainmentRoomUpdate} from "@/domain/guest-containment";
import {useSharedState,type SharedSyncState,type SharedCommitOptions} from "@/lib/use-shared-state";
import {useAccessSession} from "@/components/AccessGate";
import {useCleaningObstructionReceipts} from '@/lib/use-cleaning-obstruction-receipts';
import type {ClientSecuritySnapshot} from '@/lib/client-security-context';
import {prepareHouseStateForWrite} from "@/server/shared-state-policy";

const STORAGE_KEY="houseos-v0.1-runtime";
const paymentStages:PaymentStatus[]=["REQUESTED","REVIEWED","APPROVED","SCHEDULED","PAID","VERIFIED"];
const now=()=>new Date().toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"});
const audit=(type:string,actor:string,record:string,before?:unknown,after?:unknown)=>({id:`AU-${Date.now()}-${Math.random().toString(36).slice(2,6)}`,time:now(),type,actor,record,occurredAt:new Date().toISOString(),source:"HOUSE_OS",before,after});
const nextEventState=(state:EventReadiness):EventReadiness=>state==="READY"?"AT_RISK":state==="AT_RISK"?"BLOCKER":"READY";
const preflightEventMap:Record<string,string>={lead:"team",venue:"venue",sound:"sound",terminal:"payments",bathrooms:"house"};

function normalizeStored(parsed:Partial<RuntimeState>):RuntimeState{
  const guestCases=(parsed.guestCases??seedRuntime.guestCases).map(g=>({...g,followUpStatus:g.followUpStatus??"NOT_REQUIRED",guestOutcome:g.guestOutcome??"UNKNOWN"}));
  return {...seedRuntime,...parsed,role:parsed.role??seedRuntime.role,operatingDate:parsed.operatingDate??seedRuntime.operatingDate,publishedRoster:parsed.publishedRoster??seedRuntime.publishedRoster,simulation:{...seedRuntime.simulation,...(parsed.simulation??{})},rooms:parsed.rooms??{},roomControls:parsed.roomControls??{},simulationRoomSignals:{...seedRuntime.simulationRoomSignals,...(parsed.simulationRoomSignals??{})},eventControls:{...seedRuntime.eventControls,...(parsed.eventControls??{})},simulationEventSignals:{...seedRuntime.simulationEventSignals,...(parsed.simulationEventSignals??{})},exceptions:parsed.exceptions??seedRuntime.exceptions,tasks:parsed.tasks??seedRuntime.tasks,eventItems:parsed.eventItems??seedRuntime.eventItems,eventPreflight:{...seedRuntime.eventPreflight,...(parsed.eventPreflight??{})},cashRequests:parsed.cashRequests??seedRuntime.cashRequests,cashSources:{...seedRuntime.cashSources,...(parsed.cashSources??{})},payments:parsed.payments??seedRuntime.payments,guestCases,auditTrail:parsed.auditTrail??seedRuntime.auditTrail,handovers:parsed.handovers??seedRuntime.handovers,standardAudits:parsed.standardAudits??seedRuntime.standardAudits};
}
function prepareRemote(current:RuntimeState){const {role:_,simulation:__,simulationRoomSignals:___,simulationEventSignals:____,...shared}=current;return shared;}
function mergeRemote(remote:unknown,current:RuntimeState){const normalized=normalizeStored((remote&&typeof remote==="object"?remote:{}) as Partial<RuntimeState>);return{...normalized,role:current.role,simulation:current.simulation,simulationRoomSignals:current.simulationRoomSignals,simulationEventSignals:current.simulationEventSignals};}

/** Simulation remains a local design/test surface only. It is stripped from shared state. */
function applySimulationEffects(current:RuntimeState,minute:number,scenario:SimulationScenario):RuntimeState{const simulationRoomSignals:RuntimeState["simulationRoomSignals"]={};const simulationEventSignals:RuntimeState["simulationEventSignals"]={};if(minute>=11*60+20&&minute<13*60+50)simulationRoomSignals["room-23"]=scenario==="RECOVERY"?"CLEANING":"AT_RISK";if(minute>=13*60+50)simulationRoomSignals["room-23"]=scenario==="STRESS"?"AT_RISK":"READY";if(minute>=19*60&&scenario==="STRESS")simulationRoomSignals["room-24"]="AT_RISK";if(minute>=23*60&&scenario==="RECOVERY")simulationRoomSignals["room-24"]="READY";if(minute>=17*60+30)simulationEventSignals.sound=scenario==="STRESS"?"BLOCKER":"READY";const occupiedBeds=scenario==="STRESS"?116:scenario==="RECOVERY"?101:105;const cleaningRequiredHours=scenario==="STRESS"?27.5:scenario==="RECOVERY"?18.5:21.5;const cleaningAvailableHours=scenario==="STRESS"?21:24;return{...current,simulationRoomSignals,simulationEventSignals,simulation:{...current.simulation,minute,scenario,occupiedBeds,cleaningRequiredHours,cleaningAvailableHours}};}

type RuntimeContextValue={acceptCleaningObstructionReceipt:(receipt:unknown,security:ClientSecuritySnapshot)=>void;state:RuntimeState;sync:SharedSyncState;reset:()=>void;setRole:(role:UiRole)=>void;publishRoster:(snapshot:PublishedRosterSnapshot)=>void;setRoomStatus:(roomId:string,status:RoomState,reason:string)=>void;advanceSimulation:(minutes:number)=>void;setScenario:(scenario:SimulationScenario)=>void;setSimulationPlaying:(playing:boolean)=>void;generatePlan:(populate?:boolean)=>void;transitionTask:(id:string,status:TaskStatus)=>void;attachTaskEvidence:(id:string,evidence?:string)=>void;verifyTask:(id:string)=>void;rejectTask:(id:string,reason:string)=>void;cycleEventPreflight:(id:string)=>void;addGuestCase:(input:Omit<GuestCase,"id"|"time"|"status">,submission?:{id:string;bedAudit:string;actor:string})=>void|Promise<void>;setGuestCaseStatus:(id:string,status:GuestCaseStatus)=>void;scheduleGuestFollowUp:(id:string,due?:string)=>void;completeGuestFollowUp:(id:string,outcome:"RECOVERED"|"NOT_RECOVERED",note?:string)=>void;createPayment:(vendor:string,purpose:string,amount:number,due:string,owner?:string,category?:ExpenseCategory)=>void;advancePayment:(id:string)=>void;createCashRequest:(purpose:string,amount:number,due:string,requestor?:string,source?:CashRequest["source"],category?:ExpenseCategory,requestId?:string,detail?:string)=>Promise<string>;submitHandover:(facts:string,exceptions:string,nextAction:string)=>void;runStandardAudit:(id:string,status:AuditCheckStatus,finding?:string,correctiveAction?:string)=>void;addAudit:(type:string,record:string,actor?:string)=>void;saveException:(record:string,requestId:string)=>Promise<void>;};
const RuntimeContext=createContext<RuntimeContextValue|null>(null);

export function HouseRuntimeProvider({children}:{children:React.ReactNode}){
  const {profile,user}=useAccessSession();
  // Acting-role presentation is local, not a canonical mutation. It must not
  // contend with (or bypass) the shared operational write lock.
  const [role,setRole]=useState<UiRole>(user.role);
  const [verificationFeedback,setVerificationFeedback]=useState("");
  const {state:sharedState,setState,sync,commit:commitShared,acceptCanonical}=useSharedState<RuntimeState>("house",seedRuntime,STORAGE_KEY,{normalize:value=>normalizeStored((value&&typeof value==="object"?value:{}) as Partial<RuntimeState>),prepareRemote:(value,previous)=>profile?prepareHouseStateForWrite(prepareRemote(value),profile,previous?prepareRemote(previous):undefined):{},mergeRemote,mergeLocalOnHydrate:true});
  const obstructionDisplay=useCleaningObstructionReceipts(sharedState,sync.revision,profile,user);
  const state=useMemo(()=>({...obstructionDisplay.state,role}),[obstructionDisplay.state,role]);
  const commit=useCallback((updater:(current:RuntimeState)=>RuntimeState,options?:SharedCommitOptions)=>commitShared(current=>updater({...current,role}),options),[commitShared,role]);
  const save=(updater:(current:RuntimeState)=>RuntimeState,options?:SharedCommitOptions)=>{void commit(updater,options).catch(()=>{});};
  useEffect(()=>{if(!state.simulation.playing)return;const timer=window.setInterval(()=>setState(current=>{const minute=Math.min(current.simulation.minute+15,24*60-1);const applied=applySimulationEffects(current,minute,current.simulation.scenario);return minute>=24*60-1?{...applied,simulation:{...applied.simulation,playing:false}}:applied}),1200);return()=>window.clearInterval(timer)},[state.simulation.playing,setState]);

  const value=useMemo<RuntimeContextValue>(()=>({state,sync,acceptCleaningObstructionReceipt:obstructionDisplay.acceptReceipt,
    reset:()=>save(current=>({...seedRuntime,role:current.role,simulation:current.simulation,simulationRoomSignals:current.simulationRoomSignals,simulationEventSignals:current.simulationEventSignals,auditTrail:[audit("RESET",current.role,"Shared operating state reset to clean baseline"),...seedRuntime.auditTrail]})),
    setRole,

    /** Publishing a roster records staffing truth only. It does not invent staffing gaps or auto-generate a daily plan. */
    publishRoster:(snapshot)=>save(current=>({...current,publishedRoster:snapshot,auditTrail:[audit("ROSTER",current.role,`Roster published · ${snapshot.assignments.length} assignments`,current.publishedRoster,snapshot),...current.auditTrail]}),{conflictRecovery:'DEFER_AUTOMATIC'}),

    /** Manual room control records truth. Published Standards decide what work follows from that truth. */
    setRoomStatus:(roomId,status,reason)=>save(current=>{const previous=current.rooms[roomId];if(!previous||previous===status)return current;const stamp=now();return{...current,rooms:{...current.rooms,[roomId]:status},roomControls:{...current.roomControls,[roomId]:{status,reason:reason||"Manual room control",actor:current.role,changedAt:stamp}},auditTrail:[audit("ROOM",current.role,`${roomId} ${previous} → ${status} · ${reason||"Manual room control"}`,previous,status),...current.auditTrail]}}),

    advanceSimulation:(minutes)=>setState(current=>applySimulationEffects(current,Math.min(24*60-1,current.simulation.minute+minutes),current.simulation.scenario)),
    setScenario:(scenario)=>setState(current=>applySimulationEffects(current,current.simulation.minute,scenario)),
    setSimulationPlaying:(playing)=>setState(current=>({...current,simulation:{...current.simulation,playing}})),
    generatePlan:(populate=false)=>save(current=>({...current,simulation:{...current.simulation,generatedPlan:true,populatedChecklists:false},auditTrail:[audit("PLAN",current.role,populate?"Legacy checklist population suppressed · Requirements now generate work from published Standards":"Operating plan view generated · no policy-derived work created"),...current.auditTrail]})),

    transitionTask:(id,status)=>save(current=>{const task=current.tasks.find(x=>x.id===id);if(!task||!canTransitionTask(task.status,status))return current;return{...current,tasks:current.tasks.map(x=>x.id===id?{...x,status,rejectionReason:status==="IN_PROGRESS"?undefined:x.rejectionReason}:x),auditTrail:[audit("TASK",current.role,`${task.title}: ${task.status} → ${status} · owner ${task.owner}`,task.status,status),...current.auditTrail]}}),
    attachTaskEvidence:(id,evidence)=>{if(!evidence?.trim())return;save(current=>{const task=current.tasks.find(x=>x.id===id);if(!task)return current;return{...current,tasks:current.tasks.map(x=>x.id===id?{...x,evidence:[...(x.evidence??[]),evidence.trim()]}:x),auditTrail:[audit("EVIDENCE",current.role,`${task.title} · evidence attached`),...current.auditTrail]}})},
    verifyTask:(id)=>{void(async()=>{
      setVerificationFeedback("Verifying saved work…");
      try{
        if(sync.status!=="SYNCED"||sync.pendingOffline)throw new Error("Wait for pending changes to save before verifying.");
        const task=state.tasks.find(row=>row.id===id);
        const endpoint=task?.source==="REQUIREMENT"?"/api/guest-care/tasks/verify":"/api/front-desk/tasks/verify";
        const response=await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id,expectedRevision:sync.revision})});
        const result=await response.json();
        if(!response.ok)throw new Error(result.error||"Verification failed. Nothing was verified.");
        acceptCanonical(result);setVerificationFeedback("Verification saved. The shared checklist now shows VERIFIED.");
      }catch(error){setVerificationFeedback(error instanceof Error?error.message:"Verification failed. Refresh to check canonical state.");}
    })();},
    rejectTask:(id,reason)=>save(current=>{const task=current.tasks.find(x=>x.id===id);if(!task||task.status!=="SUBMITTED")return current;return{...current,tasks:current.tasks.map(x=>x.id===id?{...x,status:"REJECTED" as const,rejectionReason:reason}:x),auditTrail:[audit("VERIFY",current.role,`${task.title} rejected · ${reason} · Requirement remains alive`,task.status,"REJECTED"),...current.auditTrail]}}),

    /** Event controls record a changed condition only; Event Standards/Requirements create any consequence. */
    cycleEventPreflight:(id)=>save(current=>{const previous=current.eventPreflight[id]??"READY",next=nextEventState(previous),linked=preflightEventMap[id];const eventItems=linked?current.eventItems.map(item=>item.id===linked?{...item,state:next}:item):current.eventItems;return{...current,eventPreflight:{...current.eventPreflight,[id]:next},eventItems,eventControls:linked?{...current.eventControls,[linked]:next}:current.eventControls,auditTrail:[audit("EVENT_PREFLIGHT",current.role,`${id}: ${previous} → ${next}`,previous,next),...current.auditTrail]}}),

    /** Guest intake records truth. Explicit containment immediately protects the room; the published Guest Case Standard governs work, verification and escalation. */
    addGuestCase:(input,submission)=>{
     const createCase=(current:RuntimeState):RuntimeState=>{
     const prior=submission&&current.guestCases.find(row=>row.id===submission.id);
     if(prior){
       if(prior.category!==input.category||prior.reservationID!==input.reservationID||prior.detail!==input.detail||prior.immediateAction!==input.immediateAction)throw Error('This submission already identifies a different guest case. Review its saved details.');
       return current;
     }
     const isBedBug=input.category==="Bed Bugs";const containment=input.containment||isBedBug;const row:GuestCase={...input,id:submission?.id||`GI-${Date.now()}`,time:now(),status:"OPEN",severity:isBedBug?"critical":input.severity,opsOwner:isBedBug?"Management":input.opsOwner,containment,followUpStatus:input.followUpStatus??"NOT_REQUIRED",guestOutcome:input.guestOutcome??"UNKNOWN"};const roomUpdate=guestContainmentRoomUpdate(row,current.role);const previousRoomState=roomUpdate?current.rooms[roomUpdate.roomId]:undefined;const roomAudit=roomUpdate?audit("ROOM_CONTAINMENT",current.role,`${roomUpdate.roomId} ${previousRoomState||"UNKNOWN"} → ${roomUpdate.status} · ${roomUpdate.control.reason}`,previousRoomState,roomUpdate.status):null;return{...current,rooms:roomUpdate?{...current.rooms,[roomUpdate.roomId]:roomUpdate.status}:current.rooms,roomControls:roomUpdate?{...current.roomControls,[roomUpdate.roomId]:roomUpdate.control}:current.roomControls,guestCases:[row,...current.guestCases],auditTrail:[...(submission?[audit("BED_DISCREPANCY",submission.actor,submission.bedAudit)]:[]),audit("GUEST",current.role,`${row.category} · ${row.guest}${row.location?` · ${row.location}`:""} logged · operational owner ${row.opsOwner}${roomUpdate?" · containment active":""}`),...(roomAudit?[roomAudit]:[]),...current.auditTrail]}};
     if(submission)return commit(createCase,{optimistic:false}).then(()=>undefined);
     save(createCase);
    },
    setGuestCaseStatus:(id,status)=>save(current=>{const g=current.guestCases.find(x=>x.id===id);if(!g)return current;return{...current,guestCases:current.guestCases.map(x=>x.id===id?{...x,status}:x),auditTrail:[audit("GUEST",current.role,`${g.id} ${g.status} → ${status}`,g.status,status),...current.auditTrail]}}),
    scheduleGuestFollowUp:(id,due)=>save(current=>{const g=current.guestCases.find(x=>x.id===id);if(!g)return current;return{...current,guestCases:current.guestCases.map(x=>x.id===id?{...x,status:"FOLLOW_UP_PENDING",followUpStatus:"DUE",followUpDue:due?.trim()||undefined,guestOutcome:"UNKNOWN"}:x),auditTrail:[audit("GUEST_FOLLOWUP",current.role,`${g.id} follow-up scheduled${due?.trim()?` · ${due.trim()}`:" · no deadline configured"}`),...current.auditTrail]}}),
    completeGuestFollowUp:(id,outcome,note)=>save(current=>{const g=current.guestCases.find(x=>x.id===id);if(!g)return current;return{...current,guestCases:current.guestCases.map(x=>x.id===id?{...x,status:"RESOLVED",followUpStatus:"COMPLETED",guestOutcome:outcome,followUpNote:note}:x),auditTrail:[audit("GUEST_FOLLOWUP",current.role,`${g.id} follow-up completed · ${outcome}${note?` · ${note}`:""}`),...current.auditTrail]}}),

    createPayment:(vendor,purpose,amount,due,owner,category)=>save(current=>{const id=`PR-${String(Date.now()).slice(-5)}`;const row={id,vendor,purpose,amount,owner:owner||current.role,due:due||"",status:"REQUESTED" as const,factura:"PENDING" as const,category};return{...current,payments:[row,...current.payments],auditTrail:[audit("PAYMENT",current.role,`${id} requested · ${vendor} · $${amount}`),...current.auditTrail]}}),
    advancePayment:(id)=>save(current=>{const p=current.payments.find(x=>x.id===id);if(!p)return current;const idx=paymentStages.indexOf(p.status),next=paymentStages[Math.min(idx+1,paymentStages.length-1)];if(next===p.status)return current;return{...current,payments:current.payments.map(x=>x.id===id?{...x,status:next}:x),auditTrail:[audit("PAYMENT",current.role,`${id} ${p.status} → ${next}`,p.status,next),...current.auditTrail]}}),
    createCashRequest:async(purpose,amount,due,_requestor,source,category,requestId,detail)=>{
      const snapshot=await fetch("/api/shared/house",{cache:"no-store"});if(!snapshot.ok)throw new Error("Canonical cash state unavailable.");const doc=await snapshot.json();
      const response=await fetch("/api/money/cash",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({purpose,amount,due,source:source||"PETTY_CASH",category,requestId,detail,expectedRevision:doc.revision})});
      const result=await response.json();if(!response.ok||!result.ok)throw new Error(result.error||"Cash request was not saved.");
      return result.cashRequest.id as string;
    },
    submitHandover:(facts,exceptions,nextAction)=>save(current=>{const h={id:`HO-${Date.now()}`,time:now(),fromRole:current.role,facts,exceptions,nextAction,submitted:true};return{...current,handovers:[h,...current.handovers],auditTrail:[audit("HANDOVER",current.role,"Shift handover submitted with open ownership preserved"),...current.auditTrail]}}),

    /** Audit records truth. Failure response is compiled by the Requirement engine from the published Standard. */
    runStandardAudit:(id,status,finding,correctiveAction)=>save(current=>{const a=current.standardAudits.find(x=>x.id===id);if(!a)return current;return{...current,standardAudits:current.standardAudits.map(x=>x.id===id?{...x,status,checkedAt:new Date().toISOString(),finding:finding||x.finding,correctiveAction:correctiveAction||x.correctiveAction}:x),auditTrail:[audit("AUDIT",current.role,`${a.area}: ${a.status} → ${status}`,a.status,status),...current.auditTrail]}}),
    saveException:async(record,requestId)=>{
      const eventId="AU-"+requestId;
      await commit(current=>{
        const previous=current.auditTrail.find(row=>row.id===eventId);
        if(previous){
          if(previous.record!==record||previous.type!=="EXCEPTION")throw Error("This exception already exists with different details.");
          return current;
        }
        return {...current,auditTrail:[{...audit("EXCEPTION",current.role,record),id:eventId},...current.auditTrail]};
      },{optimistic:false});
    },
    addAudit:(type,record,actor)=>save(current=>({...current,auditTrail:[audit(type,actor||current.role,record),...current.auditTrail]})),
  }),[state,sync,commit,setState,acceptCanonical,obstructionDisplay.acceptReceipt]);
  return <RuntimeContext.Provider value={value}>{verificationFeedback&&<div role="status" className="card">{verificationFeedback}</div>}{children}</RuntimeContext.Provider>;
}
export function useHouseRuntime(){const value=useContext(RuntimeContext);if(!value)throw new Error("useHouseRuntime must be used inside HouseRuntimeProvider");return value;}
