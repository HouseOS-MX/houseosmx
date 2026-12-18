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

/** Keep the v1 definition for historical audits. The current standard measures
 * operational country coverage without changing Cloudbeds nationality. */
export const apapachoGuestCountryStandardV2:StandardTemplateDefinition={
  ...apapachoNationalityCaptureStandardV1,
  version:2,
  title:"Guest country at check-in",
  intent:"Each current guest has a country on file. Use nationality first, then country of residence.",
  criteria:[
    apapachoNationalityCaptureStandardV1.criteria[0],
    "Use the same guest’s country of residence only when nationality is blank.",
    "Keep conflicting fields, unavailable evidence and unidentified guests separate from confirmed missing countries.",
  ],
  evidence:"Cloudbeds guest country status and source field. Residence does not change the recorded nationality.",
  changeNote:"v2 accepts country of residence when the guest has no nationality on file.",
  execution:{
    ...apapachoNationalityCaptureStandardV1.execution!,
    requiredOutcome:"Each identified guest has a nationality or country of residence in their Cloudbeds profile.",
    evidencePolicy:["CLOUDBEDS_PMS_GUEST_COUNTRY_STATE"],
  },
};
