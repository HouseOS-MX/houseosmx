import type {ChecklistTemplateDefinition,StandardTemplateDefinition} from "@/domain/tools";

export const apapachoBedBugContainmentChecklist:ChecklistTemplateDefinition={
  id:"cl-frontdesk-bedbug-containment",
  title:"Suspected bed-bug containment + safe reopening",
  area:"Guest Care / Rooms",
  version:1,
  status:"PUBLISHED",
  owner:"Management",
  changeNote:"Approved operational control: suspected bed-bug case immediately holds the room; Management owns containment and verified reopening.",
  items:[
    {id:"fd-bug-01",task:"Confirm containment + inventory hold",outcome:"The affected room remains unavailable to normal guest release while the suspected condition is unresolved.",criteria:["Exact room identified","BED BUG CONTAINMENT state visible","No Front Desk release while containment is active","Management has acknowledged ownership"],evidence:"INSPECTION",verification:"MANAGER"},
    {id:"fd-bug-02",task:"Own guest care + operating response",outcome:"Affected guests and downstream room operations have an explicit management-owned response.",criteria:["Guest-care action recorded","Cleaning / maintenance assessment routed as needed","Any relocation or inventory impact is recorded","No treatment details are improvised outside the approved SOP"],evidence:"INSPECTION",verification:"MANAGER"},
    {id:"fd-bug-03",task:"Verify safe reopening",outcome:"The room returns to sale/use only after the approved containment/treatment process has been completed and Management verifies release.",criteria:["Approved treatment / assessment outcome recorded","Required evidence retained","Management explicitly verifies reopening","Room state is deliberately changed out of containment"],evidence:"INSPECTION",verification:"MANAGER"},
  ],
};

export const apapachoBedBugContainmentStandard:StandardTemplateDefinition={
  id:"std-frontdesk-bedbug",
  title:"Suspected bed-bug containment",
  area:"Guest Care / Rooms",
  version:2,
  status:"PUBLISHED",
  owner:"Management",
  intent:"A suspected bed-bug case immediately protects the affected room from guest release, gives Management explicit ownership, and requires verified resolution before reopening.",
  criteria:["Bed Bugs guest case identifies an exact room","Affected room enters BED BUG CONTAINMENT immediately","Management is escalated immediately","Guest-care and operating response are owned","Room cannot return to normal release until Management verifies the approved reopening outcome"],
  evidence:"Guest case + room containment state + management verification / approved treatment evidence",
  verifier:"Management",
  frequency:"Every suspected bed-bug case",
  failureResponse:"Keep the affected room unavailable, keep the Requirement open, and escalate to Management until the containment and safe-reopening outcome is verified.",
  changeNote:"v2 approved 2026-09-01: Bed Bugs case automatically blocks the room and immediately escalates to Management.",
  execution:{
    enabled:true,
    trigger:"GUEST_CASE",
    conditions:[{field:"category",operator:"EQ",value:"Bed Bugs"}],
    checklistId:"cl-frontdesk-bedbug-containment",
    requiredOutcome:"The affected room remains contained and unavailable until Management verifies the approved safe-reopening outcome.",
    ownerFunction:"Management",
    evidencePolicy:["INSPECTION"],
    verificationPolicy:"MANAGER",
    independentVerification:false,
    deadline:{source:"FIXED_OFFSET",offsetMinutes:0},
    escalation:[{afterMinutes:0,level:"MANAGER",notify:["Management"]}],
  },
};
