import type {CalendarEvent,EventPlan,ToolsState} from './tools';
import {eventRoleMatch,type EventRoleSchedule} from './event-role-schedule';
import {weekStartForDate,scheduleInterval} from './schedule-roster';
import {hasParticipationBasis} from './event-execution-plan';
import {briefReviewRules} from './brief-review-rules';
import {hasSecurityPlan,mentionsVisitors} from './brief-guest-access';
import type {ReviewIssue} from './brief-review-types';

type Roster=Pick<ToolsState,'people'|'scheduleAssignments'|'schedulePublications'>;
const clean=(s?:string)=>s?.trim().toLowerCase().replace(/\s+/g,' ')||'';
function publishedCoverage(roster:Roster){
 const shifts=new Map<string,Array<{start:number;end:number}>>();
 for(const row of roster.scheduleAssignments){
  if(row.status!=='PUBLISHED'||!row.personId)continue;
  const span=scheduleInterval(row);
  if(!span)continue;
  const week=weekStartForDate(row.date),pub=roster.schedulePublications?.[week];
  if(pub&&(pub.weekStart!==week||pub.status!=='PUBLISHED'))continue;
  if(!shifts.has(row.personId))shifts.set(row.personId,[]);
  shifts.get(row.personId)!.push(span);
 }
 return (id:string,when:string)=>{
  const at=Date.parse(when+':00Z')/60000;
  return shifts.get(id)?.some(s=>at>=s.start&&at<s.end)??false;
 };
}

/** A read-only view over the current draft. No findings mutate plans or confer authority. */
export function briefReadiness(plan:EventPlan,event?:CalendarEvent,schedule?:EventRoleSchedule,roster?:Roster):ReviewIssue[]{
 const issues:ReviewIssue[]=[];
 const add=(issue:ReviewIssue)=>issues.push(issue);
 const rows=(plan.departmentWork??[]).filter(row=>row.executionRequired!==false);
 if(!plan.guestPromise?.trim())add({key:'guest-promise',severity:'critical',message:'Describe what guests can expect.',target:'promise'});
 if(!rows.length)add({key:'actions',severity:'critical',message:'Add the first action and assign its owner.',target:'add'});
 if(!plan.guestAccess){
  const outside=mentionsVisitors(plan)||mentionsVisitors({guestPromise:event?.promise});
  add({key:'audience',severity:outside?'critical':'warning',target:'audience',message:outside?'The brief mentions public entry. Confirm guest access and plan Security for outside guests.':'Confirm who can attend. Outside guests require a Security plan.'});
 }
 if(plan.guestAccess==='OUTSIDE'&&!hasSecurityPlan(plan.securityPlan))add({key:'security',severity:'critical',target:'security',message:'Add the Security plan for outside guests before publishing.'});
 for(const m of plan.successMeasures??[]){
  if(m.metric==='participationRate'&&!hasParticipationBasis(m))add({key:'measure-'+m.id,target:'measure',rowId:m.id,severity:'critical',
   message:(m.name||'Attendance')+' needs the guests in house calculation for comparable results.'});
 }
 issues.push(...briefReviewRules(event,plan));
 const canCheck=!!(event&&schedule&&roster&&Array.isArray(roster.people)&&Array.isArray(roster.scheduleAssignments));
 const covers=canCheck?publishedCoverage(roster):undefined;
 if(event&&!canCheck)add({key:'no-roster',target:'plan',severity:'warning',message:'Full published schedule unavailable. Verify staffing before relying on these owners.'});
 const lead=eventRoleMatch(schedule,'Event Lead');
 const leadId=event?.eventLeadPersonId;
 if(canCheck&&event.type!=='SPECIAL_DATE'&&lead?.state!=='assigned'){
  add({key:'lead',target:'lead',severity:'warning',message:lead?.state==='ambiguous'?'Several leads match this event. Confirm one lead.':'Confirm the Event Lead. No single lead could be verified.'});
 }
 for(const row of rows){
  const label='“'+(row.task.trim().slice(0,55)||row.department)+'”';
  if(!row.task.trim())add({key:'empty-'+row.id,rowId:row.id,target:'task',severity:'critical',message:row.department+' has an empty action. Describe the outcome.'});
  if(!row.owner?.trim())add({key:'owner-'+row.id,rowId:row.id,target:'owner',severity:'critical',message:'Assign an owner for '+label+'.'});
  if(!row.scheduledAt&&!row.daysBefore&&event)add({key:'missing-time-'+row.id,rowId:row.id,target:'timing',severity:'warning',message:'Set a deadline for '+label+'.'});
  if(!canCheck||!covers)continue;
  for(const field of ['owner','workstreamOwner'] as const){
   const raw=row[field]?.trim();
   if(!raw||(field==='workstreamOwner'&&clean(raw)===clean(row.owner)))continue;
   const role=eventRoleMatch(schedule,raw,row.id);
   let message='';
   const when=row.scheduledAt;
   if(role&&role.state!=='assigned'){
    if(role.role==='Event Lead'&&event.type!=='SPECIAL_DATE')continue;
    message=role.state==='ambiguous'?raw+' has multiple matches. Choose a person':role.state==='unavailable'?raw+' coverage is unconfirmed':'No published '+raw+' coverage';
   }else if(!role||role.role==='Event Lead'){
    const people=roster.people.filter(p=>p.active&&(role&&leadId?p.id===leadId:clean(p.name)===clean(role?.name||raw)));
    if(people.length!==1)message='Verify '+raw+' manually. No unique roster match';
    else if(when&&!covers(people[0].id,when))message=people[0].name+' has no matching published shift';
   }
   if(message)add({key:field+'-shift-'+row.id,rowId:row.id,target:field,severity:'warning',message:message+(when?' at '+when.replace('T',' '):'')+' · '+label});
  }
 }
 return issues.sort((a,b)=>Number(a.severity!=='critical')-Number(b.severity!=='critical'));
}
