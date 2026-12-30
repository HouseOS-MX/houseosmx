import type {BriefGuestAccess} from './brief-guest-access';
import type {HumanAttributed} from '@/domain/human-attribution';
import type {ExecutableStandardConfig} from "@/domain/standard-execution";
import type {RevenueSeason,RevenueStrategyConfig} from "@/domain/revenue-strategy";

export type ToolStatus="DRAFT"|"IN_REVIEW"|"PUBLISHED"|"ARCHIVED";
export type ToolFunction="Front Desk"|"Cleaning"|"Bar"|"Maintenance"|"Management"|"Activities"|"Night";

export interface RosterPerson extends HumanAttributed{
  id:string;
  /** Latest/last readable code snapshot; identity is id/authUserId. */
  userCode?:string;
  name:string;
  primaryFunction:ToolFunction;
  staffType?:"STAFF"|"VOLUNTEER";
  functions:ToolFunction[];
  phone:string;
  photo?:string;
  /** Server-owned photo lifecycle audit; generic profile writes cannot change it. */
  photoAudit?:import('./staff-identity').StaffPhotoAudit[];
  email?:string;
  availability?:string;
  notes?:string;
  active:boolean;
  authUserId?:string;
  capabilities?:string[];
}

export interface ScheduleAssignment extends HumanAttributed{
  /** Optional provenance; these remain canonical shifts, not a second roster. */
  templateWeekId?:string; templateSlotId?:string; templateSeat?:number;
  id:string; date:string; function:ToolFunction; position:string; person:string; personId?:string; start:string; end:string; endDate?:string; location:string; activityId?:string; notes?:string; status:ToolStatus;
}
export interface SchedulePublication extends HumanAttributed{weekStart:string;status:ToolStatus;publishedAt?:string;publishedBy?:string;openCoverage?:import('./schedule-open-coverage').ScheduleOpenCoverage;}
export type SpecialDateKind="HOLIDAY"|"CULTURAL"|"LOCAL_EVENT"|"DEMAND_PERIOD";
export type DemandLevel="ELEVATED"|"HIGH"|"PEAK";
export type EventBriefArchiveReason="DUPLICATE_CREATED_BY_MISTAKE"|"CANCELLED"|"SUPERSEDED"|"OTHER";
export interface EventBriefArchive{
  archivedAt:string;
  archivedBy:string;
  archivedByName:string;
  reason:EventBriefArchiveReason;
  otherReason?:string;
}
export interface CalendarEvent extends HumanAttributed{
  /** Server-issued, per occurrence. Preserve the predecessor even when its replacement is subsequently changed. */
  cancellation?:{at:string;by:string;reason:string;replacementId?:string};
  replacesId?:string;
  id:string; title:string; type:"ACTIVITY"|"EVENT"|"SPECIAL_DATE"|"DEADLINE"|"MAINTENANCE"|"MARKETING"|"OPERATING";
  date:string; endDate?:string; start:string; end:string; location:string; owner:string; status:ToolStatus; guestFacing:boolean; expectedAttendance?:number; promise?:string;
  revenueManaged?:boolean; revenueSeason?:RevenueSeason;
  specialDateKind?:SpecialDateKind; demandLevel?:DemandLevel;
  activityStandardId?:string; activityStandardVersion?:number;
  /** Explicit operational Event Lead; owner remains display/functional text. */
  eventLeadPersonId?:string;
  recurrenceSeriesId?:string; recurrenceDate?:string; recurrenceOverride?:boolean; recurrenceArchived?:boolean;
  /** Auditable Event Builder archive disposition. This is not an execution result. */
  briefArchive?:EventBriefArchive;
}
export interface ActivityRecurrenceSeries extends HumanAttributed{
  titleCorrected?:boolean;
  creationIntent?:string;
  id:string;
  activityKey:string;
  title:string;
  frequency:"WEEKLY";
  weekday:number;
  startDate:string;
  endDate?:string;
  active:boolean;
  skippedDates:string[];
  activityStandardId:string;
  activityStandardVersion:number;
  generatedThrough?:string;
  createdAt:string;
  createdBy:string;
  updatedAt:string;
  updatedBy:string;
  lastStandardUpgradeAt?:string;
  lastStandardUpgradeBy?:string;
  previousActivityStandardId?:string;
  previousActivityStandardVersion?:number;
}
export type EventDepartment="Management"|"Front Desk"|"Bar"|"Cleaning"|"Maintenance"|"Activities"|"Night"|"Marketing"|"Owners"|"All"|"Operations"|"Security";
export type EventDepartmentWorkStatus="OPEN"|"DONE"|"BLOCKED";
export interface EventDepartmentWork extends HumanAttributed{
  id:string;
  /** Stable approved-brief identity when this row is projected into an occurrence. */
  sourceActionId?:string;
  department:EventDepartment;
  task:string;
  owner?:string;
  /** Undefined is legacy-compatible and means the action is required in live execution. */
  executionRequired?:boolean;
  executionExclusionReason?:string;
  daysBefore?:number;
  note?:string;
  status:EventDepartmentWorkStatus;
  phase?:"BEFORE"|"DURING"|"AFTER";
  stage?:"prep"|"flight"|"live"|"after";
  workstream?:string;
  workstreamOwner?:string;
  supportingDepartments?:EventDepartment[];
  scheduledAt?:string;
  dependencyIds?:string[];
  dependencyImpact?:string;
  evidence?:string;
  /** Short live-execution observation, separate from planning notes and event results. */
  observation?:string;
  observedAt?:string;
  observedBy?:string;
  /** Required context while the canonical action status is BLOCKED. */
  blockedReason?:string;
}
export type EventActualVerification="VERIFIED_SOURCE"|"VERIFIED_MANUAL"|"UNKNOWN";
export type EventMeasurementScope="OCCURRENCE"|"FULL_NIGHT_BAR"|"EVENT_ATTRIBUTED_BAR";
export type EventRevenueBasis="FULL_NIGHT_BAR_REVENUE"|"EVENT_ATTRIBUTED_BAR_REVENUE";
export type EventPopulationBasis="UNIQUE_EVENT_PARTICIPANTS"|"AVERAGE_ATTENDANCE"|"PEAK_ATTENDANCE"|"GUESTS_IN_HOUSE";
export type EventPerformanceFactKey=EventRevenueBasis|EventPopulationBasis;
export interface EventActualFact extends HumanAttributed{
  value?:number;
  verification:EventActualVerification;
  source?:string;
  actor?:string;
  recordedAt?:string;
  /** Explicit sales definition; absent historical facts are not silently relabeled as net. */
  revenueSalesBasis?:"NET_FINISHED_ORDER_SALES"|"GROSS_BEFORE_DISCOUNTS";
}
export interface EventSuccessMeasure extends HumanAttributed{
  id:string;
  name:string;
  unit:string;
  metric?:"participants"|"eventRevenue"|"participationRate"|"averageGuestSpend"|"manual";
  target?:number;
  /** Legacy and current manual result. Retained on the canonical event record. */
  actual?:number;
  /** Result explanation. Retained for backwards compatibility with saved events. */
  explanation:string;
  /** Planning-only context defined before the event. */
  successThreshold?:string;
  planningAssumptions?:string;
  /** Definition pinned with the target/Standard version. */
  measurementScope?:EventMeasurementScope;
  numerator?:EventRevenueBasis;
  denominator?:EventPopulationBasis;
  intendedActualSource?:string;
  /** Provenance for a manual target result. */
  actualVerification?:EventActualVerification;
  actualSource?:string;
  actualActor?:string;
  actualRecordedAt?:string;
}
export interface EventDebrief extends HumanAttributed{
  worked:string;
  improve:string;
  surprised:string;
  nextChange:string;
  /** Optional free-text notes for this occurrence; not a closeout requirement. */
  notes?:string;
  /** Human-readable owner retained for backwards compatibility and audit readability. */
  improvementOwner:string;
  /** Stable People identity when the follow-up owner is selected from the roster. */
  improvementOwnerId?:string;
  /** Explicit Activity Standard review signal. It never changes a Standard by itself. */
  standardRevisionNeeded?:boolean;
  /** Optional explanation for the Standard review signal. */
  standardRevision:string;
}
export interface EventPerformance{
  spotsSold?:number;
  participants?:number;
  eventRevenue?:number;
  capacity?:number;
  guestsInHouse?:number;
  ticketPrice?:number;
  commissionAmount?:number;
  recordedAt?:string;
  notes?:string;
  /** Typed occurrence facts; legacy aggregate fields above remain readable. */
  facts?:Partial<Record<EventPerformanceFactKey,EventActualFact>>;
}
export interface EventPlan extends HumanAttributed,BriefGuestAccess{
  /** Planning provenance only; execution/results belong independently to this plan. */
  recreatedFrom?:{eventId:string;eventPlanId:string;title:string;date:string};
  /** Immutable acknowledgement of one planning-only recreation/adoption attempt. */
  recreationReview?:{requestId:string;planningReviewed:true;conflictIds:string[]};
  id:string; eventId:string; status:ToolStatus; intention:string; guestPromise:string;
  dependencies:string[]; contingencies:string[]; contentCapture:string[]; closeConditions:string[]; notes:string;
  /** Property-specific expression; distinct from purpose, guest promise and experience standards. */
  propertyExpression?:string;
  departmentWork?:EventDepartmentWork[];
  experienceStandards?:string[];
  antiStandards?:string[];
  decisionRules?:string[];
  successMeasures?:EventSuccessMeasure[];
  debrief?:EventDebrief;
  performance?:EventPerformance;
  activityStandardId?:string;
  activityStandardVersion?:number;
  /** First persisted instant when a completed occurrence had both Results and Debrief complete. */
  closeoutCompletedAt?:string;
}
export interface ActivityStandardDefinition extends BriefGuestAccess{
  /** Saved calendar brief used as planning source; its object/history is never converted. */
  sourceEvent?:{eventId:string;eventPlanId:string;title:string;date:string};
  activityKey:string;
  title:string;
  start:string;
  end:string;
  location:string;
  owner:string;
  expectedAttendance?:number;
  capacity?:number;
  ticketPrice?:number;
  intention:string;
  guestPromise:string;
  propertyExpression?:string;
  experienceStandards?:string[];
  antiStandards?:string[];
  decisionRules?:string[];
  successMeasures?:EventSuccessMeasure[];
  dependencies:string[];
  contingencies:string[];
  contentCapture:string[];
  closeConditions:string[];
  departmentWork:EventDepartmentWork[];
  notes:string;
}
export type MarketingStage="BRIEF"|"CREATIVE"|"APPROVED"|"SCHEDULED"|"PUBLISHED"|"CAPTURED"|"RESULTS";
export interface MarketingItem extends HumanAttributed{
  id:string; eventId?:string; title:string; owner:string; due:string; channel:string; deliverable:string; stage:MarketingStage;
  operationalPromise?:string; promiseStatus:"NONE"|"PENDING"|"ACCEPTED"|"REJECTED"; status:ToolStatus;
}
export interface ChecklistItemDefinition{
  id:string; task:string; outcome:string; criteria:string[]; evidence:"NONE"|"PHOTO"|"VIDEO"|"FUNCTIONAL_TEST"|"INSPECTION";
  verification:"SELF"|"PEER"|"MANAGER"|"INDEPENDENT"|"SYSTEM"; condition?:string;
}
export interface ChecklistTemplateDefinition extends HumanAttributed{
  id:string; title:string; area:string; version:number; status:ToolStatus; owner:string; items:ChecklistItemDefinition[]; changeNote:string;
}
export interface StandardTemplateDefinition extends HumanAttributed{
  id:string; title:string; area:string; version:number; status:ToolStatus; owner:string; intent:string; criteria:string[];
  evidence:string; verifier:string; frequency:string; failureResponse:string; changeNote:string;
  execution?:ExecutableStandardConfig;
  revenueStrategy?:RevenueStrategyConfig;
  activityDefinition?:ActivityStandardDefinition;
}

export interface TrainingFile { id:string; name:string; size:number; type:string }
export interface TrainingStandard { id:string; version:number; title:string; area:string; intent:string; criteria:string[] }
export interface TrainingModule{
  materials?:TrainingFile[];
  video?:string;
  standard?:TrainingStandard;
  additionalStandards?:TrainingStandard[];
  standardGap?:string;
  question?:string;
  answer?:string;
  id:string; title:string; outcome:string; content:string[]; evidence:string; assessment:string; source:string;
}
export interface TrainingProgram extends HumanAttributed{
  seriesId?:string; version?:number; previousId?:string; publishedAt?:string; changeNote?:string;
  id:string; title:string; audience:string; status:ToolStatus; owner:string; modules:TrainingModule[];
}
export type TrainingProgressStatus="NOT_STARTED"|"IN_PROGRESS"|"COMPLETED"|"OBSERVED"|"CERTIFIED";
export interface TrainingProgress extends HumanAttributed{
  dueDate?:string;
  id:string; personId:string; programId:string; moduleId:string; status:TrainingProgressStatus; completedAt?:string; verifiedBy?:string;
}

export type MessageChannel="WHATSAPP"|"EMAIL"|"CLOUDBEDS";
export interface MessageTemplate{
  id:string; title:string; category:string; language:"EN"|"ES"; channel:MessageChannel; audience:string; trigger:string; body:string; status:ToolStatus; requiresApproval:boolean;
}

export type MaintenanceSeverity="CRITICAL"|"URGENT"|"NORMAL"|"PREVENTIVE";
export type MaintenanceStatus="OPEN"|"DIAGNOSING"|"ASSIGNED"|"SUBMITTED"|"VERIFIED"|"CLOSED";
export interface MaintenanceTicket extends HumanAttributed{
  /** Absent on older tickets and issues reported before triage. */
  repairRoute?:'IN_HOUSE'|'ESCALATE';
  id:string;
  title:string;
  area:string;
  assetId?:string;
  problemClass:string;
  severity:MaintenanceSeverity;
  /** Functional ownership, e.g. Maintenance. Named accountability lives in assignedPerson*. */
  owner:string;
  status:MaintenanceStatus;
  /** Archives the ticket without attesting to repair or inspection. */
  ownerClosure?:{at:string;userId:string;name:string};
  closedAt?:string;
  reportedAt:string;
  due:string;
  detail:string;
  evidence:string[];
  evidenceReceipts?:Record<string,string>;
  verification?:string;
  assignedPersonId?:string;
  assignedPersonName?:string;
  requiredOutcome?:string;
  assignmentDue?:string;
  assignedAt?:string;
  /** Optional operational provenance when Maintenance is created from another House OS obligation. */
  sourceRequirementId?:string;
  sourceWorkId?:string;
  defectImpact?:"BLOCKING"|"NON_BLOCKING";
  discoveredBy?:string;
  /** Optional server-owned, ordered work steps. Completion is not repair verification. */
  workSteps?:import('./maintenance-steps').MaintenanceWorkSteps;
}

export type ReportType="DAILY_HOUSE"|"WEEKLY_HOUSE"|"FINANCIAL"|"BAR"|"NATIONALITY"|"EVENT"|"STAFFING"|"GUEST_CARE"|"MONEY"|"STANDARDS"|"LEARNING";
export interface ExportRecord extends HumanAttributed{
  id:string; reportType:ReportType; period:string; format:string; generatedAt:string; generatedBy:string; dataStatus:string;
}
export interface ToolsState{
  /** Explicit property/Person links, never populated from a displayed name. */
  standingResponsibilityLinks?:import('./staff-identity').StandingResponsibilityLink[];
  /** Server-owned durable storage cleanup intents. */
  staffPhotoJobs?:import('./staff-identity').StaffPhotoJob[];
  scheduleResponsibilityDefinitions?:import("./schedule-responsibility-definitions").ScheduleResponsibilityDefinition[];
  scheduleTemplates?:import("./schedule-templates").ScheduleTemplate[];
  scheduleTemplateWeeks?:import("./schedule-templates").ScheduleTemplateWeek[];
  scheduleStatus:ToolStatus;
  scheduleAssignments:ScheduleAssignment[];
  schedulePublications?:Record<string,SchedulePublication>;
  people:RosterPerson[];
  /** Codes of hard-deleted People remain reserved permanently. */
  retiredUserCodes?:string[];
  /** Server-certified eligibility, not availability. May include assigned codes. */
  recyclableUserCodes?:string[];
  /** Server-owned quarantine; incomplete release takes precedence over certification. */
  pendingUserCodeReleases?:string[];
  calendarEvents:CalendarEvent[];
  activityRecurrenceSeries?:ActivityRecurrenceSeries[];
  eventPlans:EventPlan[];
  marketingItems:MarketingItem[];
  checklists:ChecklistTemplateDefinition[];
  standards:StandardTemplateDefinition[];
  trainingPrograms:TrainingProgram[];
  trainingProgress:TrainingProgress[];
  messageTemplates:MessageTemplate[];
  maintenanceTickets:MaintenanceTicket[];
  exportHistory:ExportRecord[];
}
