import type {HumanAttributed} from '@/domain/human-attribution';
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
export type WorkSource = "SEED" | "PUBLISHED_ROSTER" | "GENERATED_PLAN" | "MANUAL" | "ROOM" | "EVENT" | "MAINTENANCE" | "GUEST" | "ROSTER_GAP" | "RECOVERY" | "REQUIREMENT";
export type HouseRole = "OWNER" | "MANAGER" | "RECEPTION_MANAGER" | "RECEPTION" | "CLEANING_MANAGER" | "CLEANING" | "NIGHT_GUARD" | "VOLUNTEER_MANAGER" | "VOLUNTEER" | "BAR_MANAGER" | "BARTENDER" | "MAINTENANCE";
export type UiRole = "General Manager" | "Owner" | "Operations Manager" | "Front Desk Lead" | "Reception" | "Cleaning Lead" | "Cleaning" | "Bar" | "Bar Manager" | "Night Staff" | "Maintenance" | "Volunteer";
export type SimulationScenario = "NORMAL" | "STRESS" | "RECOVERY";
export interface SimulationState {minute:number;playing:boolean;scenario:SimulationScenario;occupiedBeds:number;turnoverUnits:number;cleaningRequiredHours:number;cleaningAvailableHours:number;generatedPlan:boolean;populatedChecklists:boolean;}
export interface RoomConfig{id:string;name:string;floor:number;kind:"PRIVATE"|"DORM";turnoverRouteOrder?:number;}
export interface PropertyConfig{id:string;name:string;city:string;country:string;bedCount:number;privateRoomCount:number;rooms:RoomConfig[];operatingRhythm:{checkout:string;cleaningRelease:string;inspection:string;checkin:string;quietHours:string;};}
export interface TaskTemplate{id:string;title:string;role:HouseRole;desiredOutcome:string;acceptanceCriteria:string[];evidencePolicy:EvidencePolicy;verificationPolicy:VerificationPolicy;}
export interface TaskInstance extends TaskTemplate,HumanAttributed{recoveryVerification?:{requirementId:string;standardId:string;standardVersion:number;verifierUserId:string;verifiedAt:string;evidence:string[];result:"VERIFIED"};performedByUserIds?:string[];submittedByUserId?:string;verifiedByUserId?:string;verifiedAt?:string;status:TaskStatus;owner:string;dueAt:string;evidence?:string[];verifier?:string;rejectionReason?:string;source?:WorkSource;sourceRef?:string;requirementId?:string;checklistId?:string;checklistItemId?:string;shiftTemplate?:string;scheduledDate?:string;scheduledStart?:string;scheduledEnd?:string;assignedPersonId?:string;function?:string;}
export interface OperatingRosterAssignment{id:string;date:string;function:string;position:string;person:string;personId?:string;start:string;end:string;endDate?:string;location:string;notes?:string;}
export interface PublishedRosterSnapshot{weekStart:string;publishedAt:string;assignments:OperatingRosterAssignment[];}
export interface RoomOperatingControl extends HumanAttributed{status:RoomState;reason:string;actor:string;changedAt:string;}
export type ExceptionKind="ROOM"|"ROSTER_GAP"|"TASK_REJECTION"|"GUEST"|"EVENT"|"CASH"|"STANDARD";
export type ExceptionSeverity="LOW"|"MEDIUM"|"HIGH"|"CRITICAL";
export type ExceptionStatus="OPEN"|"MITIGATING"|"RESOLVED";
export interface OperationalException{id:string;kind:ExceptionKind;title:string;detail:string;sourceRef:string;owner:string;outcome:string;deadline:string;severity:ExceptionSeverity;status:ExceptionStatus;createdAt:string;resolvedAt?:string;relatedTaskIds?:string[];decision?:string;}
export type EventReadiness="READY"|"AT_RISK"|"BLOCKER";
export interface EventItem{id:string;title:string;ownerRole:HouseRole;state:EventReadiness;mitigation?:string;}
export interface EventTemplate{id:string;name:string;day:string;start:string;objective:string;phases:string[];items:EventItem[];}
export interface ExpenseCategory{level1:string;level2:string;level3:string;}
export type CashRequestStatus="REQUESTED"|"APPROVED"|"CASH_RELEASED"|"SPENT"|"RECONCILED"|"CLOSED";
export interface CashRequest extends HumanAttributed{id:string;requestor:string;purpose:string;detail?:string;amountRequested:number;cashReleased:number;receipts:number;cashReturned:number;status:CashRequestStatus;category:ExpenseCategory;source:"RECEPTION_DRAWER"|"BAR_DRAWER"|"PETTY_CASH";dueAt:string;}
export interface CashReconciliation{released:number;receipts:number;returned:number;accounted:number;variance:number;}
export type PaymentStatus="REQUESTED"|"REVIEWED"|"APPROVED"|"SCHEDULED"|"PAID"|"VERIFIED";
export interface PaymentRecord{id:string;vendor:string;purpose:string;amount:number;owner:string;due:string;status:PaymentStatus;category?:ExpenseCategory;blocking?:boolean;proof?:string[];related?:string;factura?:"YES"|"NO"|"PENDING";createdAt?:string;requester?:import('./payment-governance').PaymentActor;paidAt?:string;history?:import('./payment-governance').PaymentHistoryEntry[];evidence?:import('./payment-governance').PaymentEvidence[];verification?:import('./payment-governance').PaymentVerification;propertyId?:string;budgetControlVersion?:2;budgetBucket?:import('./payment-budget').PaymentBucket;allocationMonth?:string;approval?:import('./payment-budget').PaymentApproval;scheduledPaymentDate?:string;scheduledAt?:string;scheduledBy?:import('./payment-governance').PaymentActor;paidAmount?:number;paymentRecordedAt?:string;paymentRecordedBy?:import('./payment-governance').PaymentActor;}
/** Additive server-owned commissioning history; original case truth is retained. */
export interface GuestCase{intake?:import("./ops-safety").Intake;filedBy?:string;filedByUserId?:string;}
export interface GuestCase{commissioningDisposition?:import('./commissioning-room-move').RoomMoveCommissioningDisposition;}
export interface GuestCase {caseClosure?:{at:string;actorId:string;actorName:string;note:string;outcome:import('./guest-recovery').DeskClosureOutcome};}
/** One server-validated operational assignment; guest recovery remains separate. */
export interface GuestCase {operationalHandoff?:{operationId:string;expectedVersion:number;requirementId:string;recipientPersonId:string;recipientName:string;senderPersonId?:string;senderUserId:string;senderName:string;requestedAt:string;instruction:string};}
export interface GuestCase{cleaningObstruction?:import('./cleaning-obstruction').CleaningObstruction;}
export interface GuestCase{roomMovePhysicalReconciliations?:import('./room-move-physical-reconciliation').RoomMovePhysicalReconciliation[];}
export interface GuestCase{roomMoveHoldClearances?:import('./room-move-hold-clearance').RoomMoveHoldClearance[];}
/** Server-derived, role-safe projection; never a second operational store. */
export interface RuntimeState{cleaningObstructions?:import('./cleaning-obstruction').CleaningObstructionView[];}
export type GuestCaseStatus="OPEN"|"RECOVERY_IN_PROGRESS"|"WAITING_OPS"|"FOLLOW_UP_PENDING"|"RESOLVED";
export type GuestFollowUpStatus="NOT_REQUIRED"|"DUE"|"COMPLETED";
export type GuestOperationalOutcome="UNCONFIRMED"|"RESTORED"|"NOT_REQUIRED";
export type GuestOutcome="UNKNOWN"|"RECOVERED"|"NOT_RECOVERED";
export interface GuestFollowUpAttempt extends HumanAttributed{outcome:Exclude<GuestOutcome,"UNKNOWN">;note:string;recordedAt:string;recordedBy:string;}
export interface GuestCase extends HumanAttributed{lifecycleVersion?:number;lifecycleHistory?:import("./guest-case-lifecycle").CaseHistory[];conductResolution?:{at:string;actorId:string;actorName:string;note:string};id:string;time:string;guest:string;category:string;severity:"low"|"medium"|"high"|"critical";detail:string;immediateAction?:string;guestOwner:string;opsOwner:string;status:GuestCaseStatus;containment?:boolean;roomId?:string;location?:string;reservationID?:string;blockedUnitIds?:string[];followUpStatus?:GuestFollowUpStatus;followUpDue?:string;guestOutcome?:GuestOutcome;followUpNote?:string;operationalOutcome?:GuestOperationalOutcome;operationalOutcomeNote?:string;operationalOutcomeAt?:string;operationalOutcomeBy?:string;guestOutcomeAt?:string;guestOutcomeBy?:string;followUpHistory?:GuestFollowUpAttempt[];noShow?:import("@/domain/front-desk-no-show").NoShowCaseControl;conduct?:import("@/domain/guest-conduct").GuestConductIncident;}
export interface AuditRecord extends HumanAttributed{id:string;time:string;type:string;actor:string;record:string;occurredAt?:string;source?:string;before?:unknown;after?:unknown;entityType?:string;entityId?:string;}
export interface HandoverRecord extends HumanAttributed{id:string;time:string;fromRole:string;facts:string;exceptions:string;nextAction:string;submitted:boolean;}
export type AuditCheckStatus="DUE"|"IN_PROGRESS"|"PASSED"|"FAILED";
export interface StandardAudit extends HumanAttributed{id:string;area:string;verifier:string;due:string;status:AuditCheckStatus;checkedAt?:string;finding?:string;correctiveAction?:string;}
export interface DevelopmentTaskArchiveEntry{operatingDate:string;archivedAt:string;tasks:TaskInstance[];}
export interface RuntimeState extends HumanAttributed{role:UiRole;operatingDate:string;publishedRoster:PublishedRosterSnapshot|null;simulation:SimulationState;rooms:Record<string,RoomState>;roomControls:Record<string,RoomOperatingControl>;simulationRoomSignals:Record<string,RoomState>;eventControls:Record<string,EventReadiness>;simulationEventSignals:Record<string,EventReadiness>;exceptions:OperationalException[];tasks:TaskInstance[];developmentTaskArchive?:DevelopmentTaskArchiveEntry[];eventItems:EventItem[];eventPreflight:Record<string,EventReadiness>;cashRequests:CashRequest[];cashSources:Record<CashRequest["source"],number>;payments:PaymentRecord[];guestCases:GuestCase[];auditTrail:AuditRecord[];handovers:HandoverRecord[];standardAudits:StandardAudit[];}
