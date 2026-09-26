import type {StandardTemplateDefinition} from "@/domain/tools";

export const apapachoFutureOccupancyStandardV1:StandardTemplateDefinition={
  id:"std-future-occupancy-threshold",title:"Future Whole-House Occupancy Threshold",area:"Management",version:1,status:"PUBLISHED",owner:"Management",
  intent:"Recover each governed future operating date's on-books whole-house occupancy to at least 75% before that operating date begins.",
  criteria:["T+1, T+2 and T+3 are governed using the 07:00 America/Mexico_City operating-day boundary.","Occupancy is booked physical units divided by live physical units; configured nominal capacity remains separate.","Only CURRENT and complete Cloudbeds truth may create or resolve a Requirement.","Exactly 75% meets the threshold; current-day occupancy never creates a retroactive Requirement."],
  evidence:"Canonical Cloudbeds future on-books occupancy by subject operating date.",verifier:"SYSTEM · CLOUDBEDS",frequency:"Each canonical future occupancy refresh",
  failureResponse:"Maintain one subject-date Requirement without prescribing a commercial tactic; escalate the same Requirement to HIGH at T-1.",
  changeNote:"v1 approved 2026-09-25: 75% whole-house threshold, T-3 enforcement, Management ownership, and truthful non-success terminalization.",
  execution:{enabled:true,trigger:"CLOUDBEDS_FUTURE_OCCUPANCY",conditions:[{field:"sourceState",operator:"EQ",value:"CURRENT"},{field:"signalState",operator:"EQ",value:"BELOW_THRESHOLD"}],checklistId:"",requiredOutcome:"Recover subject-date on-books occupancy to at least 75% before the subject operating date begins.",ownerFunction:"Management",automaticAssignment:false,evidencePolicy:["CLOUDBEDS_FUTURE_ON_BOOKS_OCCUPANCY"],verificationPolicy:"SYSTEM · CLOUDBEDS",independentVerification:false,deadline:{source:"SOURCE"},escalation:[{afterMinutes:0,level:"MANAGER",notify:["Management"]}]}
};
