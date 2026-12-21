import {operatingDateFor} from './operating-day';
import {managers,type Log,type Manager,VisitError} from './ops-visits';

// These are coordination checks. The department-specific visit stays with its author.
export const dailyGroups=[
 {title:'Priorities and coverage',items:[
  {id:'handover',label:'Review the last handover and agree on today’s priorities.'},
  {id:'coverage',label:'Confirm cover for busy periods, breaks and any absences.'}]},
 {title:'House and guests',items:[
  {id:'arrivals',label:'Check room readiness for arrivals and agree who will handle any delays.'},
  {id:'concerns',label:'Confirm who is following up on guest concerns and urgent repairs.'}]},
 {title:'Evening and handover',items:[
  {id:'event',label:'Confirm Front Desk and Bar have the same plan for tonight’s activity.'},
  {id:'next',label:'Hand over unfinished work with a responsible person and a due time.'}]}
];
export const dailyItems=dailyGroups.flatMap(g=>g.items);
type Change={item:string;done:boolean;by:string;at:string;userId:string};
export type DailyLog={version:1;date:string;changes:Change[]};
export type DailyView={date:string;today:string;marks:Record<string,string>;team:{id:string;count:number;total:number}[]};
export const dailyScope=(property:string,date:string)=>'ops-day-v1:'+property+':'+date;
export function isDay(value:string){
 return /^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
}
export function dailyMarks(log:DailyLog){
 const marks:Record<string,string>={};
 for(const c of log.changes){
  if(!dailyItems.some(i=>i.id===c.item)||typeof c.done!=='boolean'||!managers.some(m=>m.personId===c.by))throw Error('Invalid saved check');
  if(c.done)marks[c.item]=c.by;else delete marks[c.item];
 }
 return marks;
}
export function markDaily(log:DailyLog,manager:Manager,userId:string,body:Record<string,unknown>,now:Date):DailyLog{
 const {item,done}=body;
 if(log.date!==operatingDateFor(now)||body.date!==log.date)throw new VisitError('The operating day changed. Open today’s checklist.');
 if(typeof item!=='string'||!dailyItems.some(i=>i.id===item)||typeof done!=='boolean')throw new VisitError('Unknown daily check.');
 const by=manager.personId,current=dailyMarks(log)[item];
 if(done?!!current:current!==by)throw new VisitError('This check has changed. Refresh the checklist.');
 return {...log,changes:[...log.changes,{item,done,by,userId,at:now.toISOString()}]};
}
export function dailyView(log:DailyLog,logs:Log[],now:Date):DailyView{
 const team=managers.map(({personId:id,items})=>{
  const visits=logs.find(row=>row.personId===id)!.visits.filter(v=>operatingDateFor(new Date(v.start))===log.date);
  const checks=visits.flatMap(v=>v.checks);
  const count=checks.filter(c=>c.status&&(c.status!=='Needs attention'||c.action.trim()&&(c.fixed||c.due))).length;
  return {id,count,total:visits.length?checks.length:items.length};
 });
 return {today:operatingDateFor(now),date:log.date,marks:dailyMarks(log),team};
}
