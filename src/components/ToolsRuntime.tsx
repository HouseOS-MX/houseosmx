"use client";
import {sameEventResults} from '@/domain/event-results-draft';
import {marketingArchived,marketingStageAllowed} from "@/domain/marketing-work";
import type {ActivityRecurrenceCommand,RecurrenceReceipt} from '@/domain/activity-recurrence-command';

import {useScheduleExperience} from '@/lib/use-schedule-experience';
import {createContext,useContext,useMemo,useRef,useState} from "react";
import {recreateCalendarBrief as recreateBrief,savedRecreation,type RecreationInput} from '@/domain/calendar-recreation';
import {useAccessSession} from "@/components/AccessGate";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import {canReadScopedTools} from '@/server/scoped-tools-access';
import {useScopedTools} from '@/lib/use-scoped-tools';
import {apapachoMessageTemplates,apapachoTrainingPrograms} from "@/config/properties/apapacho-intake";
import type {ActivityRecurrenceSeries,CalendarEvent,ChecklistTemplateDefinition,EventBriefArchiveReason,EventPlan,ExportRecord,MaintenanceStatus,MaintenanceTicket,MarketingItem,MarketingStage,MessageTemplate,RosterPerson,ScheduleAssignment,StandardTemplateDefinition,ToolsState,ToolStatus,TrainingProgressStatus} from "@/domain/tools";
import {averageGuestSpendStandardRevision} from '@/domain/event-average-guest-spend';
import type {RevenueStrategyConfig} from "@/domain/revenue-strategy";
import {assignMaintenanceTicket as applyMaintenanceAssignment,maintenanceCanSubmit,type MaintenanceAssignmentInput,validateMaintenanceAssignment} from "@/domain/maintenance-assignment";
import type {MaintenanceStepCommand} from '@/domain/maintenance-steps';
import {getClientSecuritySnapshot,isClientSecurityCurrent} from '@/lib/client-security-context';
import {useSharedState,type SharedCommitOptions,type SharedSyncState,type PreparedSharedWrite} from "@/lib/use-shared-state";
import {scheduleEditedState} from "@/domain/schedule-roster";
import {appendScheduleAssignments,publishScheduleWeek} from "@/domain/schedule-commands";
import {addDatedShift,assignResponsibility,changeResponsibilityTimes,isOperatingWeek} from "@/domain/schedule-responsibilities";
import {scheduleChanges} from '@/domain/schedule-write';
import type {ActivityTimeCorrection} from '@/domain/schedule-activities';
import {scheduleWeekSnapshot} from '@/domain/schedule-week-reset';
import {saveResponsibilityDefinition,type ResponsibilityInput} from "@/domain/schedule-responsibility-definitions";
import type {RecurringStaffingCommand} from '@/domain/schedule-recurring-staffing';
import {addScheduleTemplateSlot,editTemplateOccurrenceTimes,editedScheduleAssignment,applyScheduleTemplate,saveScheduleTemplate,templateSlotAssignment,type ScheduleTemplate,type ScheduleTemplateSlot} from "@/domain/schedule-templates";

import {createScheduleSaveRecovery,type ScheduleSaveFeedback} from '@/lib/schedule-save-recovery';

const STORAGE_KEY="houseos-tools-v3";
const id=(prefix:string)=>`${prefix}-${Date.now()}-${Math.random().toString(36).slice(2,6)}`;
const slug=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
const weekStartForDate=(date:string)=>{const parsed=new Date(`${date}T12:00:00Z`);if(Number.isNaN(parsed.getTime()))return date;const day=parsed.getUTCDay();parsed.setUTCDate(parsed.getUTCDate()-(day===0?6:day-1));return parsed.toISOString().slice(0,10);};
const inWeek=(date:string,weekStart:string)=>{const value=Date.parse(`${date}T12:00:00Z`),start=Date.parse(`${weekStart}T12:00:00Z`);return Number.isFinite(value)&&Number.isFinite(start)&&value>=start&&value<start+7*86_400_000;};
const cloneRevenueStrategy=(strategy:RevenueStrategyConfig|undefined):RevenueStrategyConfig|undefined=>strategy?{...strategy,upgrade:{...strategy.upgrade,hierarchy:[...strategy.upgrade.hierarchy]},eventRelease:{...strategy.eventRelease,steps:strategy.eventRelease.steps.map(step=>({...step}))}}:undefined;

const seedPeople:RosterPerson[]=[
  ["Jair","Front Desk",["Front Desk"]],["Cassius","Front Desk",["Front Desk","Activities","Bar"]],["Ivanna","Front Desk",["Front Desk"]],["Ellie","Front Desk",["Front Desk","Activities","Bar"]],["Tanya","Front Desk",["Front Desk","Activities"]],["Lucas","Front Desk",["Front Desk"]],["Riva","Activities",["Activities"]],["Kath","Bar",["Bar"]],["Shamed","Bar",["Bar"]],["Sham","Bar",["Bar"]],["Yoann","Bar",["Bar"]],["Lucas B","Front Desk",["Front Desk","Bar"]],["Michael","Front Desk",["Front Desk","Activities"]],["Victoria","Front Desk",["Front Desk"]],["Huichi","Activities",["Activities"]],["Arianna","Front Desk",["Front Desk"]],["Nils","Front Desk",["Front Desk"]],
].map(([name,primaryFunction,functions])=>({id:`person-${slug(String(name))}`,name:String(name),primaryFunction:primaryFunction as RosterPerson["primaryFunction"],functions:functions as RosterPerson["functions"],phone:"",photo:"",email:"",availability:"",notes:"Imported from staffing reference; verify current status before scheduling.",active:true}));

const checklists:ChecklistTemplateDefinition[]=[
  {id:"cl-room-ready",title:"Private room arrival readiness",area:"Housekeeping",version:4,status:"PUBLISHED",owner:"Cleaning Manager",changeNote:"Verification separated from cleaning completion.",items:[
    {id:"clri-1",task:"Complete room turnover",outcome:"Room is physically clean and reset for the arriving guest.",criteria:["Bed prepared","Floor clean","Surfaces reset","Amenities stocked"],evidence:"INSPECTION",verification:"SELF"},
    {id:"clri-2",task:"Verify arrival-ready condition",outcome:"Reception may safely release the room for check-in.",criteria:["All acceptance criteria observable","No maintenance blocker","No containment state"],evidence:"INSPECTION",verification:"INDEPENDENT",condition:"Before room state becomes READY"},
  ]},
  {id:"cl-friday-bathroom",title:"Friday event bathroom control",area:"Housekeeping",version:2,status:"PUBLISHED",owner:"Cleaning Manager",changeNote:"Added event-sensitive evening verification.",items:[
    {id:"clfb-1",task:"Pre-event bathroom verification",outcome:"Bathrooms enter event peak at standard.",criteria:["Fixtures clean","Floor dry","Consumables stocked","Bins controlled","Odor acceptable"],evidence:"INSPECTION",verification:"PEER",condition:"Friday event active"},
    {id:"clfb-2",task:"Event peak recovery",outcome:"Guest-use condition remains within standard during peak load.",criteria:["No visible failure","Consumables above minimum","Floor safe"],evidence:"PHOTO",verification:"MANAGER",condition:"Friday event · 21:30"},
  ]},
];

const revenueStrategy:RevenueStrategyConfig={kind:"REVENUE_INVENTORY",enabled:true,executionMode:"RECOMMEND",upgrade:{enabled:true,lookaheadDays:60,maxOccupancyPct:60,hierarchy:[12,8,6],executionMode:"RECOMMEND",requireWholeStayAvailability:true,upgradesOnly:true,avoidSplitStay:true},eventRelease:{enabled:true,releaseBasis:"TOTAL_INVENTORY",pricingMode:"RECOMMEND_PERCENT_CHANGE",steps:[
  {daysBefore:120,releasePct:.30,priceIncreasePct:0,pricingNote:"Base seasonal rate"},
  {daysBefore:90,releasePct:.10,priceIncreasePct:.15,pricingNote:"Increase price 15%"},
  {daysBefore:60,releasePct:.15,priceIncreasePct:.15,pricingNote:"Increase according to demand 15%"},
  {daysBefore:30,releasePct:.15,priceIncreasePct:.10,pricingNote:"Higher event rate 10%"},
  {daysBefore:14,releasePct:.30,priceIncreasePct:.15,pricingNote:"Highest rates, adjusted to demand 15%"},
]}};

const standards:StandardTemplateDefinition[]=[
  {id:"std-arrival-room",title:"Arrival-ready private room",area:"Rooms",version:3,status:"PUBLISHED",owner:"Housekeeping Manager",intent:"A guest enters a room that feels prepared, not merely cleaned.",criteria:["Bed presentation complete","Floor and surfaces visibly clean","Amenities complete","No unresolved maintenance issue","Room independently verified before READY"],evidence:"Inspection; photo only for exceptions",verifier:"Independent / Volunteer or Manager",frequency:"Every turnover",failureResponse:"Return room to Cleaning; keep inventory unavailable until re-verification.",changeNote:"Added explicit inventory hold on failed verification.",execution:{enabled:true,trigger:"CLOUDBEDS_ARRIVAL_READINESS",checklistId:"cl-room-ready",requiredOutcome:"Reception may safely release the room for check-in.",ownerFunction:"Cleaning",evidencePolicy:["INSPECTION"],verificationPolicy:"INDEPENDENT",independentVerification:true,deadline:{source:"SOURCE"},escalation:[]}},
  {id:"std-revenue-inventory-apapacho",title:"Apapacho revenue inventory strategy",area:"Revenue",version:1,status:"PUBLISHED",owner:"Management",intent:"Keep lower-price dorm inventory sellable farther in advance while protecting compression and applying explicit event release checkpoints.",criteria:["Upgrade only when total occupancy is below the published threshold","Scan only within the published look-ahead window","Move guests only toward a smaller/better dorm tier","Destination inventory must exist for the entire stay","Never create a split stay","Event release targets follow the published cumulative curve","No automatic Cloudbeds reservation or rate mutation in recommendation mode"],evidence:"Cloudbeds forward reservations + exact physical inventory mapping + House Calendar event dates",verifier:"Management",frequency:"Continuous scan / review daily",failureResponse:"Do not execute the recommendation when source truth is incomplete; review inventory manually and update the Standard if the strategy changes.",changeNote:"Initial Apapacho policy: <60% occupancy, 60-day scan, 12→8→6 upgrades; event release 30/10/15/15/30.",revenueStrategy},
  {id:"std-bathroom",title:"Guest bathroom operating condition",area:"Bathrooms",version:5,status:"PUBLISHED",owner:"Cleaning Manager",intent:"Bathroom condition remains safe, stocked and visibly cared for throughout guest load.",criteria:["Floor safe and acceptably dry","Toilet and sink clean","Paper and soap stocked","Bin controlled","Odor acceptable"],evidence:"Inspection + exception photo",verifier:"Peer / Manager during high load",frequency:"Base cadence + conditional event rounds",failureResponse:"Immediate recovery; repeated Friday failures enter recurring-problem review.",changeNote:"Linked cadence to house/event load."},
];

const seed:ToolsState={scheduleStatus:"DRAFT",scheduleAssignments:[],schedulePublications:{},people:seedPeople,calendarEvents:[],activityRecurrenceSeries:[],eventPlans:[],marketingItems:[],checklists,standards,trainingPrograms:apapachoTrainingPrograms,trainingProgress:[],messageTemplates:apapachoMessageTemplates,maintenanceTickets:[],exportHistory:[]};
const normalizeTools=(value:unknown):ToolsState=>{const parsed=value&&typeof value==="object"&&!Array.isArray(value)?value as Partial<ToolsState>:{};return{...seed,...parsed,people:parsed.people??seed.people,scheduleAssignments:parsed.scheduleAssignments??seed.scheduleAssignments,schedulePublications:parsed.schedulePublications??seed.schedulePublications,calendarEvents:parsed.calendarEvents??seed.calendarEvents,activityRecurrenceSeries:parsed.activityRecurrenceSeries??[],eventPlans:parsed.eventPlans??seed.eventPlans,marketingItems:parsed.marketingItems??seed.marketingItems,checklists:parsed.checklists??seed.checklists,standards:parsed.standards??seed.standards,trainingPrograms:parsed.trainingPrograms??seed.trainingPrograms,trainingProgress:parsed.trainingProgress??seed.trainingProgress,messageTemplates:parsed.messageTemplates??seed.messageTemplates,maintenanceTickets:parsed.maintenanceTickets??seed.maintenanceTickets,exportHistory:parsed.exportHistory??seed.exportHistory};};

interface ToolsContextValue{
  scheduleSave:ScheduleSaveFeedback;checkScheduleSave:()=>Promise<void>;
  correctActivityTime:(correction:ActivityTimeCorrection)=>Promise<void>;
  startScheduleWeek:(week:string)=>Promise<void>;
  clearScheduleWeek:(week:string,expected:ReturnType<typeof scheduleWeekSnapshot>)=>Promise<void>;
  refreshToolsConfirmed:()=>Promise<void>;readToolsConfirmed:()=>Promise<{state:ToolsState;revision:number}>;
  saveResponsibilityDefinition:(input:ResponsibilityInput,developmentAmendments?:boolean)=>Promise<void>;
  applyRecurringStaffing:(command:RecurringStaffingCommand)=>Promise<void>;
  saveMaintenanceStep:(ticketId:string,command:MaintenanceStepCommand)=>Promise<{ok:boolean;error?:string;uncertain?:boolean;warning?:string}>;
  refreshMaintenanceSteps:()=>Promise<void>;
  closeMaintenanceWithoutVerification:(ticket:MaintenanceTicket)=>Promise<void>;
  addDatedShift:(weekStart:string,slotId:string,date:string,start:string,end:string,personId:string)=>Promise<void>;
  assignResponsibility:(weekStart:string,slotId:string,date:string,personId:string,rowId?:string)=>Promise<void>;
  changeResponsibilityTimes:(weekStart:string,slotId:string,date:string,start:string,end:string,personId?:string)=>Promise<void>;
  saveScheduleTemplate:(template:ScheduleTemplate)=>Promise<void>;
  applyScheduleTemplate:(templateId:string,weekStart:string,propertyId:string)=>Promise<void>;
  overrideTemplateSlot:(snapshotId:string,slotId:string,date:string,start:string,end:string)=>Promise<void>;
  addScheduleTemplateSlot:(snapshotId:string,slot:ScheduleTemplateSlot)=>Promise<void>;
  recreateCalendarBrief:(input:RecreationInput,source:{event:CalendarEvent;plan:EventPlan;target?:CalendarEvent})=>Promise<{eventId:string;recovered:boolean}>;recoverRecreatedBrief:(input:RecreationInput)=>Promise<string|null>;state:ToolsState;sync:SharedSyncState;resetTools:()=>void;setScheduleStatus:(status:ToolStatus)=>void;setScheduleWeekStatus:(weekStart:string,status:ToolStatus,actor?:string,review?:{expectedWeek:ReturnType<typeof scheduleWeekSnapshot>;openCoverage?:import('@/domain/schedule-open-coverage').ScheduleOpenCoverage})=>Promise<void>;addScheduleAssignment:(row:Omit<ScheduleAssignment,"id">)=>Promise<void>;addScheduleAssignments:(rows:Omit<ScheduleAssignment,"id">[])=>Promise<void>;updateScheduleAssignment:(assignmentId:string,patch:Partial<Omit<ScheduleAssignment,"id">>)=>Promise<void>;removeScheduleAssignment:(assignmentId:string)=>Promise<void>;addPerson:(row:Omit<RosterPerson,"id">)=>void;updatePerson:(personId:string,patch:Partial<Omit<RosterPerson,"id">>,original?:Partial<RosterPerson>)=>Promise<void>;addCalendarEvent:(row:Omit<CalendarEvent,"id">,eventId?:string)=>Promise<void>;updateCalendarEvent:(id:string,patch:Partial<Omit<CalendarEvent,"id">>)=>void;setCalendarEventStatus:(id:string,status:ToolStatus)=>Promise<void>;deleteEventBrief:(id:string)=>Promise<string[]>;archiveEventBrief:(id:string,reason:EventBriefArchiveReason,otherReason?:string)=>Promise<string[]>;saveActivityRecurrence:(row:ActivityRecurrenceSeries,createOnly?:boolean)=>Promise<{created:number;updated:number;archived:number;auditWarning?:string}>;refreshActivityRecurrence:(id:string)=>Promise<{created:number;updated:number;archived:number;auditWarning?:string}>;upgradeActivityRecurrence:(id:string,standardId:string)=>Promise<{created:number;updated:number;archived:number;auditWarning?:string}>;saveEventPlan:(plan:EventPlan)=>void;saveEventPlanConfirmed:(plan:EventPlan,expected:EventPlan|undefined,publishOccurrence?:boolean,onWritePrepared?:(command:PreparedSharedWrite)=>void,eventDate?:string)=>Promise<EventPlan>;setEventPlanStatus:(id:string,status:ToolStatus)=>void;applyActivityStandardToEvent:(eventId:string,standardId:string)=>Promise<void>;generateMarketingForEvent:(eventId:string)=>void;setMarketingStage:(id:string,stage:MarketingStage)=>Promise<void>;setMarketingPromiseStatus:(id:string,status:MarketingItem["promiseStatus"])=>Promise<void>;saveChecklist:(template:ChecklistTemplateDefinition,expected?:ChecklistTemplateDefinition)=>Promise<void>;cloneChecklistVersion:(id:string)=>void;setChecklistStatus:(id:string,status:ToolStatus)=>void;saveStandard:(template:StandardTemplateDefinition)=>void;saveStandardConfirmed:(template:StandardTemplateDefinition,expected:StandardTemplateDefinition|undefined,source?:{event:CalendarEvent;plan:EventPlan},onWritePrepared?:(command:PreparedSharedWrite)=>void)=>Promise<StandardTemplateDefinition>;cloneStandardVersion:(id:string)=>void;setStandardStatus:(id:string,status:ToolStatus)=>void;setTrainingProgress:(personId:string,programId:string,moduleId:string,status:TrainingProgressStatus,verifiedBy?:string)=>Promise<void>;setMessageTemplateStatus:(id:string,status:MessageTemplate["status"])=>void;setMaintenanceRoute:(ticketId:string,route:NonNullable<MaintenanceTicket['repairRoute']>)=>Promise<MaintenanceTicket|undefined>;addMaintenanceTicket:(row:Omit<MaintenanceTicket,"id">,ticketId?:string)=>Promise<MaintenanceTicket|undefined>;assignMaintenanceTicket:(id:string,input:MaintenanceAssignmentInput)=>Promise<{ok:boolean;error?:string}>;setMaintenanceStatus:(id:string,status:MaintenanceStatus,verification?:string)=>Promise<{ok:boolean;error?:string}>;addMaintenanceEvidence:(id:string,evidence:string,requestId?:string)=>Promise<void>;recordExport:(row:Omit<ExportRecord,"id"|"generatedAt">)=>void;
}
const ToolsContext=createContext<ToolsContextValue|null>(null);

export function ToolsRuntimeProvider({children}:{children:React.ReactNode}){
  const {profile,user}=useAccessSession();
  if(profile&&hasPropertyAccess(profile,'8335835769864192')){
    const identity=`${user.id}:${JSON.stringify(profile)}`;
    if(hasPermission(profile,"TOOLS"))return <ConnectedToolsRuntime key={identity}>{children}</ConnectedToolsRuntime>;
    if(canReadScopedTools(profile))return <ScopedToolsRuntime key={identity}>{children}</ScopedToolsRuntime>;
  }
  return <ToolsRuntimeValue state={restrictedTools} sync={restrictedSync} commit={rejectRestrictedSave}>{children}</ToolsRuntimeValue>;
}
// No subscription, seed initialization, local cache or queued replay for a scope
// this session cannot read. The API remains the authority for every Tools write.
const restrictedTools:ToolsState={scheduleStatus:"DRAFT",scheduleAssignments:[],schedulePublications:{},people:[],calendarEvents:[],activityRecurrenceSeries:[],eventPlans:[],marketingItems:[],checklists:[],standards:[],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]};
const restrictedSync:SharedSyncState={status:"RESTRICTED",revision:0,pendingOffline:false};
const rejectRestrictedSave=async():Promise<ToolsState>=>{throw new Error("Tools access is not granted to this profile.")};
function ScopedToolsRuntime({children}:{children:React.ReactNode}){
 const {user,profile}=useAccessSession();
 const runtime=useScopedTools(`${user.id}:${JSON.stringify(profile)}`,restrictedTools);
 return <ToolsRuntimeValue {...runtime}>{children}</ToolsRuntimeValue>;
}
function ConnectedToolsRuntime({children}:{children:React.ReactNode}){
  const {state,sync,commit,acceptCanonical}=useSharedState<ToolsState>("tools",seed,STORAGE_KEY,{normalize:normalizeTools});
  return <ToolsRuntimeValue state={state} sync={sync} commit={commit} acceptCanonical={acceptCanonical}>{children}</ToolsRuntimeValue>;
}
function ToolsRuntimeValue({children,state,sync,commit,acceptCanonical}:{children:React.ReactNode;state:ToolsState;sync:SharedSyncState;commit:(updater:(current:ToolsState)=>ToolsState,options?:SharedCommitOptions)=>Promise<ToolsState>;acceptCanonical?:(envelope:{scope:string;revision:number;state:ToolsState|null;updatedAt:string|null;updatedBy:string|null})=>void}){
  const {user}=useAccessSession();
  const scheduleSaving=useRef(false);
  const [scheduleSave,setScheduleSave]=useState<ScheduleSaveFeedback>({phase:'IDLE',message:''});
  const startScheduleExperience=useScheduleExperience(scheduleSave);
  const scheduleRecovery=useRef<ReturnType<typeof createScheduleSaveRecovery>|null>(null);if(!scheduleRecovery.current)scheduleRecovery.current=createScheduleSaveRecovery();
  const scheduleRevision=useRef(sync.revision);scheduleRevision.current=Math.max(scheduleRevision.current,sync.revision);
  const maintenanceSaving=useRef(false);
  const maintenanceRevision=useRef(0);maintenanceRevision.current=Math.max(maintenanceRevision.current,sync.revision);
  const acceptMaintenance=async(response:Response,authority:ReturnType<typeof getClientSecuritySnapshot>,receipt?:{ticketId:string;operationId:string})=>{
    const envelope=await response.json().catch(()=>null);
    if(!isClientSecurityCurrent(authority))throw Error('Access changed; reopen Maintenance under the current session.');
    if(!response.ok||!envelope?.state||!Number.isFinite(envelope.revision)||!acceptCanonical)throw Error(envelope?.error||'Canonical Maintenance readback is unavailable.');
    if(envelope.revision<maintenanceRevision.current)throw Error('Newer saved Maintenance is already visible. The older response was not applied; refresh before retrying.');
    if(receipt&&!envelope.state.maintenanceTickets?.some((ticket:MaintenanceTicket)=>ticket.id===receipt.ticketId&&ticket.workSteps?.history.some(entry=>entry.id===receipt.operationId)))throw Error('Step save receipt is unconfirmed. Retry the same action to recover its canonical receipt.');
    maintenanceRevision.current=envelope.revision;acceptCanonical(envelope);return envelope;
  };
  const recurrenceRequest=async(command:ActivityRecurrenceCommand)=>{
    let receipt:RecurrenceReceipt|undefined;
    await commit(state=>state,{optimistic:false,recurrence:command,onRecurrenceSaved:result=>{receipt=result;}});
    if(!receipt)throw Error('Recurring Activity save is unconfirmed. Refresh before retrying.');
    return receipt;
  };
  const scheduleRequest=async(body:Record<string,unknown>)=>{
    if(scheduleSaving.current)throw Error('A Schedule change is already saving.');
    if(sync.status!=='SYNCED'||!acceptCanonical)throw Error('Canonical Schedule is unavailable. Refresh before editing.');
    const authority=getClientSecuritySnapshot();
    if(authority.phase!=='VERIFIED')throw Error('Session verification is unavailable. No Schedule change was sent; keep your draft until verification succeeds.');
    scheduleSaving.current=true;startScheduleExperience();
    try{await scheduleRecovery.current!.save({body,before:state,revision:sync.revision,accessIdentity:authority.identity,latestRevision:()=>scheduleRevision.current,isCurrent:()=>authority.phase==='VERIFIED'&&isClientSecurityCurrent(authority),accept:acceptCanonical,feedback:setScheduleSave});}
    finally{scheduleSaving.current=false;}
  };
  const scheduleCommit=async(updater:(current:ToolsState)=>ToolsState)=>{const changes=scheduleChanges(state,updater(state));if(changes.length)await scheduleRequest({mode:'EDIT',changes});};
  const save=(updater:(current:ToolsState)=>ToolsState)=>{void commit(updater);};
  const saveMarketing=async(itemId:string,patch:Pick<MarketingItem,"stage">|Pick<MarketingItem,"promiseStatus">)=>{
    if(sync.status!=="SYNCED")throw Error("Refresh saved Marketing before editing.");
    const expected=state.marketingItems.find(item=>item.id===itemId);
    if(!expected)throw Error("Marketing task unavailable. Refresh before editing.");
    const next={...expected,...patch};
    const saved=await commit(current=>{
      const matches=current.marketingItems.filter(item=>item.id===itemId);
      const event=current.calendarEvents.find(row=>row.id===expected.eventId);
      if(matches.length!==1||matches[0]!==expected||marketingArchived(expected,event))throw Error("Marketing task changed or archived. Refresh before editing.");
      if("stage" in patch&&!marketingStageAllowed(expected,patch.stage))throw Error("Operations must accept the promise first.");
      if("promiseStatus" in patch&&(expected.promiseStatus!=="PENDING"||!expected.operationalPromise?.trim()||!["ACCEPTED","REJECTED"].includes(patch.promiseStatus)))throw Error("Review the current promise before deciding.");
      return {...current,marketingItems:current.marketingItems.map(item=>item===expected?next:item)};
    },{optimistic:false});
    const rows=saved.marketingItems.filter(item=>item.id===itemId);
    if(rows.length!==1||rows[0].eventId!==next.eventId||rows[0].stage!==next.stage||rows[0].promiseStatus!==next.promiseStatus||rows[0].deliverable!==next.deliverable)
      throw Error("Marketing change unconfirmed. Refresh and check this task before retrying.");
  };
  const lifecycle=async(eventId:string,body:Record<string,unknown>)=>{const response=await fetch(`/api/events/${encodeURIComponent(eventId)}/brief-lifecycle`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});const result=await response.json();if(!response.ok)throw new Error(result.error||"Brief lifecycle change was not saved.");if(!acceptCanonical)throw new Error("Canonical refresh is unavailable.");acceptCanonical(result);return Array.isArray(result.warnings)?result.warnings as string[]:[];};
  const recoverRecreatedBrief=async(input:RecreationInput)=>{
    if(!acceptCanonical)throw Error('Canonical Tools readback is unavailable. Refresh before retrying this Save.');
    const response=await fetch('/api/shared/tools',{cache:'no-store'}),envelope=await response.json();
    if(!response.ok||!envelope?.state||!Number.isFinite(envelope.revision))throw Error(envelope?.error||'Canonical Tools readback is unavailable.');
    const canonical=normalizeTools(envelope.state),found=savedRecreation(canonical,input);
    acceptCanonical({...envelope,state:canonical});return found;
  };
  const value=useMemo<ToolsContextValue>(()=>({
    scheduleSave,checkScheduleSave:()=>scheduleRecovery.current!.check(),
    correctActivityTime:async(correction)=>{await scheduleRequest({mode:'ACTIVITY_TIME',correction});},
    state,sync,
    closeMaintenanceWithoutVerification:async(ticket)=>{
      const authority=getClientSecuritySnapshot();
      if(maintenanceSaving.current||sync.status!=='SYNCED'||authority.phase!=='VERIFIED')throw Error('Refresh Maintenance before closing this ticket.');
      maintenanceSaving.current=true;
      try{
        const response=await fetch(`/api/maintenance/${encodeURIComponent(ticket.id)}/owner-close`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({status:ticket.status,stepsRevision:ticket.workSteps?.revision??0}),signal:AbortSignal.timeout(15000)});
        const saved=await acceptMaintenance(response,authority);
        if(!saved.state.maintenanceTickets?.some((row:MaintenanceTicket)=>row.id===ticket.id&&row.ownerClosure))throw Error('Owner closure was not confirmed. Refresh and check the queue.');
      }finally{maintenanceSaving.current=false;}
    },
    refreshMaintenanceSteps:async()=>{if(maintenanceSaving.current)throw Error('A repair step is already saving.');const authority=getClientSecuritySnapshot();await acceptMaintenance(await fetch('/api/shared/tools',{cache:'no-store',signal:AbortSignal.timeout(15000)}),authority);},
    saveMaintenanceStep:async(ticketId,command)=>{
      if(maintenanceSaving.current)return{ok:false,error:'A repair step is already saving.'};
      if(sync.status!=='SYNCED'||!acceptCanonical)return{ok:false,error:'Canonical Maintenance is unavailable. Refresh saved steps before editing.'};
      maintenanceSaving.current=true;const authority=getClientSecuritySnapshot();
      try{
        const response=await fetch(`/api/maintenance/${encodeURIComponent(ticketId)}/steps`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(command),signal:AbortSignal.timeout(15000)});
        if(!response.ok){const body=await response.json().catch(()=>null);return{ok:false,error:body?.error||`Step was not confirmed (${response.status}).`,uncertain:response.status>=500};}
        const envelope=await acceptMaintenance(response,authority,{ticketId,operationId:command.operationId});return{ok:true,warning:envelope.auditWarning};
      }catch(error){return{ok:false,error:error instanceof Error?error.message:'Step save outcome is unconfirmed.',uncertain:true};}
      finally{maintenanceSaving.current=false;}
    },
    recoverRecreatedBrief,
    recreateCalendarBrief:async(input,source)=>{
      let eventId='';
      try{
        await commit(s=>{
          if(JSON.stringify(s.calendarEvents.find(e=>e.id===source.event.id))!==JSON.stringify(source.event)||JSON.stringify(s.eventPlans.find(p=>p.id===source.plan.id))!==JSON.stringify(source.plan))throw Error('Source brief changed. Refresh the preview before recreating.');
          if(input.targetId&&JSON.stringify(s.calendarEvents.find(e=>e.id===input.targetId))!==JSON.stringify(source.target))throw Error('Destination changed. Refresh and review it before attaching planning.');
          const result=recreateBrief(s,input);eventId=result.eventId;return result.state;
        },{optimistic:false});
        return{eventId,recovered:false};
      }catch(error){
        const message=error instanceof Error?error.message:'Save response unavailable.';
        try{const found=await recoverRecreatedBrief(input);if(found)return{eventId:found,recovered:true};}
        catch{throw Error(message+' Save is unconfirmed. Use Check saved draft or open the destination before retrying.');}
        throw Error(message+' No matching result was found in the latest canonical read. Your preview is retained.');
      }
    },
    startScheduleWeek:async week=>scheduleRequest({mode:'NEW',week,expectedWeek:scheduleWeekSnapshot(state,week)}),
    clearScheduleWeek:async(week,expectedWeek)=>scheduleRequest({mode:'CLEAR',week,expectedWeek}),
    refreshToolsConfirmed:async()=>{if(!acceptCanonical)throw new Error('Canonical Tools refresh is unavailable.');const response=await fetch('/api/shared/tools',{cache:'no-store'});const result=await response.json();if(!response.ok)throw new Error(result.error||'Canonical Tools refresh is unavailable.');acceptCanonical(result);},
    readToolsConfirmed:async()=>{
      if(!acceptCanonical)throw Error('Saved Tools are unavailable.');const authority=getClientSecuritySnapshot();
      const response=await fetch('/api/shared/tools',{cache:'no-store'}),result=await response.json();
      if(!isClientSecurityCurrent(authority)||authority.phase!=='VERIFIED')throw Error('Access changed. The earlier saved view was not applied.');
      if(!response.ok||result.scope!=='tools'||!Number.isSafeInteger(result.revision)||!result.state||!Array.isArray(result.state.eventPlans)||!Array.isArray(result.state.standards)||!Array.isArray(result.state.calendarEvents))throw Error('Saved Tools could not be confirmed.');
      acceptCanonical(result);return{state:result.state as ToolsState,revision:result.revision};
    },
    saveResponsibilityDefinition:async(input,developmentAmendments=false)=>{const responsibilityId=id("RSP");await scheduleCommit(s=>saveResponsibilityDefinition(s,input,()=>responsibilityId,developmentAmendments));},
    applyRecurringStaffing:async(command)=>{await scheduleRequest({mode:'APPLY_RECURRING',...command});},
    addDatedShift:async(weekStart,slotId,date,start,end,personId)=>{await scheduleCommit(s=>addDatedShift(s,weekStart,slotId,date,start,end,personId,()=>id("SCH"),()=>id("RSP")));},
    assignResponsibility:async(weekStart,slotId,date,personId,rowId)=>{await scheduleCommit(s=>assignResponsibility(s,weekStart,slotId,date,personId,()=>id("SCH"),rowId));},
    changeResponsibilityTimes:async(weekStart,slotId,date,start,end,personId)=>{
      await scheduleCommit(s=>{
        const timed=changeResponsibilityTimes(s,weekStart,slotId,date,start,end);
        return personId?assignResponsibility(timed,weekStart,slotId,date,personId,()=>id("SCH")):timed;
      });
    },
    saveScheduleTemplate:async(template)=>{await scheduleCommit(s=>saveScheduleTemplate(s,template));},
    applyScheduleTemplate:async(templateId,weekStart,propertyId)=>{await scheduleCommit(s=>applyScheduleTemplate(s,templateId,weekStart,propertyId,()=>id("STW")));},
    overrideTemplateSlot:async(snapshotId,slotId,date,start,end)=>{await scheduleCommit(s=>editTemplateOccurrenceTimes(s,snapshotId,slotId,date,start,end));},
    addScheduleTemplateSlot:async(snapshotId,slot)=>{await scheduleCommit(s=>addScheduleTemplateSlot(s,snapshotId,slot));},
    resetTools:()=>save(()=>seed),
    setScheduleStatus:(scheduleStatus)=>save(s=>({...s,scheduleStatus,scheduleAssignments:s.scheduleAssignments.map(a=>({...a,status:scheduleStatus}))})),
    setScheduleWeekStatus:async(weekStart,status,actor="House OS user",review)=>{if(status==='PUBLISHED')await scheduleRequest({mode:'PUBLISH',week:weekStart,expectedWeek:review?.expectedWeek??scheduleWeekSnapshot(state,weekStart),...(review?.openCoverage?{openCoverage:review.openCoverage}:{})});else await scheduleCommit(s=>publishScheduleWeek(s,weekStart,status,actor));},
    addScheduleAssignment:async(row)=>{await scheduleCommit(s=>appendScheduleAssignments(s,[row],()=>id("SCH")));},
    addScheduleAssignments:async(rows)=>{await scheduleCommit(s=>appendScheduleAssignments(s,rows,()=>id("SCH")));},
    updateScheduleAssignment:async(assignmentId,patch)=>{await scheduleCommit(s=>{const existing=s.scheduleAssignments.find(a=>a.id===assignmentId);if(!existing)throw new Error("Assignment changed. Refresh first.");const updated=editedScheduleAssignment(s,existing,patch);return scheduleEditedState(s,s.scheduleAssignments.map(row=>row.id===assignmentId?updated:row),new Set([weekStartForDate(existing.date),weekStartForDate(updated.date)]),Boolean(s.scheduleTemplateWeeks?.some(week=>week.weekStart===weekStartForDate(existing.date)&&isOperatingWeek(week,s))));});},
    removeScheduleAssignment:async(assignmentId)=>{await scheduleCommit(s=>{const existing=s.scheduleAssignments.find(a=>a.id===assignmentId);if(!existing)throw new Error("Assignment changed. Refresh first.");return scheduleEditedState(s,s.scheduleAssignments.filter(row=>row.id!==assignmentId),new Set([weekStartForDate(existing.date)]));});},
    addPerson:(row)=>save(s=>({...s,people:[...s.people,{...row,id:id("PERSON")}]})),
    updatePerson:async(personId,patch,original)=>{await commit(s=>{
      const current=s.people.find(person=>person.id===personId);
      if(!current)throw Error("This staff profile is unavailable.");
      const changed=(Object.keys(patch) as (keyof typeof patch)[]).filter(key=>JSON.stringify(current[key])!==JSON.stringify(patch[key]));
      if(!changed.length)return s;
      if(original&&changed.some(key=>JSON.stringify(current[key])!==JSON.stringify(original[key])))throw Error("Someone edited the same profile field. Your draft is retained for review.");
      return {...s,people:s.people.map(p=>p.id===personId?{...p,...patch}:p),scheduleAssignments:patch.name?s.scheduleAssignments.map(a=>a.personId===personId?{...a,person:String(patch.name)}:a):s.scheduleAssignments};
    },{optimistic:false});},
    addCalendarEvent:async(row,eventId=id("EVT"))=>{
      await commit(current=>{
        const existing=current.calendarEvents.find(event=>event.id===eventId);
        if(existing){
          if(!Object.entries(row).every(([key,value])=>existing[key as keyof CalendarEvent]===value))
            throw Error("This draft was already saved with other details. Review its original calendar entry.");
          return current;
        }
        return {...current,calendarEvents:[...current.calendarEvents,{...row,id:eventId}]};
      },{optimistic:false});
    },
    updateCalendarEvent:(eventId,patch)=>save(s=>({...s,calendarEvents:s.calendarEvents.map(e=>e.id===eventId?{...e,...patch,status:"DRAFT",recurrenceOverride:e.recurrenceSeriesId?true:e.recurrenceOverride}:e)})),
    setCalendarEventStatus:async(eventId,status)=>{
      // Only a repair needs a client-side checklist. Normal publication is linked on the server.
      const repair=status==="PUBLISHED" && state.calendarEvents.some(e=>e.id===eventId&&e.status==="PUBLISHED"&&e.type==="ACTIVITY");
      const linking=repair?await import("@/domain/activity-publication"):null;
      const saved=await commit(current=>{
        const event=current.calendarEvents.find(e=>e.id===eventId);
        if(!event)throw Error("Calendar entry unavailable. Refresh before trying again.");
        if(linking && event.status==="PUBLISHED" && event.type==="ACTIVITY" && event.activityStandardId && !event.recurrenceSeriesId && !event.briefArchive){
          if(current.eventPlans.some(plan=>plan.eventId===eventId))return current;
          return {...current,eventPlans:[...current.eventPlans,linking.checklistForActivity(event,current.standards)]};
        }
        return {...current,calendarEvents:current.calendarEvents.map(e=>e.id===eventId?{...e,status}:e)};
      },{optimistic:false});
      const confirmed=saved.calendarEvents.find(e=>e.id===eventId);
      if(confirmed?.status!==status)throw Error("Calendar update unconfirmed. Refresh to check the saved date.");
      if(status==="PUBLISHED" && confirmed.type==="ACTIVITY" && confirmed.activityStandardId && !saved.eventPlans.some(plan=>plan.eventId===eventId))
        throw Error("Checklist link unconfirmed. Refresh and check this date before retrying.");
    },
    deleteEventBrief:async(eventId)=>lifecycle(eventId,{action:"DELETE_DRAFT"}),
    archiveEventBrief:async(eventId,reason,otherReason)=>lifecycle(eventId,{action:"ARCHIVE",reason,otherReason}),
    saveActivityRecurrence:async(series,createOnly)=>recurrenceRequest({action:createOnly?'CREATE':'SAVE',series}),
    refreshActivityRecurrence:async(seriesId)=>recurrenceRequest({action:'REFRESH',seriesId}),
    upgradeActivityRecurrence:async(seriesId,standardId)=>recurrenceRequest({action:'UPGRADE',seriesId,standardId}),
    saveEventPlanConfirmed:async(plan,expected,publishOccurrence=false,onWritePrepared,eventDate)=>{
      const saved=await commit(s=>{
        const events=s.calendarEvents.filter(e=>e.id===plan.eventId),event=events[0];
        const plans=s.eventPlans.filter(p=>p.eventId===plan.eventId||p.id===plan.id),current=plans[0];
        if(events.length!==1||event.briefArchive||event.status==='ARCHIVED'||eventDate&&event.date!==eventDate||
          plans.length>1||current&&(current.id!==plan.id||current.eventId!==plan.eventId||current.status==='ARCHIVED')||
          !sameEventResults(current,expected))throw Error('Event plan changed. Review the latest plan before saving. Nothing was overwritten.');
        return {...s,eventPlans:current?s.eventPlans.map(p=>p.id===current.id?plan:p):[...s.eventPlans,plan],
          calendarEvents:publishOccurrence?s.calendarEvents.map(e=>e.id===plan.eventId?{...e,status:"PUBLISHED" as const}:e):s.calendarEvents};
      },{optimistic:false,onWritePrepared});
      const matches=saved.eventPlans.filter(row=>row.eventId===plan.eventId&&row.id===plan.id);
      if(matches.length!==1)throw Error('A unique canonical saved Event Plan could not be confirmed.');
      return matches[0];
    },
    saveEventPlan:(plan)=>save(s=>({...s,eventPlans:s.eventPlans.some(x=>x.id===plan.id)?s.eventPlans.map(x=>x.id===plan.id?plan:x):[...s.eventPlans,plan]})),
    setEventPlanStatus:(planId,status)=>save(s=>({...s,eventPlans:s.eventPlans.map(p=>p.id===planId?{...p,status}:p),calendarEvents:s.calendarEvents.map(e=>s.eventPlans.find(p=>p.id===planId)?.eventId===e.id?{...e,status}:e)})),
    applyActivityStandardToEvent:async(eventId,standardId)=>{
      const {recurringPlanFromStandard}=await import("@/domain/activity-recurrence");
      await commit(s=>{
      const event=s.calendarEvents.find(e=>e.id===eventId),standard=s.standards.find(row=>row.id===standardId),definition=standard?.activityDefinition;
      if(!event||event.type!=="ACTIVITY"||!standard||standard.status!=="PUBLISHED"||!definition)return s;
      const existing=s.eventPlans.find(plan=>plan.eventId===eventId);
      const plan=recurringPlanFromStandard(eventId,standard,existing,undefined,{...event,title:definition.title,start:definition.start});
      const generated:MarketingItem[]=[{id:id("MK"),eventId,title:`${definition.title} · brief`,owner:"Marketing",due:"T-7",channel:"Campaign",deliverable:"Brief + creative direction",stage:"BRIEF",promiseStatus:definition.guestPromise?"PENDING":"NONE",operationalPromise:definition.guestPromise,status:"DRAFT"},{id:id("MK"),eventId,title:`${definition.title} · reminder`,owner:"Marketing",due:"T-1",channel:"Stories / WhatsApp",deliverable:"Reminder + logistics",stage:"BRIEF",promiseStatus:"NONE",status:"DRAFT"},{id:id("MK"),eventId,title:`${definition.title} · content capture`,owner:"Event lead",due:"Event",channel:"Content library",deliverable:"Atmosphere + guest interaction + vertical video",stage:"BRIEF",promiseStatus:"NONE",status:"DRAFT"}];
      const marketing=s.marketingItems.some(item=>item.eventId===eventId)?s.marketingItems:[...s.marketingItems,...generated];
      return{...s,calendarEvents:s.calendarEvents.map(row=>row.id===eventId?{...row,title:definition.title,start:definition.start,end:definition.end,location:definition.location,owner:definition.owner,expectedAttendance:definition.expectedAttendance,promise:definition.guestPromise,guestFacing:true,status:"PUBLISHED",activityStandardId:standard.id,activityStandardVersion:standard.version}:row),eventPlans:existing?s.eventPlans.map(row=>row.id===existing.id?plan:row):[...s.eventPlans,plan],marketingItems:marketing};
    });},
    generateMarketingForEvent:(eventId)=>save(s=>{const event=s.calendarEvents.find(e=>e.id===eventId);if(!event||s.marketingItems.some(m=>m.eventId===eventId))return s;const generated:MarketingItem[]=[{id:id("MK"),eventId,title:`${event.title} · brief`,owner:"Marketing",due:"T-7",channel:"Campaign",deliverable:"Brief + creative direction",stage:"BRIEF",promiseStatus:event.promise?"PENDING":"NONE",operationalPromise:event.promise,status:"DRAFT"},{id:id("MK"),eventId,title:`${event.title} · reminder`,owner:"Marketing",due:"T-1",channel:"Stories / WhatsApp",deliverable:"Reminder + logistics",stage:"BRIEF",promiseStatus:"NONE",status:"DRAFT"},{id:id("MK"),eventId,title:`${event.title} · content capture`,owner:"Event lead",due:"Event",channel:"Content library",deliverable:"Atmosphere + guest interaction + vertical video",stage:"BRIEF",promiseStatus:"NONE",status:"DRAFT"}];return{...s,marketingItems:[...s.marketingItems,...generated]};}),
    setMarketingStage:(itemId,stage)=>saveMarketing(itemId,{stage}),
    setMarketingPromiseStatus:(itemId,promiseStatus)=>saveMarketing(itemId,{promiseStatus}),
    saveChecklist:async(template,expected)=>{
      await commit(current=>{
        const prior=current.checklists.find(row=>row.id===template.id);
        if(JSON.stringify(prior)===JSON.stringify(template))return current;
        if(expected&&JSON.stringify(prior)!==JSON.stringify(expected))throw Error("Checklist changed. Review the current version before applying your draft.");
        return {...current,checklists:prior?current.checklists.map(row=>row.id===template.id?template:row):[...current.checklists,template]};
      },{optimistic:false});
    },
    cloneChecklistVersion:(templateId)=>save(s=>{const source=s.checklists.find(x=>x.id===templateId);if(!source)return s;const clone={...source,id:id("CL"),version:source.version+1,status:"DRAFT" as const,changeNote:"New version draft",items:source.items.map(i=>({...i,id:id("CLI")}))};return{...s,checklists:[clone,...s.checklists]};}),
    setChecklistStatus:(templateId,status)=>save(s=>({...s,checklists:s.checklists.map(c=>c.id===templateId?{...c,status}:c)})),
    saveStandard:(template)=>save(s=>({...s,standards:s.standards.some(x=>x.id===template.id)?s.standards.map(x=>x.id===template.id?template:x):[...s.standards,template]})),
    saveStandardConfirmed:async(template,expected,source,onWritePrepared)=>{const saved=await commit(s=>{if(source&&(JSON.stringify(s.calendarEvents.find(row=>row.id===source.event.id))!==JSON.stringify(source.event)||JSON.stringify(s.eventPlans.find(row=>row.id===source.plan.id))!==JSON.stringify(source.plan)))throw new Error("Source Event brief changed. Reload and review before recreating; nothing was saved.");const current=s.standards.find(row=>row.id===template.id);if(JSON.stringify(current)===JSON.stringify(template))return s;if(JSON.stringify(current)!==JSON.stringify(expected))throw new Error("Activity Standard changed. Reload and review before saving; nothing was overwritten.");return{...s,standards:current?s.standards.map(row=>row.id===template.id?template:row):[...s.standards,template]};},{optimistic:false,onWritePrepared});const rows=saved.standards.filter(row=>row.id===template.id);if(rows.length!==1)throw Error("A unique saved Activity Standard could not be confirmed.");return rows[0];},
    cloneStandardVersion:(standardId)=>save(s=>{const source=s.standards.find(x=>x.id===standardId);if(!source)return s;if(source.status==='PUBLISHED'&&source.activityDefinition?.successMeasures?.some(measure=>measure.metric==='averageGuestSpend')){const revision=averageGuestSpendStandardRevision(s,source.id,id('STD'),user.displayName,new Date().toISOString());return{...s,standards:[revision,...s.standards]};}const clone={...source,id:id("STD"),version:source.version+1,status:"DRAFT" as const,changeNote:"New version draft",execution:source.execution?{...source.execution,conditions:source.execution.conditions?.map(condition=>({...condition})),escalation:source.execution.escalation.map(step=>({...step,notify:[...step.notify]})),evidencePolicy:[...source.execution.evidencePolicy]}:undefined,revenueStrategy:cloneRevenueStrategy(source.revenueStrategy),activityDefinition:source.activityDefinition?{...source.activityDefinition,experienceStandards:[...(source.activityDefinition.experienceStandards||[])],antiStandards:[...(source.activityDefinition.antiStandards||[])],decisionRules:[...(source.activityDefinition.decisionRules||[])],successMeasures:(source.activityDefinition.successMeasures||[]).map(measure=>({...measure})),dependencies:[...source.activityDefinition.dependencies],contingencies:[...source.activityDefinition.contingencies],contentCapture:[...source.activityDefinition.contentCapture],closeConditions:[...source.activityDefinition.closeConditions],departmentWork:source.activityDefinition.departmentWork.map(row=>({...row}))}:undefined};return{...s,standards:[clone,...s.standards]};}),
    setStandardStatus:(standardId,status)=>save(s=>({...s,standards:s.standards.map(c=>c.id===standardId?{...c,status}:c)})),
    setTrainingProgress:async(personId,programId,moduleId,status,verifiedBy)=>{await commit(s=>{const existing=s.trainingProgress.find(x=>x.personId===personId&&x.programId===programId&&x.moduleId===moduleId);const row={...existing,id:existing?.id||id("TRP"),personId,programId,moduleId,status,completedAt:status==="CERTIFIED"||status==='COMPLETED'?new Date().toISOString():existing?.completedAt,verifiedBy:verifiedBy||existing?.verifiedBy};return{...s,trainingProgress:existing?s.trainingProgress.map(x=>x.id===existing.id?row:x):[...s.trainingProgress,row]};});},
    setMessageTemplateStatus:(templateId,status)=>save(s=>({...s,messageTemplates:s.messageTemplates.map(m=>m.id===templateId?{...m,status}:m)})),
    addMaintenanceTicket:async(row,ticketId=id("MT"))=>{
      const saved=await commit(current=>{
        const prior=current.maintenanceTickets.find(ticket=>ticket.id===ticketId);
        if(prior){
          if((['title','area','detail','assetId','problemClass','severity','owner','repairRoute'] as const).some(key=>prior[key]!==row[key]))
            throw Error("A ticket already exists for this draft. Review it before changing the report.");
          return current;
        }
        return {...current,maintenanceTickets:[{...row,id:ticketId},...current.maintenanceTickets]};
      },{optimistic:false});
      return saved.maintenanceTickets.find(t=>t.id===ticketId);
    },
    setMaintenanceRoute:async(ticketId,repairRoute)=>{
      const saved=await commit(s=>({...s,maintenanceTickets:s.maintenanceTickets.map(t=>t.id===ticketId?{...t,repairRoute}:t)}),{optimistic:false});
      return saved.maintenanceTickets.find(t=>t.id===ticketId);
    },
    assignMaintenanceTicket:async(ticketId,input)=>{const validation=validateMaintenanceAssignment(state.people,input);if(!validation.ok)return validation;const ticket=state.maintenanceTickets.find(t=>t.id===ticketId);if(!ticket)return{ok:false,error:"Maintenance ticket not found."};try{await commit(s=>({...s,maintenanceTickets:s.maintenanceTickets.map(t=>t.id===ticketId?applyMaintenanceAssignment(t,validation.person,input,new Date().toISOString()):t)}));return{ok:true};}catch(error){return{ok:false,error:error instanceof Error?error.message:"Assignment was not saved. Retry explicitly."};}},
    setMaintenanceStatus:async(ticketId,status,verification)=>{
      try{
        const saved=await commit(s=>{
          const ticket=s.maintenanceTickets.find(t=>t.id===ticketId);
          if(!ticket)throw new Error("Maintenance ticket not found. Refresh before editing.");
          if(status==="ASSIGNED"&&!ticket.assignedPersonId)throw new Error("A named maintenance assignee is required.");
          if(status==="SUBMITTED"&&!maintenanceCanSubmit(ticket))throw new Error("Assigned work, a required outcome and a due commitment are required before submission.");
          return{...s,maintenanceTickets:s.maintenanceTickets.map(t=>t.id===ticketId?{...t,status,verification:verification||t.verification}:t)};
        });
        if(saved.maintenanceTickets.find(t=>t.id===ticketId)?.status!==status)return{ok:false,error:"Status was not saved. Showing canonical Maintenance; refresh before retrying."};
        return{ok:true};
      }catch(error){return{ok:false,error:error instanceof Error?error.message:"Status was not saved. Retry explicitly."};}
    },
    addMaintenanceEvidence:async(ticketId,evidence,requestId=id("EVIDENCE"))=>{
      await commit(s=>{
        const ticket=s.maintenanceTickets.find(row=>row.id===ticketId);
        if(!ticket)throw Error("Maintenance ticket is unavailable.");
        const receipts=ticket.evidenceReceipts||{};
        if(Object.hasOwn(receipts,requestId)){
          if(receipts[requestId]!==evidence)throw Error("An earlier save already used this request for a different note.");
          return s;
        }
        return {...s,maintenanceTickets:s.maintenanceTickets.map(t=>t.id===ticketId?{...t,evidence:[...t.evidence,evidence],evidenceReceipts:{...receipts,[requestId]:evidence}}:t)};
      },{optimistic:false});
    },
    recordExport:(row)=>save(s=>({...s,exportHistory:[{...row,id:id("EXP"),generatedAt:new Date().toISOString()},...s.exportHistory].slice(0,100)})),
  // commit is stable for a mounted scope; state/sync drive consumer updates.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }),[state,sync,scheduleSave]);
  return <ToolsContext.Provider value={value}>{children}</ToolsContext.Provider>;
}
export function useToolsRuntime(){const value=useContext(ToolsContext);if(!value)throw new Error("useToolsRuntime must be used inside ToolsRuntimeProvider");return value;}
