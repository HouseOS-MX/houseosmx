import type {ChecklistTemplateDefinition,StandardTemplateDefinition,ToolsState} from "@/domain/tools";

export const stayoverCleanChecklistV1:ChecklistTemplateDefinition={
  id:"cl-stayover-clean",
  title:"Occupied room stayover condition",
  area:"Housekeeping",
  version:1,
  status:"PUBLISHED",
  owner:"Cleaning Manager",
  changeNote:"Decision 15 acceptance criteria. Cadence is intentionally not encoded here.",
  items:[
    {id:"clso-1",task:"Respect the occupied guest space",outcome:"Service occurs without unnecessarily disturbing guest belongings or personal space.",criteria:["Do not move, organize, open or inspect guest belongings","Do not discard anything unless clearly trash","Bed is made/tidied only when appropriate and permitted"],evidence:"INSPECTION",verification:"SELF"},
    {id:"clso-2",task:"Restore applicable stayover condition",outcome:"Accessible occupied-room areas are visibly cared for to the published stayover Standard.",criteria:["Obvious trash removed and bins emptied","Accessible floor areas cleaned","Assigned bathroom surfaces/floor cleaned when applicable","Required consumables replenished","Odor or ventilation issues addressed"],evidence:"INSPECTION",verification:"SELF"},
    {id:"clso-3",task:"Surface defects and limits",outcome:"Anything preventing the Standard from being achieved remains explicit rather than hidden by task completion.",criteria:["Maintenance defects are reported","Guest refusal / DND is recorded as SERVICE DECLINED / DND","Belongings preventing full service are recorded as LIMITED BY GUEST BELONGINGS"],evidence:"INSPECTION",verification:"SELF"},
  ],
};

export const stayoverCleanStandardV1:StandardTemplateDefinition={
  id:"std-stayover-clean",
  title:"Stayover clean · occupied guest space",
  area:"Rooms",
  version:1,
  status:"PUBLISHED",
  owner:"Cleaning Manager",
  intent:"Maintain an occupied guest space without unnecessarily disturbing belongings or pretending a limited service achieved the full condition.",
  criteria:[
    "Make or tidy the bed only when appropriate and permitted",
    "Remove obvious trash and empty bins",
    "Clean accessible floor areas",
    "Clean bathroom surfaces and floor when that bathroom is assigned responsibility",
    "Replenish required consumables",
    "Address odor and ventilation issues",
    "Report maintenance defects",
    "Do not move, organize, open or inspect guest belongings",
    "Do not discard anything unless clearly trash",
    "If belongings prevent proper cleaning, record LIMITED BY GUEST BELONGINGS",
    "DND or guest refusal is recorded as SERVICE DECLINED / DND, not housekeeping failure",
  ],
  evidence:"Inspection; exception evidence when the full condition cannot be achieved",
  verifier:"Source action + published checklist; no additional verifier invented",
  frequency:"OPERATING RULE UNDEFINED — stayover service cadence has not been established.",
  failureResponse:"Keep the obligation explicit. Record SERVICE DECLINED / DND or LIMITED BY GUEST BELONGINGS when applicable; report Maintenance defects rather than claiming full completion.",
  changeNote:"Decision 15 codified. Published acceptance Standard only; automatic recurrence remains disabled until cadence is approved.",
};

export const stayoverCleanChecklistV2:ChecklistTemplateDefinition={
  id:"cl-stayover-clean-v2",
  title:"Daily occupied-room stayover condition",
  area:"Housekeeping",
  version:2,
  status:"PUBLISHED",
  owner:"Cleaning",
  changeNote:"Adds independent verification for the approved daily stayover operating rule while preserving the v1 checklist for historical Requirements.",
  items:[
    {id:"clso2-1",task:"Confirm today's eligible occupied unit",outcome:"The exact current occupied unit is eligible for stayover service today.",criteria:["Guest remains another night","Arrival and departure operating days are excluded","Use current canonical occupancy after any extension or room/bed change"],evidence:"INSPECTION",verification:"SELF"},
    {id:"clso2-2",task:"Restore the applicable stayover condition",outcome:"Accessible occupied-room areas are visibly cared for without mishandling guest belongings.",criteria:["Remove obvious trash and empty bins","Clean accessible floor and assigned bathroom areas","Replenish required consumables","Record DND, refusal, belongings limits or Maintenance defects truthfully"],evidence:"INSPECTION",verification:"SELF"},
    {id:"clso2-3",task:"Independently verify the result",outcome:"The exact occupied unit meets the published stayover outcome or remains explicitly incomplete/blocked.",criteria:["Inspect the physical condition independently","Attach inspection evidence","Do not mark exceptions as completed"],evidence:"INSPECTION",verification:"INDEPENDENT"},
  ],
};

export const stayoverCleanStandardV2:StandardTemplateDefinition={
  ...stayoverCleanStandardV1,
  version:2,
  owner:"Cleaning",
  verifier:"Independent physical inspection after the stayover checklist work is complete",
  frequency:"Every eligible operating day: first eligible day is the first operating day after arrival; arrival and departure days are excluded; continuing stays and extensions follow the same rule.",
  failureResponse:"Keep the daily obligation incomplete or blocked. Record DND, refusal, guest-belongings limits or Maintenance defects; never convert an exception into completion.",
  changeNote:"Approved daily stayover cadence, 15:00 deadline, Cleaning function accountability and independent verification. Historical v1 Requirements remain unchanged.",
  execution:{
    enabled:true,
    trigger:"CLOUDBEDS_STAYOVER",
    conditions:[
      {field:"daysElapsed",operator:"GTE",value:"1"},
      {field:"isArrivalDate",operator:"EQ",value:"false"},
      {field:"isDepartureDate",operator:"EQ",value:"false"},
      {field:"stayingAnotherNight",operator:"EQ",value:"true"},
    ],
    checklistId:"cl-stayover-clean-v2",
    requiredOutcome:"The eligible occupied unit meets the published daily stayover condition by 15:00, supported by inspection evidence and independent verification; any exception remains explicitly incomplete or blocked.",
    ownerFunction:"Cleaning",
    automaticAssignment:false,
    evidencePolicy:["INSPECTION"],
    verificationPolicy:"INDEPENDENT",
    independentVerification:true,
    deadline:{source:"FIXED_OFFSET",offsetMinutes:480},
    escalation:[{afterMinutes:0,level:"ATTENTION",notify:["Cleaning"]}],
  },
};

export const cloudbedsTurnoverChecklistV1:ChecklistTemplateDefinition={
  id:"cl-cloudbeds-turnover",
  title:"Cloudbeds released-unit turnover",
  area:"Housekeeping",
  version:1,
  status:"PUBLISHED",
  owner:"Cleaning",
  changeNote:"Canonical checklist for an exact Cloudbeds turnover unit released to Cleaning.",
  items:[
    {id:"clct-1",task:"Confirm the exact released turnover unit",outcome:"The work is tied to the current canonical Cloudbeds turnover source and exact physical unit.",criteria:["Source kind is TURNOVER","Work is released to Cleaning","Unit is not currently occupied","Inventory blocks remain independent"],evidence:"INSPECTION",verification:"SELF"},
    {id:"clct-2",task:"Clean and reset the unit",outcome:"The exact released unit is restored for guest use.",criteria:["Used linen and bed reset","Surfaces and floor cleaned","Required supplies replenished","Any defect or blocker remains explicit"],evidence:"INSPECTION",verification:"SELF"},
    {id:"clct-3",task:"Independently verify READY",outcome:"The exact unit is VERIFIED READY only after independent physical inspection.",criteria:["Inspect the exact unit independently","Retain inspection evidence","Do not release a blocked, occupied or incomplete unit"],evidence:"INSPECTION",verification:"INDEPENDENT"},
  ],
};

export const cloudbedsTurnoverStandardV1:StandardTemplateDefinition={
  id:"std-cloudbeds-turnover",
  title:"Cloudbeds released-unit turnover",
  area:"Rooms",
  version:1,
  status:"PUBLISHED",
  owner:"Cleaning",
  intent:"Turn each exact confirmed Cloudbeds checkout/released unit into independently verified guest-ready condition without redefining occupancy or inventory truth.",
  criteria:["Only canonical TURNOVER work released to Cleaning is eligible","Current occupancy excludes turnover work","Exact unit identity is preserved","Inspection evidence and independent verification are required","Inventory blocks remain independent"],
  evidence:"Physical inspection of the exact released unit",
  verifier:"Independent physical inspection before VERIFIED READY",
  frequency:"For each canonical Cloudbeds turnover work item released to Cleaning.",
  failureResponse:"Keep the unit in Cleaning/unreleased state, record the blocking condition or defect and preserve any inventory block until the exact unit is independently verified ready.",
  changeNote:"Initial executable canonical Standard for current Cloudbeds turnover Requirements.",
  execution:{
    enabled:true,
    trigger:"CLOUDBEDS_TURNOVER",
    conditions:[
      {field:"kind",operator:"EQ",value:"TURNOVER"},
      {field:"ownerFunction",operator:"EQ",value:"Cleaning"},
      {field:"workReleased",operator:"EQ",value:"true"},
      {field:"roomOccupied",operator:"EQ",value:"false"},
      {field:"houseRoomId",operator:"EXISTS"},
    ],
    checklistId:"cl-cloudbeds-turnover",
    requiredOutcome:"The exact confirmed checkout/released unit is cleaned, reset and independently VERIFIED READY with inspection evidence; occupancy and inventory blocks remain separate source truth.",
    ownerFunction:"Cleaning",
    automaticAssignment:false,
    evidencePolicy:["INSPECTION"],
    verificationPolicy:"INDEPENDENT",
    independentVerification:true,
    deadline:{source:"SOURCE"},
    escalation:[{afterMinutes:0,level:"ATTENTION",notify:["Cleaning"]}],
  },
};

export const bathroomConditionChecklistV6:ChecklistTemplateDefinition={
  id:"cl-bathroom-condition",
  title:"Guest bathroom condition verification",
  area:"Bathrooms",
  version:6,
  status:"PUBLISHED",
  owner:"Cleaning Manager",
  changeNote:"Decision 16 condition criteria. Inspection frequency intentionally remains undefined.",
  items:[
    {id:"clbc-1",task:"Verify sanitation and visible condition",outcome:"Bathroom is visibly clean and sanitary for guest use.",criteria:["Toilet clean, flushed and without visible residue","Sink and faucet clean","Shower clean","Mirrors and touch surfaces clean","Floor clean and reasonably dry","No strong or unpleasant odor","No visible mold, bodily-fluid contamination or sanitation issue"],evidence:"INSPECTION",verification:"SELF"},
    {id:"clbc-2",task:"Verify supplies and essential function",outcome:"Bathroom is stocked and essential fixtures function safely.",criteria:["Toilet paper and soap stocked","Required supplies stocked","Sink and faucet functional","Shower drains properly","Water flow and temperature reliable","No active leak","No electrical or safety hazard","Fixtures, locks, lights and ventilation functional where applicable"],evidence:"FUNCTIONAL_TEST",verification:"SELF"},
    {id:"clbc-3",task:"Respect occupied/shared guest space",outcome:"Bathroom condition is restored without mishandling guest belongings.",criteria:["Guest belongings respected in occupied or shared bathrooms","Any blocking sanitation, safety, security or essential-function defect remains explicit","Minor cosmetic defects may remain open in Maintenance without being hidden"],evidence:"INSPECTION",verification:"SELF"},
  ],
};

export const bathroomConditionStandardV6:StandardTemplateDefinition={
  id:"std-bathroom",
  title:"Guest bathroom operating condition",
  area:"Bathrooms",
  version:6,
  status:"PUBLISHED",
  owner:"Cleaning Manager",
  intent:"A guest bathroom remains sanitary, safe, stocked, functional and visibly cared for whenever its condition is asserted acceptable.",
  criteria:[
    "Toilet clean, flushed, functional and without visible residue",
    "Sink and faucet clean and functional",
    "Shower clean, draining properly, with reliable water flow and temperature",
    "Mirrors and touch surfaces clean",
    "Floor clean and reasonably dry",
    "No strong or unpleasant odor",
    "Toilet paper, soap and required supplies stocked",
    "No visible mold, bodily-fluid contamination or sanitation issue",
    "No active leak or electrical/safety hazard",
    "Fixtures, locks, lights and ventilation functional where applicable",
    "Guest belongings respected in occupied/shared bathrooms",
    "Sanitation, safety, security and essential-function failures are blocking",
    "Minor cosmetic defects may remain open Maintenance without making the bathroom unusable",
  ],
  evidence:"Physical inspection; functional test where condition depends on function",
  verifier:"Physical condition must be observed; no recurrence verifier invented",
  frequency:"RECURRING CONDITION · OPERATING RULE UNDEFINED — shared bathroom inspection frequency has not been established.",
  failureResponse:"A deteriorated bathroom becomes serviceable work again. Blocking defects remain visible until repaired and the physical bathroom condition is re-validated.",
  changeNote:"Decision 16 alignment, versioned from the prior bathroom Standard. Recurrence remains undefined per Decision 43.",
};

function upsertVersioned<T extends {id:string;version:number}>(rows:T[],canonical:T){
  const existing=rows.find(row=>row.id===canonical.id);
  if(!existing)return[...rows,canonical];
  if(existing.version>=canonical.version)return rows;
  return rows.map(row=>row.id===canonical.id?canonical:row);
}

export function withApprovedW35Definitions<T extends Partial<ToolsState>>(tools:T):T&Pick<ToolsState,"standards"|"checklists">{
  let checklists=[...(tools.checklists||[])];
  checklists=upsertVersioned(checklists,stayoverCleanChecklistV1);
  checklists=upsertVersioned(checklists,stayoverCleanChecklistV2);
  checklists=upsertVersioned(checklists,cloudbedsTurnoverChecklistV1);
  checklists=upsertVersioned(checklists,bathroomConditionChecklistV6);
  let standards=[...(tools.standards||[])];
  standards=upsertVersioned(standards,stayoverCleanStandardV1);
  standards=upsertVersioned(standards,stayoverCleanStandardV2);
  standards=upsertVersioned(standards,cloudbedsTurnoverStandardV1);
  standards=upsertVersioned(standards,bathroomConditionStandardV6);
  return{...tools,checklists,standards} as T&Pick<ToolsState,"standards"|"checklists">;
}
