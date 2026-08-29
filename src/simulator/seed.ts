import { apapacho, apapachoTaskTemplates, fridayParty } from "@/config/properties/apapacho";
import type { RuntimeState } from "@/domain/types";

const roomStates = Object.fromEntries(apapacho.rooms.map((room,index)=>[
  room.id,
  index===22?"AT_RISK":index===14?"INSPECTION_DUE":index<8?"OCCUPIED":"READY",
])) as RuntimeState["rooms"];

export const seedRuntime: RuntimeState = {
  role:"General Manager",
  operatingDate:"2026-08-14",
  publishedRoster:null,
  simulation:{ minute:7*60, playing:false, scenario:"NORMAL", occupiedBeds:105, turnoverUnits:27, cleaningRequiredHours:21.5, cleaningAvailableHours:24, generatedPlan:false, populatedChecklists:false },
  rooms:roomStates,
  tasks:[
    { ...apapachoTaskTemplates[0], id:"task-turnover-23", title:"Room 23 turnover", status:"SUBMITTED", owner:"Cleaning Team", verifier:"Volunteer / Reception", dueAt:"13:50", evidence:["room-23-photo.jpg"], source:"SEED" },
    { ...apapachoTaskTemplates[1], id:"task-speaker", status:"IN_PROGRESS", owner:"Jorge", verifier:"Maintenance Lead", dueAt:"17:30", source:"SEED" },
  ],
  eventItems:fridayParty.items,
  eventPreflight:{
    lead:"READY",timing:"READY",venue:"READY",circulation:"READY",bathrooms:"AT_RISK",sound:"READY",power:"READY",backupAudio:"READY",terminal:"AT_RISK",stock:"READY",water:"READY",frontdesk:"READY",night:"READY",quiet:"READY",incident:"READY",cleaning:"READY",
  },
  cashRequests:[{
    id:"CR-018", requestor:"Jorge", purpose:"Emergency plumbing supplies", amountRequested:1500, cashReleased:1500, receipts:1120, cashReturned:300, status:"SPENT",
    category:{level1:"Operations",level2:"Maintenance_Repairs",level3:"Minor Plumbing Repairs"}, source:"PETTY_CASH", dueAt:"Today 18:00",
  }],
  cashSources:{ RECEPTION_DRAWER:6700, BAR_DRAWER:19100, PETTY_CASH:6420 },
  payments:[
    {id:"PR-042",vendor:"Laundry supplier",purpose:"Weekly linen service",amount:4200,owner:"Operations",due:"Today",status:"APPROVED",factura:"YES",related:"Room turnover readiness"},
    {id:"PR-043",vendor:"Bar replacement cable",purpose:"Event sound-path redundancy",amount:4250,owner:"Bar",due:"Tomorrow",status:"REQUESTED",factura:"PENDING",related:"Friday event sound path",blocking:false},
  ],
  guestCases:[
    {id:"GI-101",time:"18:52",guest:"2F dorm",category:"Wi-Fi",severity:"medium",detail:"Connection unstable during evening peak.",guestOwner:"Reception",opsOwner:"Maintenance",status:"WAITING_OPS"},
  ],
  auditTrail:[
    {id:"AU-006",time:"19:28",type:"EVENT",actor:"Bar Manager",record:"Rooftop event moved to active state"},
    {id:"AU-005",time:"19:17",type:"EXCEPTION",actor:"Reception",record:"Terminal 2 intermittent; backup confirmed"},
    {id:"AU-004",time:"19:05",type:"VERIFY",actor:"Cleaning Lead",record:"3F bathroom evidence rejected; reclean assigned"},
    {id:"AU-003",time:"18:52",type:"GUEST",actor:"Reception",record:"Wi-Fi complaint linked to recurring pattern"},
    {id:"AU-002",time:"14:12",type:"ROOM",actor:"Cleaning",record:"Room 23 turnover submitted for inspection"},
    {id:"AU-001",time:"13:45",type:"CASH",actor:"Manager",record:"CR-018 cash variance identified"},
  ],
  handovers:[],
  standardAudits:[
    {id:"SA-23",area:"Room 23 turnover",verifier:"MOD",due:"14:30",status:"DUE"},
    {id:"SA-B3",area:"3F bathroom",verifier:"Cleaning lead",due:"19:15",status:"FAILED",finding:"Condition below event-load standard",correctiveAction:"Reclean + independent recheck"},
    {id:"SA-SND",area:"Event sound path",verifier:"Bar manager",due:"20:30",status:"DUE"},
    {id:"SA-C18",area:"Cash CR-018",verifier:"Manager",due:"Close",status:"FAILED",finding:"$80 variance",correctiveAction:"Resolve before new advance"},
  ],
};