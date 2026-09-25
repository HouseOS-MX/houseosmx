import type {StandardTemplateDefinition} from "@/domain/tools";

/** Approved 2026-09-25 operating policy for the first live Three-S loop. */
export const apapachoDobCaptureStandardV1:StandardTemplateDefinition={
  id:"std-frontdesk-dob-capture",
  title:"DOB capture at check-in",
  area:"Front Desk",
  version:1,
  status:"PUBLISHED",
  owner:"Management",
  intent:"Every guest in the authoritative current in-house population has DOB present in the authoritative Cloudbeds guest profile.",
  criteria:[
    "The denominator is the authoritative current in-house guest population, never reservations, beds or names.",
    "Resolved profiles are PRESENT or MISSING; unresolved identities and incomplete source evidence remain UNKNOWN.",
    "Only authoritative Cloudbeds guest-profile DOB presence verifies the outcome.",
  ],
  evidence:"Cloudbeds PMS guest profile presence state; the DOB value itself is not copied into Three-S persistence.",
  verifier:"SYSTEM · CLOUDBEDS",
  frequency:"Every authoritative current-guest refresh",
  failureResponse:"Keep one current governed Front Desk obligation open with exact identifiable exceptions and unknown population shown separately.",
  changeNote:"v1 approved 2026-09-25: state-based DOB capture at check-in; no clock deadline or automatic escalation.",
  execution:{
    enabled:true,
    trigger:"CLOUDBEDS_GUEST_DOB_CAPTURE",
    conditions:[],
    checklistId:"",
    requiredOutcome:"DOB is present in the authoritative Cloudbeds guest profile for every eligible current in-house guest.",
    ownerFunction:"Front Desk",
    automaticAssignment:false,
    evidencePolicy:["CLOUDBEDS_PMS_GUEST_PROFILE_STATE"],
    verificationPolicy:"SYSTEM · CLOUDBEDS",
    independentVerification:false,
    deadline:{source:"NONE"},
    escalation:[],
  },
};
