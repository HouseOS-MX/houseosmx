"use client";

import {createContext,useContext,useMemo} from "react";
import {useAccessSession} from "@/components/AccessGate";
import {hasPermission} from "@/config/access/permissions";
import {apapachoMessageTemplates,apapachoTrainingPrograms} from "@/config/properties/apapacho-intake";
import type {CalendarEvent,ChecklistTemplateDefinition,EventPlan,ExportRecord,MaintenanceStatus,MaintenanceTicket,MarketingItem,MarketingStage,MessageTemplate,RosterPerson,ScheduleAssignment,StandardTemplateDefinition,ToolsState,ToolStatus,TrainingProgressStatus} from "@/domain/tools";
import type {RevenueStrategyConfig} from "@/domain/revenue-strategy";
import {assignMaintenanceTicket as applyMaintenanceAssignment,maintenanceCanSubmit,type MaintenanceAssignmentInput,validateMaintenanceAssignment} from "@/domain/maintenance-assignment";
import {useSharedState,type SharedSyncState} from "@/lib/use-shared-state";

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

const seed:ToolsState={scheduleStatus:"DRAFT",scheduleAssignments:[],schedulePublications:{},people:seedPeople,calendarEvents:[],eventPlans:[],marketingItems:[],checklists,standards,trainingPrograms:apapachoTrainingPrograms,trainingProgress:[],messageTemplates:apapachoMessageTemplates,maintenanceTickets:[],exportHistory:[]};
const normalizeTools=(value:unknown):ToolsState=>{const parsed=value&&typeof value==="object"&&!Array.isArray(value)?value as Partial<ToolsState>:{};return{...seed,...parsed,people:parsed.people??seed.people,scheduleAssignments:parsed.scheduleAssignments??seed.scheduleAssignments,schedulePublications:parsed.schedulePublications??seed.schedulePublications,calendarEvents:parsed.calendarEvents??seed.calendarEvents,eventPlans:parsed.eventPlans??seed.eventPlans,marketingItems:parsed.marketingItems??seed.marketingItems,checklists:parsed.checklists??seed.checklists,standards:parsed.standards??seed.standards,trainingPrograms:parsed.trainingPrograms??seed.trainingPrograms,trainingProgress:parsed.trainingProgress??seed.trainingProgress,messageTemplates:parsed.messageTemplates??seed.messageTemplates,maintenanceTickets:parsed.maintenanceTickets??seed.maintenanceTickets,exportHistory:parsed.exportHistory??seed.exportHistory};};

interface ToolsContextValue{
  state:ToolsState;sync:SharedSyncState;resetTools:()=>void;setScheduleStatus:(status:ToolStatus)=>void;setScheduleWeekStatus:(weekStart:string,status:ToolStatus,actor?:string)=>void;addScheduleAssignment:(row:Omit<ScheduleAssignment,"id">)=>void;updateScheduleAssignment:(assignmentId:string,patch:Partial<Omit<ScheduleAssignment,"id">>)=>void;removeScheduleAssignment:(assignmentId:string)=>void;addPerson:(row:Omit<RosterPerson,"id">)=>void;updatePerson:(personId:string,patch:Partial<Omit<RosterPerson,"id">>)=>void;addCalendarEvent:(row:Omit<CalendarEvent,"id">)=>void;updateCalendarEvent:(id:string,patch:Partial<Omit<CalendarEvent,"id">>)=>void;setCalendarEventStatus:(id:string,status:ToolStatus)=>void;saveEventPlan:(plan:EventPlan)=>void;setEventPlanStatus:(id:string,status:ToolStatus)=>void;applyActivityStandardToEvent:(eventId:string,standardId:string)=>void;generateMarketingForEvent:(eventId:string)=>void;setMarketingStage:(id:string,stage:MarketingStage)=>void;setMarketingPromiseStatus:(id:string,status:MarketingItem["promiseStatus"])=>void;saveChecklist:(template:ChecklistTemplateDefinition)=>void;cloneChecklistVersion:(id:string)=>void;setChecklistStatus:(id:string,status:ToolStatus)=>void;saveStandard:(template:StandardTemplateDefinition)=>void;cloneStandardVersion:(id:string)=>void;setStandardStatus:(id:string,status:ToolStatus)=>void;setTrainingProgress:(personId:string,programId:string,moduleId:string,status:TrainingProgressStatus,verifiedBy?:string)=>void;setMessageTemplateStatus:(id:string,status:ToolStatus)=>void;addMaintenanceTicket:(row:Omit<MaintenanceTicket,"id">)=>void;assignMaintenanceTicket:(id:string,input:MaintenanceAssignmentInput)=>Promise<{ok:boolean;error?:string}>;setMaintenanceStatus:(id:string,status:MaintenanceStatus,verification?:string)=>void;addMaintenanceEvidence:(id:string,evidence:string)=>void;recordExport:(row:Omit<ExportRecord,"id"|"generatedAt">)=>void;
}
const ToolsContext=createContext<ToolsContextValue|null>(null);

export function ToolsRuntimeProvider({children}:{children:React.ReactNode}){
  const {profile}=useAccessSession();
  if(profile&&hasPermission(profile,"TOOLS"))return <ConnectedToolsRuntime>{children}</ConnectedToolsRuntime>;
  return <ToolsRuntimeValue state={restrictedTools} sync={restrictedSync} commit={rejectRestrictedSave}>{children}</ToolsRuntimeValue>;
}
// No subscription, seed initialization, local cache or queued replay for a scope
// this session cannot read. The API remains the authority for every Tools write.
const restrictedTools:ToolsState={scheduleStatus:"DRAFT",scheduleAssignments:[],schedulePublications:{},people:[],calendarEvents:[],eventPlans:[],marketingItems:[],checklists:[],standards:[],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]};
const restrictedSync:SharedSyncState={status:"RESTRICTED",revision:0,pendingOffline:false};
const rejectRestrictedSave=async():Promise<ToolsState>=>{throw new Error("Tools access is not granted to this profile.")};
function ConnectedToolsRuntime({children}:{children:React.ReactNode}){
  const {state,sync,commit}=useSharedState<ToolsState>("tools",seed,STORAGE_KEY,{normalize:normalizeTools});
  return <ToolsRuntimeValue state={state} sync={sync} commit={commit}>{children}</ToolsRuntimeValue>;
}
function ToolsRuntimeValue({children,state,sync,commit}:{children:React.ReactNode;state:ToolsState;sync:SharedSyncState;commit:(updater:(current:ToolsState)=>ToolsState)=>Promise<ToolsState>}){
  const save=(updater:(current:ToolsState)=>ToolsState)=>{void commit(updater);};
  const value=useMemo<ToolsContextValue>(()=>({
    state,sync,
    resetTools:()=>save(()=>seed),
    setScheduleStatus:(scheduleStatus)=>save(s=>({...s,scheduleStatus,scheduleAssignments:s.scheduleAssignments.map(a=>({...a,status:scheduleStatus}))})),
    setScheduleWeekStatus:(weekStart,status,actor="House OS user")=>save(s=>({...s,scheduleStatus:status,scheduleAssignments:s.scheduleAssignments.map(a=>inWeek(a.date,weekStart)?{...a,status}:a),schedulePublications:{...(s.schedulePublications||{}),[weekStart]:{weekStart,status,publishedAt:status==="PUBLISHED"?new Date().toISOString():undefined,publishedBy:status==="PUBLISHED"?actor:undefined}}})),
    addScheduleAssignment:(row)=>save(s=>{const week=weekStartForDate(row.date);return{...s,scheduleStatus:"DRAFT",scheduleAssignments:[...s.scheduleAssignments,{...row,status:"DRAFT",id:id("SCH")}],schedulePublications:{...(s.schedulePublications||{}),[week]:{weekStart:week,status:"DRAFT"}}};}),
    updateScheduleAssignment:(assignmentId,patch)=>save(s=>{const existing=s.scheduleAssignments.find(a=>a.id===assignmentId);const changedDate=String(patch.date||existing?.date||"");const week=changedDate?weekStartForDate(changedDate):"";return{...s,scheduleStatus:"DRAFT",scheduleAssignments:s.scheduleAssignments.map(a=>a.id===assignmentId?{...a,...patch,status:"DRAFT"}:a),schedulePublications:week?{...(s.schedulePublications||{}),[week]:{weekStart:week,status:"DRAFT"}}:s.schedulePublications};}),
    removeScheduleAssignment:(assignmentId)=>save(s=>{const existing=s.scheduleAssignments.find(a=>a.id===assignmentId);const week=existing?weekStartForDate(existing.date):"";return{...s,scheduleStatus:"DRAFT",scheduleAssignments:s.scheduleAssignments.filter(a=>a.id!==assignmentId),schedulePublications:week?{...(s.schedulePublications||{}),[week]:{weekStart:week,status:"DRAFT"}}:s.schedulePublications};}),
    addPerson:(row)=>save(s=>({...s,people:[...s.people,{...row,id:id("PERSON")}]})),
    updatePerson:(personId,patch)=>save(s=>({...s,people:s.people.map(p=>p.id===personId?{...p,...patch}:p),scheduleAssignments:patch.name?s.scheduleAssignments.map(a=>a.personId===personId?{...a,person:String(patch.name)}:a):s.scheduleAssignments})),
    addCalendarEvent:(row)=>save(s=>({...s,calendarEvents:[...s.calendarEvents,{...row,id:id("EVT")}]})),
    updateCalendarEvent:(eventId,patch)=>save(s=>({...s,calendarEvents:s.calendarEvents.map(e=>e.id===eventId?{...e,...patch,status:"DRAFT"}:e)})),
    setCalendarEventStatus:(eventId,status)=>save(s=>({...s,calendarEvents:s.calendarEvents.map(e=>e.id===eventId?{...e,status}:e)})),
    saveEventPlan:(plan)=>save(s=>({...s,eventPlans:s.eventPlans.some(x=>x.id===plan.id)?s.eventPlans.map(x=>x.id===plan.id?plan:x):[...s.eventPlans,plan]})),
    setEventPlanStatus:(planId,status)=>save(s=>({...s,eventPlans:s.eventPlans.map(p=>p.id===planId?{...p,status}:p),calendarEvents:s.calendarEvents.map(e=>s.eventPlans.find(p=>p.id===planId)?.eventId===e.id?{...e,status}:e)})),
    applyActivityStandardToEvent:(eventId,standardId)=>save(s=>{
      const event=s.calendarEvents.find(e=>e.id===eventId),standard=s.standards.find(row=>row.id===standardId),definition=standard?.activityDefinition;
      if(!event||event.type!=="ACTIVITY"||!standard||standard.status!=="PUBLISHED"||!definition)return s;
      const existing=s.eventPlans.find(plan=>plan.eventId===eventId);
      const priorWork=existing?.departmentWork||[];
      const departmentWork=definition.departmentWork.map((row,index)=>{const previous=priorWork.find(item=>item.department===row.department&&item.task===row.task);return{...row,id:previous?.id||`work-${eventId}-${index}-${slug(row.task)}`,status:previous?.status||"OPEN"};});
      const performance={capacity:definition.capacity,ticketPrice:definition.ticketPrice,...(existing?.performance||{})};
      const plan:EventPlan={id:existing?.id||`plan-${eventId}`,eventId,status:"PUBLISHED",intention:definition.intention,guestPromise:definition.guestPromise,dependencies:[...definition.dependencies],contingencies:[...definition.contingencies],contentCapture:[...definition.contentCapture],closeConditions:[...definition.closeConditions],notes:definition.notes,departmentWork,performance,activityStandardId:standard.id,activityStandardVersion:standard.version};
      return{...s,calendarEvents:s.calendarEvents.map(row=>row.id===eventId?{...row,title:definition.title,start:definition.start,end:definition.end,location:definition.location,owner:definition.owner,expectedAttendance:definition.expectedAttendance,promise:definition.guestPromise,guestFacing:true,status:"PUBLISHED"}:row),eventPlans:existing?s.eventPlans.map(row=>row.id===existing.id?plan:row):[...s.eventPlans,plan]};
    }),
    generateMarketingForEvent:(eventId)=>save(s=>{const event=s.calendarEvents.find(e=>e.id===eventId);if(!event||s.marketingItems.some(m=>m.eventId===eventId))return s;const generated:MarketingItem[]=[{id:id("MK"),eventId,title:`${event.title} · brief`,owner:"Marketing",due:"T-7",channel:"Campaign",deliverable:"Brief + creative direction",stage:"BRIEF",promiseStatus:event.promise?"PENDING":"NONE",operationalPromise:event.promise,status:"DRAFT"},{id:id("MK"),eventId,title:`${event.title} · reminder`,owner:"Marketing",due:"T-1",channel:"Stories / WhatsApp",deliverable:"Reminder + logistics",stage:"BRIEF",promiseStatus:"NONE",status:"DRAFT"},{id:id("MK"),eventId,title:`${event.title} · content capture`,owner:"Event lead",due:"Event",channel:"Content library",deliverable:"Atmosphere + guest interaction + vertical video",stage:"BRIEF",promiseStatus:"NONE",status:"DRAFT"}];return{...s,marketingItems:[...s.marketingItems,...generated]};}),
    setMarketingStage:(itemId,stage)=>save(s=>({...s,marketingItems:s.marketingItems.map(m=>m.id===itemId?{...m,stage}:m)})),
    setMarketingPromiseStatus:(itemId,promiseStatus)=>save(s=>({...s,marketingItems:s.marketingItems.map(m=>m.id===itemId?{...m,promiseStatus}:m)})),
    saveChecklist:(template)=>save(s=>({...s,checklists:s.checklists.some(x=>x.id===template.id)?s.checklists.map(x=>x.id===template.id?template:x):[...s.checklists,template]})),
    cloneChecklistVersion:(templateId)=>save(s=>{const source=s.checklists.find(x=>x.id===templateId);if(!source)return s;const clone={...source,id:id("CL"),version:source.version+1,status:"DRAFT" as const,changeNote:"New version draft",items:source.items.map(i=>({...i,id:id("CLI")}))};return{...s,checklists:[clone,...s.checklists]};}),
    setChecklistStatus:(templateId,status)=>save(s=>({...s,checklists:s.checklists.map(c=>c.id===templateId?{...c,status}:c)})),
    saveStandard:(template)=>save(s=>({...s,standards:s.standards.some(x=>x.id===template.id)?s.standards.map(x=>x.id===template.id?template:x):[...s.standards,template]})),
    cloneStandardVersion:(standardId)=>save(s=>{const source=s.standards.find(x=>x.id===standardId);if(!source)return s;const clone={...source,id:id("STD"),version:source.version+1,status:"DRAFT" as const,changeNote:"New version draft",execution:source.execution?{...source.execution,conditions:source.execution.conditions?.map(condition=>({...condition})),escalation:source.execution.escalation.map(step=>({...step,notify:[...step.notify]})),evidencePolicy:[...source.execution.evidencePolicy]}:undefined,revenueStrategy:cloneRevenueStrategy(source.revenueStrategy),activityDefinition:source.activityDefinition?{...source.activityDefinition,dependencies:[...source.activityDefinition.dependencies],contingencies:[...source.activityDefinition.contingencies],contentCapture:[...source.activityDefinition.contentCapture],closeConditions:[...source.activityDefinition.closeConditions],departmentWork:source.activityDefinition.departmentWork.map(row=>({...row}))}:undefined};return{...s,standards:[clone,...s.standards]};}),
    setStandardStatus:(standardId,status)=>save(s=>({...s,standards:s.standards.map(c=>c.id===standardId?{...c,status}:c)})),
    setTrainingProgress:(personId,programId,moduleId,status,verifiedBy)=>save(s=>{const existing=s.trainingProgress.find(x=>x.personId===personId&&x.programId===programId&&x.moduleId===moduleId);const row={id:existing?.id||id("TRP"),personId,programId,moduleId,status,completedAt:status==="CERTIFIED"?new Date().toISOString():existing?.completedAt,verifiedBy:verifiedBy||existing?.verifiedBy};return{...s,trainingProgress:existing?s.trainingProgress.map(x=>x.id===existing.id?row:x):[...s.trainingProgress,row]};}),
    setMessageTemplateStatus:(templateId,status)=>save(s=>({...s,messageTemplates:s.messageTemplates.map(m=>m.id===templateId?{...m,status}:m)})),
    addMaintenanceTicket:(row)=>save(s=>({...s,maintenanceTickets:[{...row,id:id("MT")},...s.maintenanceTickets]})),
    assignMaintenanceTicket:async(ticketId,input)=>{const validation=validateMaintenanceAssignment(state.people,input);if(!validation.ok)return validation;const ticket=state.maintenanceTickets.find(t=>t.id===ticketId);if(!ticket)return{ok:false,error:"Maintenance ticket not found."};try{await commit(s=>({...s,maintenanceTickets:s.maintenanceTickets.map(t=>t.id===ticketId?applyMaintenanceAssignment(t,validation.person,input,new Date().toISOString()):t)}));return{ok:true};}catch(error){return{ok:false,error:error instanceof Error?error.message:"Assignment was not saved. Retry explicitly."};}},
    setMaintenanceStatus:(ticketId,status,verification)=>save(s=>({...s,maintenanceTickets:s.maintenanceTickets.map(t=>{if(t.id!==ticketId)return t;if(status==="ASSIGNED"&&!t.assignedPersonId)return t;if(status==="SUBMITTED"&&!maintenanceCanSubmit(t))return t;return{...t,status,verification:verification||t.verification};})})),
    addMaintenanceEvidence:(ticketId,evidence)=>save(s=>({...s,maintenanceTickets:s.maintenanceTickets.map(t=>t.id===ticketId?{...t,evidence:[...t.evidence,evidence]}:t)})),
    recordExport:(row)=>save(s=>({...s,exportHistory:[{...row,id:id("EXP"),generatedAt:new Date().toISOString()},...s.exportHistory].slice(0,100)})),
  // commit is stable for a mounted scope; state/sync drive consumer updates.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }),[state,sync]);
  return <ToolsContext.Provider value={value}>{children}</ToolsContext.Provider>;
}
export function useToolsRuntime(){const value=useContext(ToolsContext);if(!value)throw new Error("useToolsRuntime must be used inside ToolsRuntimeProvider");return value;}
