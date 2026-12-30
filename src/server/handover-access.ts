import {hasPermission,hasPropertyAccess,type AccessProfile,type Permission} from '@/config/access/permissions';
import {employeeLevel,identifyViewer,mayReadEmployee} from './employee-access';
import {employeeScope,needsManager} from '@/domain/employees';
import {HANDOVER_PROPERTY,personalHandoverAccess} from '@/domain/handover-context';
import type {WorkItem,WorkPerson} from '@/domain/handover-work';
import {coverageClock} from '@/domain/house-coverage';
import {explicitPersonForAuthUser} from '@/domain/person-auth-binding';
import {requirementTimestamp} from '@/domain/requirement-timestamp';
import {scheduleActiveAt,scheduleInterval,weekStartForDate} from '@/domain/schedule-roster';
import type {RosterPerson,ScheduleAssignment,ToolFunction,ToolsState} from '@/domain/tools';
import {listUserAccessAssignments,type UserAccessAssignment} from './access-assignments';
import {accessWithRoster} from './access-control';
import {listAllUsers,readSharedDocumentFields,type StoredUser} from './house-store';

type EventRecipients=Map<string,{userId:string;deskOnly:boolean}>;
type HandoverAccess={
 eventRecipients?:EventRecipients;
 missingManagers?:number;
 personId:string|null;
 people:WorkPerson[];
 team:WorkPerson[];
 eligible:Set<string>;
 onDuty:(item:WorkItem)=>boolean;
 issues:string[];
};

function linkedStaff(people:RosterPerson[],user:StoredUser){
 if(!user.active||!user.id||!user.userCode||user.role==='Volunteer')return null;
 const person=explicitPersonForAuthUser(people,user.id,user.userCode);
 return person?.staffType==='VOLUNTEER'?null:person;
}

function checkRoster(people:RosterPerson[]|undefined):asserts people is RosterPerson[]{
 if(!Array.isArray(people)||people.some(p=>!p?.id)||new Set(people.map(p=>p.id)).size!==people.length)
  throw Error('A unique staff roster is required for Handover.');
}

/** No per-recipient reads. Bind the eligible person to the exact login evaluated in this snapshot. */
export function handoverRecipients(people:RosterPerson[]|undefined,users:StoredUser[],assignments:Record<string,UserAccessAssignment>,events?:EventRecipients){
 checkRoster(people);
 const recipients=new Map<string,string>();
 for(const user of users){
  const person=linkedStaff(people,user);
  if(!person)continue;
  const profile=accessWithRoster(user,assignments[user.id]??null,people);
  if(!profile||!personalHandoverAccess(profile))continue;
  recipients.set(person.id,user.id);
  if(hasPermission(profile,'EVENTS_VIEW'))events?.set(person.id,{userId:user.id,deskOnly:!!profile.frontDeskOnly});
 }
 return recipients;
}

type ReportEntry={id:string;fields:{reportsTo:string}};
/** Employee records stay here. Consume only the last saved reporting link for each active Person. */
function directReports(directory:unknown,people:WorkPerson[],actor:string,issues:string[]){
 const data=directory as {version?:number;entries?:ReportEntry[]}|null;
 if(data?.version!==1||!Array.isArray(data.entries)||data.entries.some(e=>!e?.id||typeof e.fields?.reportsTo!=='string')){
  issues.push('Reporting lines unavailable. Check People before relying on My team.');
  return [];
 }
 const managers=new Map(data.entries.map(e=>[e.id,e.fields.reportsTo]));
 // A cycle touching the viewer makes the reporting boundary ambiguous.
 const seen=new Set<string>();
 for(let id:string|undefined=actor;id;id=managers.get(id)){
  if(seen.has(id)){
   issues.push('Reporting loop detected. Review Reports to in People.');
   return [];
  }
  seen.add(id);
 }
 return people.filter(p=>p.id!==actor&&managers.get(p.id)===actor);
}

const departmentPermission:Record<ToolFunction,Permission>={
 'Front Desk':'FRONT_DESK_VIEW',Night:'FRONT_DESK_VIEW',Bar:'BAR_VIEW',Cleaning:'HOUSEKEEPING_VIEW',
 Maintenance:'MAINTENANCE_VIEW',Activities:'EVENTS_VIEW',Management:'HOUSE_MANAGER_DAILY'
};
function shiftDepartment(row:ScheduleAssignment){
 if(row.function==='Night'&&/^(night reception|reception|front desk|night front desk)$/i.test(row.position.split('·')[0].trim()))return 'Front Desk';
 return row.function;
}
const departmentAliases=new Map([
 ['reception','front desk'],['night reception','front desk'],['front desk lead','front desk'],
 ['housekeeping','cleaning'],['cleaning lead','cleaning'],['night guard','night'],['night staff','night']
]);
function departmentKey(department:string){
 const key=department.trim().toLowerCase().replace(/[_-]+/g,' ');
 return departmentAliases.get(key)??key;
}

// The event adapter supplies CDMX day/clock values. Compare wall minutes
// directly. Only a source override with an explicit UTC offset is an instant.
function dueBeforeEnd(value:string,wallEnd:string,endTime:number){
 const local=/^(\d{4}-\d{2}-\d{2})(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)?$/.exec(value);
 const date=local?.[1]??value.slice(0,10);
 const day=Date.parse(date+'T00:00Z');
 if(!Number.isFinite(day)||new Date(day).toISOString().slice(0,10)!==date)return false;
 if(local)return (value.length===10?date+'T00:00':value.slice(0,16))<wallEnd;
 if(!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value))return false;
 return Date.parse(value)<endTime;
}

function dutyScope(state:Partial<ToolsState>,profile:AccessProfile,actor:string,issues:string[]){
 const clock=coverageClock();
 const active=(shift:ScheduleAssignment)=>{
  if(shift.personId!==actor||shift.status!=='PUBLISHED')return false;
  const week=weekStartForDate(shift.date),publication=state.schedulePublications?.[week];
  return (!publication||publication.weekStart===week&&publication.status==='PUBLISHED')
   &&scheduleActiveAt(shift,clock.date,clock.minute)&&hasPermission(profile,departmentPermission[shiftDepartment(shift)]);
 };
 const shifts=Array.isArray(state.scheduleAssignments)?state.scheduleAssignments.filter(active).map(row=>{
  const wallEnd=new Date(scheduleInterval(row)!.end*60000).toISOString().slice(0,16);
  const house=row.function==='Management'&&/^(house responsible|responsible for house|house manager|manager on duty|duty manager)$/i.test(row.position.trim());
  return {house,wallEnd,endTime:Date.parse(requirementTimestamp(wallEnd)),department:departmentKey(shiftDepartment(row)),
   activityId:row.activityId?encodeURIComponent(row.activityId):null};
 }):[];
 if(!Array.isArray(state.scheduleAssignments))issues.push('Published shifts unavailable. Duty coverage may be incomplete.');
 const eventIds=new Set<string>();
 if(hasPermission(profile,'EVENTS_VIEW')){
  if(!Array.isArray(state.calendarEvents))issues.push('Event lead coverage unavailable.');
  else for(const event of state.calendarEvents){
   if(event.eventLeadPersonId===actor&&['EVENT','ACTIVITY'].includes(event.type)&&event.status==='PUBLISHED'
    &&!event.recurrenceArchived&&!event.briefArchive&&scheduleActiveAt(event,clock.date,clock.minute))
    eventIds.add(encodeURIComponent(event.id));
  }
 }
 return (item:WorkItem)=>{
  if(item.sensitive||item.source==='Training'||!item.permission||!hasPermission(profile,item.permission))return false;
  const department=departmentKey(item.department);
  if(profile.frontDeskOnly&&department!=='front desk')return false;
  const occurrence=item.source==='Event'?/^event:([^:]+):/.exec(item.id)?.[1]:undefined;
  if(occurrence&&item.leadId===actor&&eventIds.has(occurrence))return true;
  return shifts.some(shift=>{
   if(!shift.house&&department!==shift.department)return false;
   // Future event preparation belongs to the shift covering its deadline. Keep overdue work visible.
   if(item.source==='Event'){
    if(!item.due||!occurrence||shift.activityId&&shift.activityId!==occurrence)return false;
    return dueBeforeEnd(item.due,shift.wallEnd,shift.endTime);
   }
   return true;
  });
 };
}

export async function readHandoverAccess(user:StoredUser,profile:AccessProfile):Promise<HandoverAccess>{
 if(!user.active||!hasPropertyAccess(profile,HANDOVER_PROPERTY))throw Error('Handover property access required.');
 const [roster,directory,users,assignments]=await Promise.all([
  readSharedDocumentFields('tools',['people','scheduleAssignments','schedulePublications','calendarEvents']),
  readSharedDocumentFields(employeeScope,['version','entries']).catch(()=>null),
  listAllUsers().catch(()=>null),listUserAccessAssignments().catch(()=>null)
 ]);
 const state=roster?.state as Partial<ToolsState>|undefined;
 if(!state)throw Error('Staff roster unavailable.');
 checkRoster(state.people);
 const issues:string[]=[];
 const personId=linkedStaff(state.people,user)?.id??null;
 const people=state.people.filter(p=>p.active&&p.staffType!=='VOLUNTEER')
  .map(({id,name})=>({id,name})).sort((a,b)=>a.name.localeCompare(b.name));
 const team=personId?directReports(directory?.state,people,personId,issues):[];
 const eventRecipients:EventRecipients=new Map();
 const eligible=users&&assignments?new Set(handoverRecipients(state.people,users,assignments,eventRecipients).keys()):new Set<string>();
 // Count only profiles the current editor is entitled to review in People.
 // A missing reporting line must never expand a manager's team.
 let missingManagers:number|undefined;
 const daily=hasPermission(profile,'HOUSE_MANAGER_DAILY');
 const viewer=(daily||hasPermission(profile,'HOUSE_OVERVIEW_VIEW'))&&identifyViewer(state.people,user,daily);
 if(viewer&&viewer.canSetReportsTo&&personId&&!issues.length){
  const entries=(directory!.state as {entries:ReportEntry[]}).entries;
  const latest=new Map(entries.map(e=>[e.id,e]));
  const managers=state.people.filter(p=>p.active&&p.staffType!=='VOLUNTEER'&&employeeLevel(p)!=='Employee')
   .map(p=>({id:p.id,name:p.name,level:employeeLevel(p)}));
  missingManagers=state.people.filter(p=>mayReadEmployee(viewer,p,latest.get(p.id))&&
   needsManager({...p,level:employeeLevel(p),reportsTo:latest.get(p.id)?.fields.reportsTo||''},{canSetReportsTo:true,managers})).length;
 }
 if(!users||!assignments)issues.push('Recipient access unavailable. Transfers require confirmed login access.');
 const onDuty=personId&&personalHandoverAccess(profile)?dutyScope(state,profile,personId,issues):()=>false;
 return {personId,people,team,eligible,eventRecipients,missingManagers,onDuty,issues};
}
