import type {StandardTemplateDefinition} from "@/domain/tools";

/** Approved 2026-09-25 Bar Revenue Pace v1 policy. */
export const apapachoBarRevenuePaceStandardV1:StandardTemplateDefinition={
  id:"std-bar-revenue-pace",
  title:"Bar Revenue Pace",
  area:"Bar",
  version:1,
  status:"PUBLISHED",
  owner:"Bar",
  intent:"Finished-order Parrot net sales recover from AT RISK to at least WATCH before the current service day closes and finish at or above the Bar sales goal for that date.",
  criteria:[
    "Revenue authority is Parrot finished-order net sales after discounts.",
    "Before 20:00 America/Mexico_City, pace is observed but does not create an underperformance Requirement.",
    "At or after 20:00, a current LIVE service day creates one Requirement only when the approved historical pace model reports AT_RISK.",
    "Unavailable, incomplete, provisional, or last-confirmed evidence never becomes zero or a false failure.",
  ],
  evidence:"Canonical Parrot service-day revenue and the retained completed-day median/lower-quartile pace model.",
  verifier:"SYSTEM · PARROT",
  frequency:"Every canonical Parrot current-day refresh",
  failureResponse:"Create or maintain one NORMAL Bar Requirement for the current service date; recover to WATCH or ON_PACE before service-day close.",
  changeNote:"v1 approved 2026-09-25: 20:00 checkpoint, no automatic escalation, no automatic commercial tactic, and truthful closed-day terminalization.",
  execution:{
    enabled:true,
    trigger:"PARROT_BAR_REVENUE_PACE",
    conditions:[
      {field:"sourceState",operator:"EQ",value:"LIVE"},
      {field:"checkpoint",operator:"EQ",value:"AT_OR_AFTER"},
      {field:"paceState",operator:"EQ",value:"AT_RISK"},
      {field:"sourceComplete",operator:"EQ",value:"true"},
    ],
    checklistId:"",
    requiredOutcome:"Recover from AT RISK to at least WATCH before service-day close.",
    ownerFunction:"Bar",
    automaticAssignment:false,
    evidencePolicy:["PARROT_FINISHED_ORDER_NET_SALES_AFTER_DISCOUNTS"],
    verificationPolicy:"SYSTEM · PARROT",
    independentVerification:false,
    deadline:{source:"SOURCE"},
    escalation:[],
  },
};
