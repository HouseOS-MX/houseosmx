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
  checklists=upsertVersioned(checklists,bathroomConditionChecklistV6);
  let standards=[...(tools.standards||[])];
  standards=upsertVersioned(standards,stayoverCleanStandardV1);
  standards=upsertVersioned(standards,bathroomConditionStandardV6);
  return{...tools,checklists,standards} as T&Pick<ToolsState,"standards"|"checklists">;
}
