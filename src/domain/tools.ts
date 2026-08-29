export type ToolStatus="DRAFT"|"IN_REVIEW"|"PUBLISHED"|"ARCHIVED";
export type ToolFunction="Front Desk"|"Cleaning"|"Bar"|"Maintenance"|"Management"|"Activities"|"Night";

export interface RosterPerson{
  id:string;
  name:string;
  primaryFunction:ToolFunction;
  functions:ToolFunction[];
  phone:string;
  photo?:string;
  email?:string;
  availability?:string;
  notes?:string;
  active:boolean;
}

export interface ScheduleAssignment{
  id:string; date:string; function:ToolFunction; position:string; person:string; personId?:string; start:string; end:string; location:string; activityId?:string; notes?:string; status:ToolStatus;
}
export interface CalendarEvent{
  id:string; title:string; type:"ACTIVITY"|"EVENT"|"DEADLINE"|"MAINTENANCE"|"MARKETING"|"OPERATING";
  date:string; start:string; end:string; location:string; owner:string; status:ToolStatus; guestFacing:boolean; expectedAttendance?:number; promise?:string;
}
export interface EventPlan{
  id:string; eventId:string; status:ToolStatus; intention:string; guestPromise:string;
  dependencies:string[]; contingencies:string[]; contentCapture:string[]; closeConditions:string[]; notes:string;
}
export type MarketingStage="BRIEF"|"CREATIVE"|"APPROVED"|"SCHEDULED"|"PUBLISHED"|"CAPTURED"|"RESULTS";
export interface MarketingItem{
  id:string; eventId?:string; title:string; owner:string; due:string; channel:string; deliverable:string; stage:MarketingStage;
  operationalPromise?:string; promiseStatus:"NONE"|"PENDING"|"ACCEPTED"|"REJECTED"; status:ToolStatus;
}
export interface ChecklistItemDefinition{
  id:string; task:string; outcome:string; criteria:string[]; evidence:"NONE"|"PHOTO"|"VIDEO"|"FUNCTIONAL_TEST"|"INSPECTION";
  verification:"SELF"|"PEER"|"MANAGER"|"INDEPENDENT"|"SYSTEM"; condition?:string;
}
export interface ChecklistTemplateDefinition{
  id:string; title:string; area:string; version:number; status:ToolStatus; owner:string; items:ChecklistItemDefinition[]; changeNote:string;
}
export interface StandardTemplateDefinition{
  id:string; title:string; area:string; version:number; status:ToolStatus; owner:string; intent:string; criteria:string[];
  evidence:string; verifier:string; frequency:string; failureResponse:string; changeNote:string;
}
export type ReportType="DAILY_HOUSE"|"WEEKLY_HOUSE"|"EVENT"|"STAFFING"|"GUEST_CARE"|"MONEY"|"STANDARDS"|"LEARNING";
export interface ExportRecord{
  id:string; reportType:ReportType; period:string; format:string; generatedAt:string; generatedBy:string; dataStatus:string;
}
export interface ToolsState{
  scheduleStatus:ToolStatus;
  scheduleAssignments:ScheduleAssignment[];
  people:RosterPerson[];
  calendarEvents:CalendarEvent[];
  eventPlans:EventPlan[];
  marketingItems:MarketingItem[];
  checklists:ChecklistTemplateDefinition[];
  standards:StandardTemplateDefinition[];
  exportHistory:ExportRecord[];
}
