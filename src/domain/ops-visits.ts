import {apapachoOnCall247People} from '@/config/properties/apapacho-on-call';
import {dayInMexico} from './owner-interventions';
import {shiftServiceDate} from './reporting-period';

const lists={
 Deanna:{role:'Overall oversight',items:[
 'Walk the arrival route. Is the welcome consistent with what guests were promised?',
 'Check staffing, handovers and support for the busiest part of the day.',
 'Inspect a room, a bathroom and the main social spaces for presentation.',
 'Check unresolved guest concerns and whether the guest received a response.',
 'Confirm today’s event, Bar readiness and coordination between departments.',
 'Review overdue commitments and agree who will unblock each one.']},
 Michael:{role:'Front Desk',items:[
 'Observe the welcome, check-in wait and how staff introduce the house.',
 'Check arrivals, room readiness and outstanding departures against Cloudbeds.',
 'Check guest details, including date of birth and country, for missing information.',
 'Listen for an accurate invitation to today’s activity and Bar offers.',
 'Review unresolved guest issues, payment exceptions and recovery promises.',
 'Check the next shift’s coverage and confirm that handovers have an owner.']},
 Jorge:{role:'Bar',items:[
 'Inspect the bar, terrace, glassware and stations against the opening checklist.',
 'Check stock, ice, refrigeration and replenishment for expected demand.',
 'Verify payment terminals, drawer handover and the last close reconciliation.',
 'Check that the Drink Counter is in use while service is active.',
 'Confirm the event brief, promotion, soundcheck, peak coverage and last call.',
 'Observe service, guest engagement, noise and the plan for a safe close.']},
 Valentin:{role:'Facilities and operations',items:[
 'Walk the entrances, stairs and exit routes. Check lighting and obstructions.',
 'Inspect rooms and shared bathrooms for leaks, hot water and working fixtures.',
 'Check Wi-Fi, access systems and reported equipment faults.',
 'Inspect terrace furniture, power connections and visible damage.',
 'Review outstanding repairs with maintenance. Verify completed fixes on site.',
 'Check supplies, contractor work and who owns any repeat faults.']}
};
export const managers=apapachoOnCall247People.map(person=>({...person,...lists[person.name]}));
export type Manager=typeof managers[number];
export const choices=['Good','Needs attention','Not applicable'] as const;
export type Check={label:string;status:typeof choices[number]|'';note:string;action:string;owner:string;due:string;fixed:boolean;photo?:string;resolution?:{note:string;at:string;by:string}};
export type Visit={id:string;userId:string;personId:string;start:string;end?:string;checks:Check[];notes:string;corrected:string};
export type Log={version:1;personId:string;visits:Visit[]};
export type Task={visit:string;index:number;from:string;label:string;action:string;due:string;owner:string};
export type Personal={manager:string;revision:number;visits:Visit[];tasks:Task[];today:string};
export const nameOf=(id:string)=>managers.find(m=>m.personId===id)?.name||'Unknown';
export const openIssue=(c:Check)=>c.status==='Needs attention'&&!c.fixed&&!c.resolution;
export const totalMinutes=(v:Visit)=>v.end?Math.floor((Date.parse(v.end)-Date.parse(v.start))/60000):0;
export const duration=(minutes:number)=>Math.floor(minutes/60)+'h '+String(minutes%60).padStart(2,'0')+'m';
export const weekStart=(day:string)=>shiftServiceDate(day,-((new Date(day).getUTCDay()+6)%7));
export function weekStats(visits:Visit[],start:string){
 const end=shiftServiceDate(start,7);
 return managers.map(m=>{
  const rows=visits.filter(v=>v.personId===m.personId&&dayInMexico(new Date(v.start))>=start&&dayInMexico(new Date(v.start))<end);
  const items=rows.flatMap(v=>v.checks).filter(c=>c.status==='Needs attention');
  return {...m,rows,minutes:rows.reduce((n,v)=>n+totalMinutes(v),0),issues:items.length,resolved:items.filter(c=>!openIssue(c)).length};
 });
}
export function identifyManager(people:{id:string;active:boolean;authUserId?:string}[],userId:string){
 const matches=people.filter(p=>p.active===true&&p.authUserId===userId);
 return matches.length===1?managers.find(m=>m.personId===matches[0].id):undefined;
}
export function personal(logs:Log[],manager:Manager,userId:string,revision:number,now:Date):Personal{
 const visits=logs.find(l=>l.personId===manager.personId)!.visits.filter(v=>v.userId===userId);
 const tasks=logs.flatMap(l=>l.visits.flatMap(v=>v.end?v.checks.flatMap((c,index)=>openIssue(c)&&c.owner===manager.personId?
  [{visit:v.id,index,from:v.personId,label:c.label,action:c.action,due:c.due,owner:c.owner}]:[]):[]));
 return {manager:manager.personId,revision,visits,tasks:tasks.sort((a,b)=>a.due.localeCompare(b.due)),today:dayInMexico(now)};
}

export class VisitError extends Error{}
function field(input:unknown,max=1200){
 if(typeof input!=='string'||input.length>max||input.includes('\0'))throw new VisitError('Check the length of your notes.');
 return input.trim();
}
function validDate(value:string){
 return /^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
}
export function updateVisit(log:Log,manager:Manager,userId:string,body:Record<string,unknown>,now:Date):Log{
 const at=now.toISOString(),mine=manager.personId===log.personId;
 const active=log.visits.find(v=>!v.end);
 if(body.kind==='start'&&mine&&!active){
  const checks=manager.items.map(label=>({label,status:'' as const,note:'',action:'',due:'',owner:manager.personId,fixed:false}));
  return {...log,visits:[{id:crypto.randomUUID(),userId,personId:log.personId,start:at,checks,notes:'',corrected:''},...log.visits]};
 }
 const visit=log.visits.find(v=>v.id===body.visit);
 if(!visit)throw new VisitError('Refresh to check the latest visit.');
 const replace=(next:Visit)=>({...log,visits:log.visits.map(v=>v===visit?next:v)});
 if(body.kind==='resolve'&&visit.end){
  const index=body.index;
  const item=typeof index==='number'&&Number.isInteger(index)?visit.checks[index]:null;
  if(!item||!openIssue(item)||item.owner!==manager.personId)throw new VisitError('This follow-up is unavailable. Refresh to check.');
  const note=field(body.note);
  if(!note)throw new VisitError('Record how the issue was resolved.');
  return replace({...visit,checks:visit.checks.map(c=>c===item?{...c,resolution:{note,at,by:manager.personId}}:c)});
 }
 if(!mine||visit!==active||visit.userId!==userId||!['save','finish'].includes(String(body.kind)))throw new VisitError('Refresh to check your active visit.');
 const rows=body.checks,finish=body.kind==='finish';
 if(!Array.isArray(rows)||rows.length!==visit.checks.length)throw new VisitError('Check each walkthrough item.');
 const checks=visit.checks.map((old,index):Check=>{
  const c=rows[index];
  if(!c||typeof c!=='object'||c.label!==old.label||!(c.status===''||choices.includes(c.status)))throw new VisitError('Invalid checklist response.');
  if(finish&&!c.status)throw new VisitError('Choose a status for each item before checking out.');
  const attention=c.status==='Needs attention',fixed=attention&&c.fixed===true;
  const note=field(c.note),action=attention?field(c.action):'',due=attention&&!fixed?field(c.due,10):'';
  const owner=attention&&!fixed?c.owner:manager.personId;
  if(!managers.some(m=>m.personId===owner)||due&&!validDate(due))throw new VisitError('Choose a valid owner and date.');
  if(finish&&attention&&(!action||!fixed&&!due))throw new VisitError('Item '+(index+1)+' needs a correction or a next action and due date.');
  return {...old,status:c.status,note,action,due,owner,fixed};
 });
 if(finish&&at<visit.start)throw new VisitError('Check-in time is in the future.');
 return replace({...visit,checks,notes:field(body.notes,3000),corrected:field(body.corrected,2000),...(finish?{end:at}:{})});
}
