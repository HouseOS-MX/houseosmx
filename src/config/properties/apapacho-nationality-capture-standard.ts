import type {StandardTemplateDefinition} from "@/domain/tools";

/** Approved 2026-09-25 policy for Nationality / Citizenship Capture at Check-in. */
export const apapachoNationalityCaptureStandardV1:StandardTemplateDefinition={
  id:"std-frontdesk-nationality-capture",
  title:"Nationality / Citizenship Capture at Check-in",
  area:"Front Desk",
  version:1,
  status:"PUBLISHED",
  owner:"Management",
  intent:"Every resolved guest in the authoritative current in-house population has explicit nationality or citizenship in the authoritative Cloudbeds guest profile.",
  criteria:[
    "The denominator is the authoritative current in-house guest population, never reservations, beds, room count, accommodation segments, or names.",
    "Only guestNationality and proven standard nationality aliases are authority; residence, address, birth, document, passport, and generic country fields are excluded.",
    "Resolved profiles are KNOWN, MISSING, or CONFLICT; unresolved identities and unavailable provider detail remain UNKNOWN.",
    "No operational excuse converts missing nationality into compliant capture.",
  ],
  evidence:"Cloudbeds explicit nationality/citizenship state and minimum source provenance; full guest profiles are not copied into Three-S persistence.",
  verifier:"SYSTEM · CLOUDBEDS",
  frequency:"Every authoritative current-guest refresh",
  failureResponse:"Keep one current governed Front Desk obligation open with exact resolved missing exceptions; show structural unknowns and conflicts separately.",
  changeNote:"v1 approved 2026-09-25: immediate state-based capture at check-in; no clock deadline, automatic escalation, or named auto-assignment.",
  execution:{
    enabled:true,
    trigger:"CLOUDBEDS_GUEST_NATIONALITY_CAPTURE",
    conditions:[],
    checklistId:"",
    requiredOutcome:"Explicit nationality or citizenship is present in the authoritative Cloudbeds guest profile for every resolved current in-house guest.",
    ownerFunction:"Front Desk",
    automaticAssignment:false,
    evidencePolicy:["CLOUDBEDS_PMS_GUEST_NATIONALITY_STATE"],
    verificationPolicy:"SYSTEM · CLOUDBEDS",
    independentVerification:false,
    deadline:{source:"NONE"},
    escalation:[],
  },
};
