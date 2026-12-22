import {apapachoOnCall247People} from '@/config/properties/apapacho-on-call';
import {dayInMexico} from './owner-interventions';
import {shiftServiceDate} from './reporting-period';

export const managers=apapachoOnCall247People;
export const opsOwner={personId:'ops-owner',name:'Mario'} as const;
// OPS participation does not grant 24/7 on-call status or summary access.
export const opsJuliette={personId:'person-jules',name:'Juliette'} as const;
export const opsPeople=[...managers,opsOwner,opsJuliette];
export type Manager=typeof opsPeople[number];
export const choices=['Good','Needs attention','Not applicable'] as const;
export type Check={label:string;status:typeof choices[number]|'';note:string;action:string;owner:string;due:string;fixed:boolean;photo?:string;resolution?:{note:string;at:string;by:string}};
export type Visit={id:string;userId:string;personId:string;start:string;end?:string;endUserId?:string;checks:Check[];notes:string;corrected:string};
export type Log={version:1;personId:string;visits:Visit[]};
export type Personal={manager:string;revision:number;visits:Visit[];tasks:never[];today:string};
export const nameOf=(id:string)=>opsPeople.find(m=>m.personId===id)?.name||'Unknown';
export const totalMinutes=(v:Pick<Visit,'start'|'end'>)=>v.end?Math.floor((Date.parse(v.end)-Date.parse(v.start))/60000):0;
export const duration=(minutes:number)=>Math.floor(minutes/60)+'h '+String(minutes%60).padStart(2,'0')+'m';
export const weekStart=(day:string)=>shiftServiceDate(day,-((new Date(day).getUTCDay()+6)%7));
export function weekStats(visits:Visit[],start:string){
 const end=shiftServiceDate(start,7);
 return opsPeople.map(m=>{
  const rows=visits.filter(v=>v.personId===m.personId&&dayInMexico(new Date(v.start))>=start&&dayInMexico(new Date(v.start))<end);
  return {...m,rows,minutes:rows.reduce((n,v)=>n+totalMinutes(v),0)};
 });
}
export function identifyManager(people:{id:string;active:boolean;authUserId?:string}[],userId:string,role='General Manager'){
 const matches=people.filter(p=>p.active===true&&p.authUserId===userId);
 if(!userId||matches.length!==1||people.filter(p=>p.active===true&&p.id===matches[0].id).length!==1)return;
 if(role==='Owner')return matches[0].id===opsJuliette.personId?opsJuliette:undefined;
 if(role==='General Manager')return managers.find(m=>m.personId===matches[0].id);
}
export function personal(logs:Log[],manager:Manager,userId:string,revision:number,now:Date):Personal{
 const visits=logs.find(l=>l.personId===manager.personId)!.visits.filter(v=>v.userId===userId);
 // Older open tabs expect an array. No assignments are sent or accepted.
 return {manager:manager.personId,revision,visits,tasks:[],today:dayInMexico(now)};
}

export class VisitError extends Error{}
function field(input:unknown,max=1200){
 if(typeof input!=='string'||input.length>max||input.includes('\0'))throw new VisitError('Check the length of your notes.');
 return input.trim();
}
export function updateVisit(log:Log,manager:Manager,userId:string,body:Record<string,unknown>,now:Date):Log{
 const at=now.toISOString(),mine=manager.personId===log.personId;
 const active=log.visits.find(v=>!v.end);
 // Reject stale assignment submissions instead of reporting a successful handoff.
 if(body.kind==='resolve'||body.action||body.due||body.owner||body.from||
    (body.checks!==undefined&&(!Array.isArray(body.checks)||body.checks.some(c=>c?.action||c?.due||c?.status==='Needs attention')))){
  throw new VisitError('OPS saves field notes only. Open a ticket in the appropriate area and refresh OPS.');
 }
 if(body.kind==='start'&&mine&&!active){
  // Keep the existing photo slot format for active and historical visits.
  const checks:Check[]=[{label:'Visit photo',status:'',note:'',action:'',due:'',owner:'',fixed:false}];
  const visit={id:crypto.randomUUID(),userId,personId:log.personId,start:at,checks,
   notes:field(body.notes??'',3000),corrected:field(body.corrected??'',2000)};
  return {...log,visits:[visit,...log.visits]};
 }
 if(!mine||!active||active.id!==body.visit||active.userId!==userId||!(body.kind==='save'||body.kind==='finish'))
  throw new VisitError('Refresh to check your active visit.');
 const finish=body.kind==='finish';
 if(finish&&at<active.start)throw new VisitError('Check-in time is in the future.');
 const next={...active,notes:field(body.notes,3000),corrected:field(body.corrected,2000),...(finish?{end:at,endUserId:userId}:{})};
 return {...log,visits:log.visits.map(v=>v===active?next:v)};
}
