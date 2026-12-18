import {shiftServiceDate} from './reporting-period';

export const classifications=['Pending review','Avoidable','Owner required'] as const;
export type Classification=typeof classifications[number];
export type Intervention={
 id:string; date:string; area:string; issue:string; action:string; evidence:string;
 classification:Classification; source:'Workbook'|'Deeper House'; recordedAt:string;
};
export type Decision={entryId:string; classification:Classification; note:string; at:string};
export type InterventionLog={entries:Intervention[]; decisions:Decision[]};
export type LogView=InterventionLog & {today:string; revision:number};

export function dayInMexico(now:Date){
 return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
function dateValid(value:unknown):value is string{
 return typeof value==='string' && /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0,10)===value;
}
function field(value:unknown,max:number,optional=false):value is string{
 return typeof value==='string' && value.length<=max && (optional||!!value.trim()) && !value.includes('\0');
}
function validEntry(e:Intervention){
 return e && field(e.id,80)&&dateValid(e.date)&&field(e.area,120)&&field(e.issue,2000)&&field(e.action,2000)&&
  field(e.evidence,3000,true)&&classifications.includes(e.classification)&&['Workbook','Deeper House'].includes(e.source)&&field(e.recordedAt,50);
}
export function validLog(log:InterventionLog){
 if(!Array.isArray(log.entries)||!Array.isArray(log.decisions)||!log.entries.every(validEntry))return false;
 const ids=new Set(log.entries.map(e=>e.id));
 return ids.size===log.entries.length && log.decisions.every(d=>d&&ids.has(d.entryId)&&classifications.includes(d.classification)&&field(d.note,1000)&&field(d.at,50));
}
export function currentClass(log:InterventionLog,entry:Intervention){
 return log.decisions.filter(d=>d.entryId===entry.id).at(-1)?.classification??entry.classification;
}
export function weekCounts(view:LogView){
 const monday=shiftServiceDate(view.today,-((new Date(view.today).getUTCDay()+6)%7));
 const lastMonday=shiftServiceDate(monday,-7);
 const week=view.entries.filter(e=>e.date>=monday&&e.date<=view.today);
 const count=(c:Classification)=>week.filter(e=>currentClass(view,e)===c).length;
 return {monday,total:view.entries.length,thisWeek:week.length,previous:view.entries.filter(e=>e.date>=lastMonday&&e.date<monday).length,
  avoidable:count('Avoidable'),pending:count('Pending review'),required:count('Owner required')};
}
export function appendIntervention(log:InterventionLog,body:Record<string,unknown>,now:Date):InterventionLog|null{
 const {classification,entryId,note,date,area,issue,action,evidence}=body;
 if(!classifications.includes(classification as Classification))return null;
 const choice=classification as Classification;
 if(body.kind==='review'){
  const entry=log.entries.find(e=>e.id===entryId);
  if(!entry||!field(note,1000)||currentClass(log,entry)===choice)return null;
  return {entries:log.entries,decisions:[...log.decisions,{entryId:entry.id,classification:choice,note:note.trim(),at:now.toISOString()}]};
 }
 if(body.kind!=='add'||!dateValid(date)||date>dayInMexico(now)||!field(area,120)||!field(issue,2000)||!field(action,2000)||!field(evidence,3000,true))return null;
 const entry:Intervention={id:crypto.randomUUID(),date,area:area.trim(),issue:issue.trim(),action:action.trim(),evidence:evidence.trim(),
  classification:choice,recordedAt:now.toISOString(),source:'Deeper House'};
 return {entries:[...log.entries,entry],decisions:log.decisions};
}
