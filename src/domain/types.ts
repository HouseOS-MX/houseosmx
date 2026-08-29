export type RoomState =
  | "UNKNOWN"
  | "READY"
  | "OCCUPIED"
  | "CLEANING"
  | "INSPECTION_DUE"
  | "AT_RISK"
  | "BLOCKED"
  | "BED_BUG_CONTAINMENT"
  | "SPECIAL_HOLD";

export type TaskStatus = "OPEN" | "IN_PROGRESS" | "SUBMITTED" | "VERIFIED" | "REJECTED";
export type VerificationPolicy = "SELF" | "PEER" | "FUNCTIONAL_LEAD" | "MOD" | "INDEPENDENT" | "SYSTEM" | "OWNER";
export type EvidencePolicy = "NONE" | "PHOTO" | "VIDEO" | "FUNCTIONAL_TEST" | "INSPECTION";
export type WorkSource = "SEED" | "PUBLISHED_ROSTER" | "GENERATED_PLAN" | "MANUAL" | "ROOM" | "EVENT" | "MAINTENANCE" | "GUEST" | "ROSTER_GAP" | "RECOVERY";

export type HouseRole = "OWNER" | "MANAGER" | "RECEPTION_MANAGER" | "RECEPTION" | "CLEANING_MANAGER" | "CLEANING" | "NIGHT_GUARD" | "VOLUNTEER_MANAGER" | "VOLUNTEER" | "BAR_MANAGER" | "BARTENDER" | "MAINTENANCE";
export type UiRole = "General Manager" | "Owner" | "Reception" | "Cleaning" | "Bar" | "Bar Manager" | "Night Staff" | "Maintenance" | "Volunteer";
export type SimulationScenario = "NORMAL" | "STRESS" | "RECOVERY";

export interface SimulationState {
  minute: number;
  playing: boolean;
  scenario: SimulationScenario;
  occupiedBeds: number;
  turnoverUnits: number;
  cleaningRequiredHours: number;
  cleaningAvailableHours: number;
  generatedPlan: boolean;
  populatedChecklists: boolean;
}

export interface RoomConfig { id:string; name:string; floor:number; kind:"PRIVATE"|"DORM"; }
export interface PropertyConfig {
  id:string; name:string; city:string; country:string; bedCount:number; privateRoomCount:number; rooms:RoomConfig[];
  operatingRhythm:{ checkout:string; cleaningRelease:string; inspection:string; checkin:string; quietHours:string; };
}

export interface TaskTemplate {
  id:string; title:string; role:HouseRole; desiredOutcome:string; acceptanceCriteria:string[];
  evidencePolicy:EvidencePolicy; verificationPolicy:VerificationPolicy;
}
export interface TaskInstance extends TaskTemplate {
  status:TaskStatus; owner:string; dueAt:string; evidence?:string[]; verifier?:string; rejectionReason?:string;
  source?:WorkSource; sourceRef?:string; shiftTemplate?:string; scheduledDate?:string; scheduledStart?:string; scheduledEnd?:string;
  assignedPersonId?:string; function?:string;
}

export interface OperatingRosterAssignment {
  id:string; date:string; function:string; position:string; person:string; personId?:string; start:string; end:string; location:string; notes?:string;
}
export interface PublishedRosterSnapshot {
  weekStart:string;
  publishedAt:string;
  assignments:OperatingRosterAssignment[];
}

export interface RoomOperatingControl {
  status:RoomState;
  reason:string;
  actor:string;
  changedAt:string;
}

export type ExceptionKind = "ROOM" | "ROSTER_GAP" | "TASK_REJECTION" | "GUEST" | "EVENT" | "CASH" | "STANDARD";
export type ExceptionSeverity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type ExceptionStatus = "OPEN" | "MITIGATING" | "RESOLVED";
export interface OperationalException {
  id:string;
  kind:ExceptionKind;
  title:string;
  detail:string;
  sourceRef:string;
  owner:string;
  outcome:string;
  deadline:string;
  severity:ExceptionSeverity;
  status:ExceptionStatus;
  createdAt:string;
  resolvedAt?:string;
  relatedTaskIds?:string[];
  decision?:string;
}

export type EventReadiness = "READY" | "AT_RISK" | "BLOCKER";
export interface EventItem { id:string; title:string; ownerRole:HouseRole; state:EventReadiness; mitigation?:string; }
export interface EventTemplate { id:string; name:string; day:string; start:string; objective:string; phases:string[]; items:EventItem[]; }

export interface ExpenseCategory { level1:string; level2:string; level3:string; }
export type CashRequestStatus = "REQUESTED" | "APPROVED" | "CASH_RELEASED" | "SPENT" | "RECONCILED" | "CLOSED";
export interface CashRequest {
  id:string; requestor:string; purpose:string; amountRequested:number; cashReleased:number; receipts:number; cashReturned:number;
  status:CashRequestStatus; category:ExpenseCategory; source:"RECEPTION_DRAWER"|"BAR_DRAWER"|"PETTY_CASH"; dueAt:string;
}
export interface CashReconciliation { released:number; receipts:number; returned:number; accounted:number; variance:number; }

export type PaymentStatus = "REQUESTED" | "REVIEWED" | "APPROVED" | "SCHEDULED" | "PAID" | "VERIFIED";
export interface PaymentRecord {
  id:string; vendor:string; purpose:string; amount:number; owner:string; due:string; status:PaymentStatus;
  category?:ExpenseCategory; blocking?:boolean; proof?:string[]; related?:string; factura?:"YES"|"NO"|"PENDING";
}

export type GuestCaseStatus = "OPEN" | "RECOVERY_IN_PROGRESS" | "WAITING_OPS" | "FOLLOW_UP_PENDING" | "RESOLVED";
export type GuestFollowUpStatus = "NOT_REQUIRED" | "DUE" | "COMPLETED";
export interface GuestCase {
  id:string; time:string; guest:string; category:string; severity:"low"|"medium"|"high"|"critical"; detail:string;
  immediateAction?:string; guestOwner:string; opsOwner:string; status:GuestCaseStatus; containment?:boolean; roomId?:string; location?:string;
  followUpStatus?:GuestFollowUpStatus; followUpDue?:string; guestOutcome?:"UNKNOWN"|"RECOVERED"|"NOT_RECOVERED"; followUpNote?:string;
}

export interface AuditRecord { id:string; time:string; type:string; actor:string; record:string; }
export interface HandoverRecord { id:string; time:string; fromRole:string; facts:string; exceptions:string; nextAction:string; submitted:boolean; }
export type AuditCheckStatus = "DUE" | "IN_PROGRESS" | "PASSED" | "FAILED";
export interface StandardAudit { id:string; area:string; verifier:string; due:string; status:AuditCheckStatus; finding?:string; correctiveAction?:string; }

export interface RuntimeState {
  role:UiRole;
  operatingDate:string;
  publishedRoster:PublishedRosterSnapshot|null;
  simulation:SimulationState;
  rooms:Record<string,RoomState>;
  roomControls:Record<string,RoomOperatingControl>;
  simulationRoomSignals:Record<string,RoomState>;
  eventControls:Record<string,EventReadiness>;
  simulationEventSignals:Record<string,EventReadiness>;
  exceptions:OperationalException[];
  tasks:TaskInstance[];
  eventItems:EventItem[];
  eventPreflight:Record<string,EventReadiness>;
  cashRequests:CashRequest[];
  cashSources:Record<CashRequest["source"],number>;
  payments:PaymentRecord[];
  guestCases:GuestCase[];
  auditTrail:AuditRecord[];
  handovers:HandoverRecord[];
  standardAudits:StandardAudit[];
}
