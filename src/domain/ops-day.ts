import {operatingDateFor} from './operating-day';
import {opsPeople,type Manager,VisitError} from './ops-visits';

export type Group={title:string;items:{id:string;label:string}[]};
const legacy=[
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

const previousGroups:Group[]=[
 {title:'Property condition',items:[
  {id:'route',label:'Walk the entrance, stairs and exits. Check lighting and clear obstructions.'},
  {id:'spaces',label:'Check cleanliness and presentation in the lobby, common areas and terrace.'}]},
 {title:'Reception and guest experience',items:[
  {id:'welcome',label:'Observe the welcome, check-in wait and how guests hear about today’s activities.'},
  {id:'guests',label:'Check departures, payments and missing guest information against Cloudbeds.'}]},
 {title:'Rooms and maintenance',items:[legacy[1].items[0],
  {id:'fixtures',label:'Inspect rooms and bathrooms. Check hot water, leaks and completed repairs.'}]},
 {title:'Bar and activities',items:[legacy[2].items[0],
  {id:'bar',label:'Check Bar setup, stock, payment terminals and Drink Counter use during service.'}]},
 {title:'Staff and operational standards',items:legacy[0].items},
 {title:'Outstanding issues and follow-ups',items:[legacy[1].items[1],legacy[2].items[1]]}
];
export const dailyGroups:Group[]=[
 ...previousGroups.slice(0,4),
 {title:'Staff and operational standards',items:[
  {id:'priorities',label:'Check that the team knows today’s priorities.'},legacy[0].items[1]]}
];
type Change={item:string;done:boolean;by:string;at:string;userId:string;label?:string};
export type DailyLog={version:1;date:string;changes:Change[]};
export type Edition={date:string;at:string;by:string;userId:string;groups:Group[]};
export type DailyView={date:string;today:string;marks:Record<string,string>;groups:Group[];edition:number;
 edited?:{by:string;at:string};retired:{by:string;label:string}[]};
export const templateScope=(property:string)=>'ops-checklist-v1:'+property;
export const dailyScope=(property:string,date:string)=>'ops-day-v1:'+property+':'+date;
export function isDay(value:string){
 return /^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
}

export function editChecklist(previous:Group[],input:unknown,manager:Manager,userId:string,now:Date):Edition{
 if(!Array.isArray(input)||input.length!==previous.length)throw new VisitError('Refresh the checklist sections.');
 const seen=new Set<string>();
 const groups=previous.map(({title,items},index)=>{
  const rows=input[index]?.items;
  if(!Array.isArray(rows)||rows.length>30)throw new VisitError('Use up to 30 checks per section.');
  return {title,items:rows.map(row=>{
   const label=typeof row?.label==='string'?row.label.trim():'';
   if(!label||label.length>240||label.includes('\0'))throw new VisitError('Each check needs 1–240 characters.');
   const key=label.toLowerCase().replace(/\s+/g,' ');
   if(seen.has(key))throw new VisitError('Remove the duplicate check before saving.');
   seen.add(key);
   const old=items.find(i=>i.id===row.id);
   // Never transfer a signature to a different instruction.
   return {id:old&&old.label===label?old.id:crypto.randomUUID(),label};
  })};
 });
 if(!seen.size)throw new VisitError('Keep at least one check.');
 return {date:operatingDateFor(now),at:now.toISOString(),by:manager.personId,userId,groups};
}

export function dailyView(log:DailyLog,editions:Edition[],now:Date):DailyView{
 const today=operatingDateFor(now);
 const latest=editions.filter(e=>e.date<=log.date).at(-1);
 const oldDay=log.date<today&&log.changes.length>0;
 const archived=oldDay&&log.changes.every(c=>!c.label)?legacy:
  oldDay&&log.changes.some(c=>['handover','concerns','next'].includes(c.item))?previousGroups:dailyGroups;
 const stored=latest?.groups??archived;
 const groups=log.date<today?stored:stored.filter(g=>g.title!=='Outstanding issues and follow-ups')
  .map(g=>({...g,items:g.items.map(i=>i.id==='handover'?dailyGroups[4].items[0]:i)}));
 const items=groups.flatMap(g=>g.items);
 const active=new Map<string,Change>();
 for(const c of log.changes){
  if(typeof c.done!=='boolean'||!opsPeople.some(m=>m.personId===c.by))throw Error('Invalid saved check');
  if(c.done)active.set(c.item,c);else active.delete(c.item);
 }
 const marks:Record<string,string>={},retired:DailyView['retired']=[];
 for(const [id,c] of active){
  if(items.some(i=>i.id===id))marks[id]=c.by;
  else retired.push({by:c.by,label:c.label||previousGroups.flatMap(g=>g.items).find(i=>i.id===id)?.label||id});
 }
 return {today,date:log.date,marks,groups,retired,edition:editions.length,...(latest?{edited:{at:latest.at,by:latest.by}}:{})};
}
export function markDaily(log:DailyLog,manager:Manager,userId:string,body:Record<string,unknown>,now:Date,editions:Edition[]=[]):DailyLog{
 const {item,done}=body;
 if(log.date!==operatingDateFor(now)||body.date!==log.date)throw new VisitError('The operating day changed. Open today’s checklist.');
 const view=dailyView(log,editions,now);
 const row=view.groups.flatMap(g=>g.items).find(i=>i.id===item);
 if(!row||typeof done!=='boolean')throw new VisitError('This check changed. Refresh the checklist.');
 const by=manager.personId,current=view.marks[row.id];
 if(done?!!current:current!==by)throw new VisitError('This check has changed. Refresh the checklist.');
 return {...log,changes:[...log.changes,{item:row.id,label:row.label,done,by,userId,at:now.toISOString()}]};
}
