import type { EvidencePolicy, HouseRole, VerificationPolicy } from "@/domain/types";

export type ShiftTemplateKey = "receptionOpen"|"receptionClose"|"cleaning"|"barOpen"|"barClose"|"night"|"maintenance"|"activity";

export interface ShiftTaskDefinition {
  time:string;
  title:string;
  outcome:string;
  acceptanceCriteria:string[];
  evidencePolicy:EvidencePolicy;
  verificationPolicy:VerificationPolicy;
}

export interface ShiftTemplateDefinition {
  key:ShiftTemplateKey;
  label:string;
  role:HouseRole;
  standard:string;
  tasks:ShiftTaskDefinition[];
}

const task=(time:string,title:string,outcome:string,evidencePolicy:EvidencePolicy="NONE",verificationPolicy:VerificationPolicy="FUNCTIONAL_LEAD",acceptanceCriteria?:string[]):ShiftTaskDefinition=>({
  time,title,outcome,evidencePolicy,verificationPolicy,
  acceptanceCriteria:acceptanceCriteria??["Required condition is observable","Any exception has a named owner","Outcome is verified before closure"],
});

export const apapachoShiftTemplates:Record<ShiftTemplateKey,ShiftTemplateDefinition>={
  receptionOpen:{
    key:"receptionOpen",label:"Reception · Open",role:"RECEPTION",
    standard:"Reception opening is complete when the desk is reconciled, arrivals/departures are understood, cleaning receives the correct list, supplies are ready and room status is verified.",
    tasks:[
      task("07:00","Turn TV on and open reception","Desk is physically ready for guests."),
      task("07:00","Receive night-guard handover + review prior log","Open issues are explicitly accepted or remain with the prior owner."),
      task("07:15","Send cash count + closing report","Cash state is reconciled and communicated."),
      task("07:25","Review no-shows and apply policy","No unresolved no-shows remain without an owner."),
      task("07:35","Send check-out / check-in / occupancy numbers","The team has current house load."),
      task("AM","Clear inbox and route messages","No old guest communication is unowned."),
      task("11:20","Release cleaning list","Cleaning has the correct turnover list by deadline."),
      task("13:50","Verify clean beds / rooms before check-in","Reception receives an accurate ready/not-ready state.","INSPECTION","INDEPENDENT"),
    ]
  },
  receptionClose:{
    key:"receptionClose",label:"Reception · Close",role:"RECEPTION",
    standard:"Reception closing is complete when cash, arrivals, no-shows, supplies, complaints, keys, messages and handover are reconciled for night operations.",
    tasks:[
      task("14:00","Count cash + verify log","Cash and the operating log agree."),
      task("14:00","Read prior shift notes","Open ownership is understood."),
      task("14:15","Review no-shows","Policy is applied or an exception is raised."),
      task("PM","Clear inbox and route messages","No guest communication is left unowned."),
      task("PM","Verify bracelets, keycards and stationery","Night shift supplies are ready."),
      task("PM","Record guest complaint if required","Guest problems become traceable cases."),
      task("Close","Send cash + terminal closing","Financial handoff is complete."),
      task("Close","Submit reception handover","Night staff receives facts, exceptions and next actions."),
    ]
  },
  cleaning:{
    key:"cleaning",label:"Cleaning · Day",role:"CLEANING",
    standard:"Cleaning is complete when guest-facing condition meets standard at the required time, not when a cleaner has visited the area.",
    tasks:[
      task("07:00","Clean reception","Reception meets opening condition.","INSPECTION"),
      task("07:30","Clean lounge / common room","Common room is reset to standard.","INSPECTION"),
      task("08:00","Bathroom round · floors 1–3","Bathrooms are safe, clean, stocked and guest-ready.","PHOTO","PEER"),
      task("09:00","Stairs + corridors","Circulation areas meet standard.","INSPECTION"),
      task("11:20","Receive turnover list","Correct rooms and beds are known before turnover begins."),
      task("11:30","Room + bed turnover","Assigned turnover inventory is prepared for independent verification.","PHOTO","INDEPENDENT"),
      task("14:30","Bathroom recovery round","Bathroom condition is recovered after check-in load.","PHOTO","PEER"),
      task("18:00","Evening bathroom round","Evening bathroom condition is verified.","PHOTO","PEER"),
    ]
  },
  barOpen:{
    key:"barOpen",label:"Bar · Open",role:"BARTENDER",
    standard:"The bar is open when product, POS, equipment, cleanliness, supplies and event setup are all ready—not when a checklist merely has marks.",
    tasks:[
      task("Pre-open","Inventory / product readiness","Beer, spirits, mixers, garnish and ice are above opening minimums."),
      task("Pre-open","Clean bar + work stations","Service surfaces and tools meet opening standard.","PHOTO","BAR_MANAGER" as VerificationPolicy),
      task("Pre-open","Verify POS / payment path","At least one functioning payment path is confirmed.","FUNCTIONAL_TEST","FUNCTIONAL_LEAD"),
      task("Pre-open","Verify refrigerators / equipment","Critical bar equipment is functioning."),
      task("Pre-open","Friday event dependencies","Event-sensitive bar dependencies have owners and mitigations."),
    ]
  },
  barClose:{
    key:"barClose",label:"Bar · Close",role:"BARTENDER",
    standard:"The bar close protects cash, product, equipment, cleanliness, security and the next opening shift.",
    tasks:[
      task("Close","Deep clean bar + tools","Bar and service tools meet next-opening condition.","PHOTO","FUNCTIONAL_LEAD"),
      task("Close","Store product correctly","Alcohol, juice, soft drinks and supplies are secured."),
      task("Close","Close + reconcile POS","Sales and closing values reconcile."),
      task("Close","Cash count + transfer preparation","Cash is separated and ready for controlled handoff."),
      task("Close","Terrace reset + trash","Rooftop is returned to safe baseline condition.","PHOTO","FUNCTIONAL_LEAD"),
      task("Close","Lock required storage","Physical custody controls are closed."),
    ]
  },
  night:{
    key:"night",label:"Night · Guard",role:"NIGHT_GUARD",
    standard:"Night staff owns house continuity: guest arrivals, security, bathroom condition, quiet hours, water/gas checks and a clean handover to Reception.",
    tasks:[
      task("21:00","Receive previous-shift handover","Open incidents, cash/deposits and ownership are understood."),
      task("23:00","Quiet-hours transition","Terrace, corridors and noise move to quiet-hours state."),
      task("00:00","Bathroom round #1","Overnight bathroom condition is safe and at standard.","PHOTO","SELF"),
      task("04:00","Bathroom round #2","Overnight bathroom condition is verified again.","PHOTO","SELF"),
      task("06:30","Check gas / support systems","Required support-system levels are known.","PHOTO","SELF"),
      task("06:55","Prepare morning handover","Reception receives facts, exceptions and next actions."),
    ]
  },
  maintenance:{
    key:"maintenance",label:"Maintenance",role:"MAINTENANCE",
    standard:"Maintenance closes only after the affected operational outcome is restored and verified. Someone visiting the problem is not resolution.",
    tasks:[
      task("OPEN","Check recurring Wi-Fi issue","Guest connectivity is restored and functionally tested.","FUNCTIONAL_TEST","FUNCTIONAL_LEAD"),
      task("TODAY","Verify payment terminal path","Revenue-critical power/connectivity path is functioning.","FUNCTIONAL_TEST","FUNCTIONAL_LEAD"),
      task("TODAY","Restore speaker connection end-to-end","Music source reliably plays through the house speakers using the complete cable/adapter path.","FUNCTIONAL_TEST","FUNCTIONAL_LEAD"),
      task("WEEK","Review low-water-pressure recurrence","The recurring pattern has a diagnosed cause or a named next diagnostic action."),
    ]
  },
  activity:{
    key:"activity",label:"Activity lead",role:"VOLUNTEER",
    standard:"An activity is complete when guests know where to go, the lead is present, required logistics work, and the activity closes with any incidents handed over.",
    tasks:[
      task("Pre","Confirm meeting point + guest message","Guests can find the activity and understand timing."),
      task("Pre","Confirm activity dependencies","Tickets, transport, supplies or venue dependencies are controlled."),
      task("Start","Start activity on time","The named activity lead is present and the guest group is accounted for."),
      task("Close","Close activity + handover exceptions","Incidents, guest issues and follow-up needs are captured."),
    ]
  },
};

export function shiftTemplateForAssignment(fn:string,start:string):ShiftTemplateKey|null{
  if(fn==="Front Desk")return start<"12:00"?"receptionOpen":"receptionClose";
  if(fn==="Cleaning")return "cleaning";
  if(fn==="Bar")return start>="18:00"?"barClose":"barOpen";
  if(fn==="Night")return "night";
  if(fn==="Maintenance")return "maintenance";
  if(fn==="Activities")return "activity";
  return null;
}
