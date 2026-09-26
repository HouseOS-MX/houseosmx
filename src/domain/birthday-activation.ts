/** Birthday policy uses Mexico City calendar days, independently of House rollover. */
export type BirthdayDisposition = "COMPLETED" | "PREFERS_NO_ATTENTION" | "MISSED" | "LATE_DISCOVERY";
export type BirthdayActivationState = BirthdayDisposition | "PREPARING" | "ACTION_REQUIRED" | "INCOMPLETE" | "NOT_APPLICABLE";
export interface BirthdayDiscovery {
  guestIdentity: string;
  stayIdentity: string;
  birthdayDate: string;
  firstKnownAt: string;
  evidenceRef: string;
  /** True only when canonical history establishes first discovery, not first render. */
  firstDiscoveryEstablished: boolean;
}
export interface BirthdayActivationInput {
  now: string;
  birthdayDate: string | null;
  guestIdentity: string | null;
  stayIdentity: string | null;
  sourceCurrent: boolean;
  stayConfirmed: boolean;
  available: boolean;
  /** Authoritative evidence of interaction availability before the window ended. */
  wasAvailable?: boolean;
  discovery?: BirthdayDiscovery;
  checkedInAt?: string | null;
  checkedOutAt?: string | null;
  planAuthorized: boolean;
  planDeadline?: string | null;
  completion?: BirthdayDisposition;
  recognitionRecorded?: boolean;
  preference?: "WANTS_ATTENTION" | "NO_ATTENTION" | "UNKNOWN";
  mandatoryPlanActionsComplete?: boolean;
}
export interface BirthdayActivationEvaluation {
  occurrence: string | null;
  birthdayDate: string | null;
  state: BirthdayActivationState;
  audit: "COMPLIANT" | "NON_COMPLIANT" | "INCOMPLETE" | "NOT_YET_ENFORCEABLE";
  reason: string;
  priority: "NORMAL" | "HIGH" | null;
  requirement: "ACTIVE" | "VERIFY" | "TERMINALIZE" | "NONE";
  actionableWindowEnd: string | null;
  deadline: string | null;
  preparationDeadline: string | null;
}
const instant = (value?: string | null) => value && /T.*(?:Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value)) ? Date.parse(value) : null;
const validDate = (value?: string | null) => Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T12:00:00Z`)) && new Date(`${value}T12:00:00Z`).toISOString().slice(0,10) === value);
export const birthdayCalendarDate = (at: string) => new Intl.DateTimeFormat("en-CA", {timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(at));
export const birthdayOccurrence = (guest: string, stay: string, date: string) => `birthday:${encodeURIComponent(guest)}:${encodeURIComponent(stay)}:${date}`;

export function evaluateBirthdayActivation(input: BirthdayActivationInput): BirthdayActivationEvaluation {
  const out: BirthdayActivationEvaluation = {occurrence:null,birthdayDate:input.birthdayDate,state:"INCOMPLETE",audit:"INCOMPLETE",reason:"BIRTHDAY_IDENTITY_OR_PROVENANCE_UNRESOLVED",priority:null,requirement:"NONE",actionableWindowEnd:null,deadline:null,preparationDeadline:null};
  const now = instant(input.now);
  if(now === null || !validDate(input.birthdayDate) || !input.guestIdentity || !input.stayIdentity) return out;
  const date = input.birthdayDate!;
  out.occurrence = birthdayOccurrence(input.guestIdentity,input.stayIdentity,date);
  const birthdayEnd = Date.parse(`${date}T23:59:59-06:00`), checkout = instant(input.checkedOutAt);
  const end = checkout === null ? birthdayEnd : Math.min(birthdayEnd,checkout);
  out.actionableWindowEnd = new Date(end).toISOString();
  const planEnd = (input.planAuthorized || input.completion === "MISSED") ? instant(input.planDeadline) : null;
  out.deadline = new Date(planEnd === null ? end : Math.min(end,planEnd)).toISOString();
  // Source loss must never manufacture a miss, checkout, late discovery or success.
  if(!input.sourceCurrent || !input.stayConfirmed) return {...out,reason:"BIRTHDAY_SOURCE_INCOMPLETE"};
  if(checkout !== null && birthdayCalendarDate(new Date(checkout).toISOString()) < date) return {...out,state:"NOT_APPLICABLE",reason:"CHECKED_OUT_BEFORE_BIRTHDAY",requirement:"TERMINALIZE"};
  const evidence = input.discovery;
  const known = instant(evidence?.firstKnownAt);
  if(!evidence || known === null || known > now || !evidence.evidenceRef || evidence.guestIdentity !== input.guestIdentity || evidence.stayIdentity !== input.stayIdentity || evidence.birthdayDate !== date) return out;
  if(known > end) return evidence.firstDiscoveryEstablished
    ? {...out,state:"LATE_DISCOVERY",reason:"BIRTHDAY_DISCOVERED_AFTER_ACTIONABLE_WINDOW",requirement:"TERMINALIZE"}
    : {...out,reason:"BIRTHDAY_FIRST_DISCOVERY_UNRESOLVED"};
  const recognised = input.recognitionRecorded === true;
  if(input.completion === "PREFERS_NO_ATTENTION" && recognised && input.preference === "NO_ATTENTION") return {...out,state:"PREFERS_NO_ATTENTION",audit:"COMPLIANT",reason:"RECOGNITION_AND_NO_ATTENTION_PREFERENCE_RECORDED",requirement:"VERIFY"};
  if(input.completion === "COMPLETED" && recognised && input.preference === "WANTS_ATTENTION" && input.planAuthorized && input.mandatoryPlanActionsComplete === true) return {...out,state:"COMPLETED",audit:"COMPLIANT",reason:"AUTHORIZED_INDIVIDUAL_PLAN_EXECUTION_RECORDED",requirement:"VERIFY"};
  if(input.completion === "COMPLETED" || input.completion === "PREFERS_NO_ATTENTION") return {...out,reason:"BIRTHDAY_ACTION_EVIDENCE_INCOMPLETE"};
  if(now > end || (planEnd !== null && planEnd >= known && now > planEnd) || input.completion === "MISSED") {
    const arrival=instant(input.checkedInAt);
    if(!input.wasAvailable && !input.available && !(arrival!==null&&arrival<=end))return {...out,reason:"BIRTHDAY_ACTIONABLE_AVAILABILITY_UNRESOLVED"};
    return {...out,state:"MISSED",audit:"NON_COMPLIANT",reason:"KNOWN_ACTIONABLE_BIRTHDAY_NOT_COMPLETED",requirement:"TERMINALIZE"};
  }
  if(input.completion === "LATE_DISCOVERY") return {...out,reason:"LATE_DISCOVERY_CONTRADICTS_KNOWN_ACTIONABLE_EVIDENCE"};
  const days = Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${birthdayCalendarDate(input.now)}T12:00:00Z`))/86400000);
  if(days > 3) return {...out,state:"PREPARING",audit:"NOT_YET_ENFORCEABLE",reason:"BIRTHDAY_OUTSIDE_PREPARATION_WINDOW"};
  if(!input.available) return {...out,reason:"GUEST_NOT_YET_AVAILABLE_FOR_INTERACTION"};
  const previousDay = new Date(Date.parse(`${date}T12:00:00Z`) - 86400000).toISOString().slice(0,10);
  const cutoff = Date.parse(`${previousDay}T18:00:00-06:00`), checkin = instant(input.checkedInAt);
  if(checkin !== null && checkin < cutoff && known < cutoff) out.preparationDeadline = new Date(cutoff).toISOString();
  const high = days === 0 || (now >= cutoff && !input.planAuthorized);
  return {...out,state:high?"ACTION_REQUIRED":"PREPARING",audit:"NOT_YET_ENFORCEABLE",reason:high?"BIRTHDAY_RESPONSE_REQUIRED":"BIRTHDAY_PREPARATION_ACTIVE",priority:high?"HIGH":"NORMAL",requirement:"ACTIVE"};
}

export function birthdayDispositionCounts(states: readonly BirthdayActivationState[]) {
  return {completed:states.filter(s=>s==="COMPLETED").length,prefersNoAttention:states.filter(s=>s==="PREFERS_NO_ATTENTION").length,missed:states.filter(s=>s==="MISSED").length,lateDiscovery:states.filter(s=>s==="LATE_DISCOVERY").length};
}
