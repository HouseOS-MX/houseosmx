import {hasPermission,type AccessProfile,type Permission} from "@/config/access/permissions";
import type {ToolsState,ToolFunction} from "@/domain/tools";

const readPermissions:Permission[]=["SCHEDULE_OWN_VIEW","SCHEDULE_DEPARTMENT_VIEW","SCHEDULE_PROPERTY_VIEW","HOUSE_COVERAGE_VIEW","EVENTS_VIEW","HOUSEKEEPING_VIEW","BAR_VIEW","MAINTENANCE_VIEW","TRAINING_ASSIGNED_VIEW"];
export const canReadOperationalTools=(profile:AccessProfile)=>readPermissions.some(permission=>hasPermission(profile,permission));
export function operationalFunctions(profile:AccessProfile):ToolFunction[]{
 const functions:ToolFunction[]=[];
 if(hasPermission(profile,"FRONT_DESK_VIEW"))functions.push("Front Desk","Night");
 if(hasPermission(profile,"HOUSEKEEPING_VIEW"))functions.push("Cleaning");
 if(hasPermission(profile,"BAR_VIEW"))functions.push("Bar");
 if(hasPermission(profile,"MAINTENANCE_VIEW"))functions.push("Maintenance");
 return functions;
}

/** Explicit read DTO. No private directory, grants, drafts or commercial results
 * can escape through a staff's otherwise valid schedule/operating permission.
 * This projection is never accepted as a replacement Tools document.
 */
export function projectOperationalTools(value:unknown,profile:AccessProfile,personId:string|null):ToolsState{
 const source=(value&&typeof value==="object"&&!Array.isArray(value)?value:{}) as Partial<ToolsState>;
 const functions=operationalFunctions(profile);
 const propertySchedule=hasPermission(profile,"SCHEDULE_PROPERTY_VIEW")||hasPermission(profile,"HOUSE_COVERAGE_VIEW");
 const departmentSchedule=hasPermission(profile,"SCHEDULE_DEPARTMENT_VIEW");
 const scheduleAssignments=(source.scheduleAssignments||[]).filter(row=>row.status==="PUBLISHED"&&(propertySchedule||(departmentSchedule&&functions.includes(row.function))||(hasPermission(profile,"SCHEDULE_OWN_VIEW")&&Boolean(personId)&&row.personId===personId))).map(({id,date,function:fn,position,person,personId,start,end,location,activityId,status})=>({id,date,function:fn,position,person,personId,start,end,location,activityId,status}));
 const visiblePeople=new Set(scheduleAssignments.map(row=>row.personId));if(personId)visiblePeople.add(personId);
 const canSeeEvents=hasPermission(profile,"EVENTS_VIEW")||hasPermission(profile,"HOUSEKEEPING_VIEW");
 const calendarEvents=canSeeEvents?(source.calendarEvents||[]).filter(row=>row.status==="PUBLISHED"&&["EVENT","ACTIVITY","SPECIAL_DATE"].includes(row.type)).map(({id,title,type,date,endDate,start,end,location,owner,status,guestFacing,expectedAttendance,promise,activityStandardId,activityStandardVersion})=>({id,title,type,date,endDate,start,end,location,owner,status,guestFacing,expectedAttendance,promise,activityStandardId,activityStandardVersion})):[];
 const eventIds=new Set(calendarEvents.map(row=>row.id));
 return{
  scheduleStatus:scheduleAssignments.length?"PUBLISHED":"DRAFT",scheduleAssignments,
  schedulePublications:Object.fromEntries(Object.entries(source.schedulePublications||{}).filter(([,row])=>row.status==="PUBLISHED").map(([key,{weekStart,status}])=>[key,{weekStart,status}])),
  people:(source.people||[]).filter(row=>visiblePeople.has(row.id)).map(({id,name,primaryFunction,functions,active})=>({id,name,primaryFunction,functions,active,phone:""})),retiredUserCodes:[],
  calendarEvents,eventPlans:(source.eventPlans||[]).filter(row=>row.status==="PUBLISHED"&&eventIds.has(row.eventId)).map(({id,eventId,status,intention,guestPromise,dependencies,contingencies,closeConditions,departmentWork,activityStandardId,activityStandardVersion})=>({id,eventId,status,intention,guestPromise,dependencies,contingencies,closeConditions,departmentWork,activityStandardId,activityStandardVersion,contentCapture:[],notes:""})),
  marketingItems:[],checklists:(source.checklists||[]).filter(row=>row.status==="PUBLISHED"),standards:(source.standards||[]).filter(row=>row.status==="PUBLISHED"&&!row.revenueStrategy),
  trainingPrograms:hasPermission(profile,"TRAINING_ASSIGNED_VIEW")?(source.trainingPrograms||[]).filter(row=>row.status==="PUBLISHED"):[],
  trainingProgress:hasPermission(profile,"TRAINING_ASSIGNED_VIEW")?(source.trainingProgress||[]).filter(row=>Boolean(personId)&&row.personId===personId):[],
  messageTemplates:[],maintenanceTickets:hasPermission(profile,"MAINTENANCE_VIEW")?(source.maintenanceTickets||[]):[],exportHistory:[],
 };
}
