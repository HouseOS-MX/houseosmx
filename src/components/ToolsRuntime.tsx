"use client";

import {createContext,useContext,useEffect,useMemo,useState} from "react";
import {apapachoMessageTemplates,apapachoTrainingPrograms} from "@/config/properties/apapacho-intake";
import type {CalendarEvent,ChecklistTemplateDefinition,EventPlan,ExportRecord,MaintenanceStatus,MaintenanceTicket,MarketingItem,MarketingStage,MessageTemplate,RosterPerson,ScheduleAssignment,StandardTemplateDefinition,ToolsState,ToolStatus,TrainingProgressStatus} from "@/domain/tools";

const STORAGE_KEY="houseos-tools-v3";
const id=(prefix:string)=>`${prefix}-${Date.now()}-${Math.random().toString(36).slice(2,6)}`;
const slug=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");

// People below came from the Apapacho operating intake/staffing reference. They
// are directory references only — no current shift, availability or employment
// status is inferred from this list.
const seedPeople:RosterPerson[]=[
  ["Jair","Front Desk",["Front Desk"]],
  ["Cassius","Front Desk",["Front Desk","Activities","Bar"]],
  ["Ivanna","Front Desk",["Front Desk"]],
  ["Ellie","Front Desk",["Front Desk","Activities","Bar"]],
  ["Tanya","Front Desk",["Front Desk","Activities"]],
  ["Lucas","Front Desk",["Front Desk"]],
  ["Riva","Activities",["Activities"]],
  ["Kath","Bar",["Bar"]],
  ["Shamed","Bar",["Bar"]],
  ["Sham","Bar",["Bar"]],
  ["Yoann","Bar",["Bar"]],
  ["Lucas B","Front Desk",["Front Desk","Bar"]],
  ["Michael","Front Desk",["Front Desk","Activities"]],
  ["Victoria","Front Desk",["Front Desk"]],
  ["Huichi","Activities",["Activities"]],
  ["Arianna","Front Desk",["Front Desk"]],
  ["Nils","Front Desk",["Front Desk"]],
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

const standards:StandardTemplateDefinition[]=[
  {id:"std-arrival-room",title:"Arrival-ready private room",area:"Rooms",version:3,status:"PUBLISHED",owner:"Housekeeping Manager",intent:"A guest enters a room that feels prepared, not merely cleaned.",criteria:["Bed presentation complete","Floor and surfaces visibly clean","Amenities complete","No unresolved maintenance issue","Room independently verified before READY"],evidence:"Inspection; photo only for exceptions",verifier:"Independent / Volunteer or Manager",frequency:"Every turnover",failureResponse:"Return room to Cleaning; keep inventory unavailable until re-verification.",changeNote:"Added explicit inventory hold on failed verification."},
  {id:"std-bathroom",title:"Guest bathroom operating condition",area:"Bathrooms",version:5,status:"PUBLISHED",owner:"Cleaning Manager",intent:"Bathroom condition remains safe, stocked and visibly cared for throughout guest load.",criteria:["Floor safe and acceptably dry","Toilet and sink clean","Paper and soap stocked","Bin controlled","Odor acceptable"],evidence:"Inspection + exception photo",verifier:"Peer / Manager during high load",frequency:"Base cadence + conditional event rounds",failureResponse:"Immediate recovery; repeated Friday failures enter recurring-problem review.",changeNote:"Linked cadence to house/event load."},
];

// Transactional tools begin empty. Standards/templates may be seeded because
// they are explicit authored reference material; schedules, events, campaigns,
// maintenance tickets and exports must be created from real records.
const seed:ToolsState={
  scheduleStatus:"DRAFT",
  scheduleAssignments:[],
  people:seedPeople,
  calendarEvents:[],
  eventPlans:[],
  marketingItems:[],
  checklists,
  standards,
  trainingPrograms:apapachoTrainingPrograms,
  trainingProgress:[],
  messageTemplates:apapachoMessageTemplates,
  maintenanceTickets:[],
  exportHistory:[],
};

interface ToolsContextValue{
  state:ToolsState;
  resetTools:()=>void;
  setScheduleStatus:(status:ToolStatus)=>void;
  addScheduleAssignment:(row:Omit<ScheduleAssignment,"id">)=>void;
  updateScheduleAssignment:(assignmentId:string,patch:Partial<Omit<ScheduleAssignment,"id">>)=>void;
  removeScheduleAssignment:(assignmentId:string)=>void;
  addPerson:(row:Omit<RosterPerson,"id">)=>void;
  updatePerson:(personId:string,patch:Partial<Omit<RosterPerson,"id">>)=>void;
  addCalendarEvent:(row:Omit<CalendarEvent,"id">)=>void;
  setCalendarEventStatus:(id:string,status:ToolStatus)=>void;
  saveEventPlan:(plan:EventPlan)=>void;
  setEventPlanStatus:(id:string,status:ToolStatus)=>void;
  generateMarketingForEvent:(eventId:string)=>void;
  setMarketingStage:(id:string,stage:MarketingStage)=>void;
  setMarketingPromiseStatus:(id:string,status:MarketingItem["promiseStatus"])=>void;
  saveChecklist:(template:ChecklistTemplateDefinition)=>void;
  cloneChecklistVersion:(id:string)=>void;
  setChecklistStatus:(id:string,status:ToolStatus)=>void;
  saveStandard:(template:StandardTemplateDefinition)=>void;
  cloneStandardVersion:(id:string)=>void;
  setStandardStatus:(id:string,status:ToolStatus)=>void;
  setTrainingProgress:(personId:string,programId:string,moduleId:string,status:TrainingProgressStatus,verifiedBy?:string)=>void;
  setMessageTemplateStatus:(id:string,status:ToolStatus)=>void;
  addMaintenanceTicket:(row:Omit<MaintenanceTicket,"id">)=>void;
  setMaintenanceStatus:(id:string,status:MaintenanceStatus,verification?:string)=>void;
  addMaintenanceEvidence:(id:string,evidence:string)=>void;
  recordExport:(row:Omit<ExportRecord,"id"|"generatedAt">)=>void;
}
const ToolsContext=createContext<ToolsContextValue|null>(null);

export function ToolsRuntimeProvider({children}:{children:React.ReactNode}){
  const [state,setState]=useState<ToolsState>(seed);
  useEffect(()=>{const raw=window.localStorage.getItem(STORAGE_KEY);if(raw){try{const parsed=JSON.parse(raw) as Partial<ToolsState>;setState({...seed,...parsed,people:parsed.people??seed.people,scheduleAssignments:parsed.scheduleAssignments??seed.scheduleAssignments,trainingPrograms:parsed.trainingPrograms??seed.trainingPrograms,trainingProgress:parsed.trainingProgress??seed.trainingProgress,messageTemplates:parsed.messageTemplates??seed.messageTemplates,maintenanceTickets:parsed.maintenanceTickets??seed.maintenanceTickets})}catch{}}},[]);
  useEffect(()=>{window.localStorage.setItem(STORAGE_KEY,JSON.stringify(state))},[state]);
  const value=useMemo<ToolsContextValue>(()=>({
    state,
    resetTools:()=>setState(seed),
    setScheduleStatus:(scheduleStatus)=>setState(s=>({...s,scheduleStatus,scheduleAssignments:s.scheduleAssignments.map(a=>({...a,status:scheduleStatus}))})),
    addScheduleAssignment:(row)=>setState(s=>({...s,scheduleStatus:"DRAFT",scheduleAssignments:[...s.scheduleAssignments,{...row,status:"DRAFT",id:id("SCH")}]})),
    updateScheduleAssignment:(assignmentId,patch)=>setState(s=>({...s,scheduleStatus:"DRAFT",scheduleAssignments:s.scheduleAssignments.map(a=>a.id===assignmentId?{...a,...patch,status:"DRAFT"}:a)})),
    removeScheduleAssignment:(assignmentId)=>setState(s=>({...s,scheduleStatus:"DRAFT",scheduleAssignments:s.scheduleAssignments.filter(a=>a.id!==assignmentId)})),
    addPerson:(row)=>setState(s=>({...s,people:[...s.people,{...row,id:id("PERSON")}]})),
    updatePerson:(personId,patch)=>setState(s=>({...s,people:s.people.map(p=>p.id===personId?{...p,...patch}:p),scheduleAssignments:patch.name?s.scheduleAssignments.map(a=>a.personId===personId?{...a,person:String(patch.name)}:a):s.scheduleAssignments})),
    addCalendarEvent:(row)=>setState(s=>({...s,calendarEvents:[...s.calendarEvents,{...row,id:id("EVT")}]})),
    setCalendarEventStatus:(eventId,status)=>setState(s=>({...s,calendarEvents:s.calendarEvents.map(e=>e.id===eventId?{...e,status}:e)})),
    saveEventPlan:(plan)=>setState(s=>({...s,eventPlans:s.eventPlans.some(x=>x.id===plan.id)?s.eventPlans.map(x=>x.id===plan.id?plan:x):[...s.eventPlans,plan]})),
    setEventPlanStatus:(planId,status)=>setState(s=>({...s,eventPlans:s.eventPlans.map(p=>p.id===planId?{...p,status}:p),calendarEvents:s.calendarEvents.map(e=>s.eventPlans.find(p=>p.id===planId)?.eventId===e.id?{...e,status}:e)})),
    generateMarketingForEvent:(eventId)=>setState(s=>{const event=s.calendarEvents.find(e=>e.id===eventId);if(!event||s.marketingItems.some(m=>m.eventId===eventId))return s;const generated:MarketingItem[]=[
      {id:id("MK"),eventId,title:`${event.title} · brief`,owner:"Marketing",due:"T-7",channel:"Campaign",deliverable:"Brief + creative direction",stage:"BRIEF",promiseStatus:event.promise?"PENDING":"NONE",operationalPromise:event.promise,status:"DRAFT"},
      {id:id("MK"),eventId,title:`${event.title} · reminder`,owner:"Marketing",due:"T-1",channel:"Stories / WhatsApp",deliverable:"Reminder + logistics",stage:"BRIEF",promiseStatus:"NONE",status:"DRAFT"},
      {id:id("MK"),eventId,title:`${event.title} · content capture`,owner:"Event lead",due:"Event",channel:"Content library",deliverable:"Atmosphere + guest interaction + vertical video",stage:"BRIEF",promiseStatus:"NONE",status:"DRAFT"},
    ];return {...s,marketingItems:[...s.marketingItems,...generated]}}),
    setMarketingStage:(itemId,stage)=>setState(s=>({...s,marketingItems:s.marketingItems.map(m=>m.id===itemId?{...m,stage}:m)})),
    setMarketingPromiseStatus:(itemId,promiseStatus)=>setState(s=>({...s,marketingItems:s.marketingItems.map(m=>m.id===itemId?{...m,promiseStatus}:m)})),
    saveChecklist:(template)=>setState(s=>({...s,checklists:s.checklists.some(x=>x.id===template.id)?s.checklists.map(x=>x.id===template.id?template:x):[...s.checklists,template]})),
    cloneChecklistVersion:(templateId)=>setState(s=>{const source=s.checklists.find(x=>x.id===templateId);if(!source)return s;const clone={...source,id:id("CL"),version:source.version+1,status:"DRAFT" as const,changeNote:"New version draft",items:source.items.map(i=>({...i,id:id("CLI")}))};return {...s,checklists:[clone,...s.checklists]}}),
    setChecklistStatus:(templateId,status)=>setState(s=>({...s,checklists:s.checklists.map(c=>c.id===templateId?{...c,status}:c)})),
    saveStandard:(template)=>setState(s=>({...s,standards:s.standards.some(x=>x.id===template.id)?s.standards.map(x=>x.id===template.id?template:x):[...s.standards,template]})),
    cloneStandardVersion:(standardId)=>setState(s=>{const source=s.standards.find(x=>x.id===standardId);if(!source)return s;const clone={...source,id:id("STD"),version:source.version+1,status:"DRAFT" as const,changeNote:"New version draft"};return {...s,standards:[clone,...s.standards]}}),
    setStandardStatus:(standardId,status)=>setState(s=>({...s,standards:s.standards.map(c=>c.id===standardId?{...c,status}:c)})),
    setTrainingProgress:(personId,programId,moduleId,status,verifiedBy)=>setState(s=>{const existing=s.trainingProgress.find(x=>x.personId===personId&&x.programId===programId&&x.moduleId===moduleId);const row={id:existing?.id||id("TRP"),personId,programId,moduleId,status,completedAt:status==="CERTIFIED"?new Date().toISOString():existing?.completedAt,verifiedBy:verifiedBy||existing?.verifiedBy};return {...s,trainingProgress:existing?s.trainingProgress.map(x=>x.id===existing.id?row:x):[...s.trainingProgress,row]}}),
    setMessageTemplateStatus:(templateId,status)=>setState(s=>({...s,messageTemplates:s.messageTemplates.map(m=>m.id===templateId?{...m,status}:m)})),
    addMaintenanceTicket:(row)=>setState(s=>({...s,maintenanceTickets:[{...row,id:id("MT")},...s.maintenanceTickets]})),
    setMaintenanceStatus:(ticketId,status,verification)=>setState(s=>({...s,maintenanceTickets:s.maintenanceTickets.map(t=>t.id===ticketId?{...t,status,verification:verification||t.verification}:t)})),
    addMaintenanceEvidence:(ticketId,evidence)=>setState(s=>({...s,maintenanceTickets:s.maintenanceTickets.map(t=>t.id===ticketId?{...t,evidence:[...t.evidence,evidence]}:t)})),
    recordExport:(row)=>setState(s=>({...s,exportHistory:[{...row,id:id("EXP"),generatedAt:new Date().toISOString()},...s.exportHistory].slice(0,100)})),
  }),[state]);
  return <ToolsContext.Provider value={value}>{children}</ToolsContext.Provider>;
}
export function useToolsRuntime(){const value=useContext(ToolsContext);if(!value)throw new Error("useToolsRuntime must be used inside ToolsRuntimeProvider");return value;}
