import type {GuestCase,GuestCaseStatus} from './types';
import {MAX_REPORT_DAYS,periodDays} from './reporting-period';
import {HOUSE_TIME_ZONE} from './operating-day';

export type CaseReportStatus='ALL'|'OPEN'|'CLOSED';
export type CaseReportSelection={startDate:string;endDate:string;status:CaseReportStatus};
type CaseWithClosure=GuestCase&{caseClosure?:{at:string;actorId:string;actorName:string;note:string;outcome:string}};
type Closure={at:string|null;by:string|null;userId:string|null;note:string|null};
type CaseAction={kind:'Opened'|'Closed'|'Reopened';at:string;by:string|null;userId:string|null};
export type CaseReportRow={
 id:string;guest:string;category:string;description:string|null;status:GuestCaseStatus;outcome:string|null;disposition:string|null;
 openedAt:string|null;closed:Closure|null;activity:CaseAction[];
};
export type GuestCasesReport={selection:CaseReportSelection;rows:CaseReportRow[];unplaced:number;undatedClosures:number};
const localDay=new Intl.DateTimeFormat('en-CA',{timeZone:HOUSE_TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit'});
const localClock=new Intl.DateTimeFormat('en-GB',{timeZone:HOUSE_TIME_ZONE,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const isDay=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&new Date(value+'T12:00:00Z').toJSON()?.slice(0,10)===value;
export function caseReportSelection(startDate:string,endDate:string,status:string,today:string):CaseReportSelection{
 if(!isDay(startDate)||!isDay(endDate)||endDate<startDate||endDate>today||periodDays(startDate,endDate)>MAX_REPORT_DAYS)
  throw new Error('Choose a valid date range of up to 366 days ending today or earlier.');
 if(status!=='ALL'&&status!=='OPEN'&&status!=='CLOSED')throw new Error('Choose a valid case status.');
 return {startDate,endDate,status};
}
function recordedTime(raw:unknown){
 if(typeof raw!=='string')return null;
 if(isDay(raw))return raw;
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/i.test(raw)||!isDay(raw.slice(0,10)))return null;
 return new Date(raw).toJSON();
}
export const caseReportDay=(at:string)=>at.length===10?at:localDay.format(new Date(at));
export const caseReportTime=(at:string)=>at.length===10?at:caseReportDay(at)+' '+localClock.format(new Date(at));
const savedText=(value:unknown)=>typeof value==='string'&&value.trim()?value.trim():null;
function closure(raw:unknown,by:unknown,userId?:unknown,note?:unknown):Closure{
 return {at:recordedTime(raw),by:savedText(by),userId:savedText(userId),note:savedText(note)};
}
function legacyClosure(row:CaseWithClosure):Closure|null{
 if(row.caseClosure&&row.status==='RESOLVED'){
  const direct=row.caseClosure;
  return closure(direct.at,direct.actorName,direct.actorId,direct.note);
 }
 if(row.conductResolution)return closure(row.conductResolution.at,row.conductResolution.actorName,row.conductResolution.actorId,row.conductResolution.note);
 if(row.status!=='RESOLVED')return null;
 if(row.noShow)return closure(row.noShow.resolutionSubmittedAt,row.noShow.resolutionSubmittedBy,undefined,row.noShow.resolutionNote);
 if(row.cleaningObstruction){
  const cleared=row.cleaningObstruction.history.findLast(entry=>entry.action==='CLEAR');
  return cleared?closure(cleared.at,cleared.actorName,cleared.actorId,cleared.note):null;
 }
 if(row.guestOutcome==='RECOVERED'&&row.followUpStatus==='COMPLETED'){
  const followup=row.followUpHistory?.findLast(entry=>entry.outcome==='RECOVERED');
  if(row.guestOutcomeAt){
   const sameReceipt=followup?.recordedAt===row.guestOutcomeAt?followup:undefined;
   const author=row.humanAttribution?.guestOutcomeBy??sameReceipt?.humanAttribution?.recordedBy;
   return closure(row.guestOutcomeAt,author?.actorName??row.guestOutcomeBy??sameReceipt?.recordedBy,author?.actorUserId,row.followUpNote??sameReceipt?.note);
  }
  if(followup){
   const author=followup.humanAttribution?.recordedBy;
   return closure(followup.recordedAt,author?.actorName??followup.recordedBy,author?.actorUserId,followup.note);
  }
 }
 return null;
}
function caseActions(row:GuestCase){
 const actions:CaseAction[]=[],openedAt=recordedTime(row.time);
 if(openedAt)actions.push({kind:'Opened',at:openedAt,userId:null,by:null});
 let closed:Closure|null=null,hasTransition=false;
 for(const entry of row.lifecycleHistory??[]){
  const closing=entry.from.status!=='RESOLVED'&&entry.to.status==='RESOLVED';
  const reopening=entry.from.status==='RESOLVED'&&entry.to.status!=='RESOLVED';
  if(!closing&&!reopening)continue;
  const receipt=closure(entry.at,entry.actorName,entry.actorId,entry.reason);
  closed=closing?receipt:null;
  hasTransition=true;
  if(receipt.at)actions.push({kind:closing?'Closed':'Reopened',at:receipt.at,by:receipt.by,userId:receipt.userId});
 }
 // Legacy workflow receipts have a real actor and clock of their own. An assignment never credits a person with closure.
 const prior=legacyClosure(row);
 if(prior?.at&&!actions.some(a=>a.kind==='Closed'&&a.at===prior.at)){
  actions.push({kind:'Closed',at:prior.at,by:prior.by,userId:prior.userId});
 }
 if(!hasTransition)closed=prior;
 actions.sort((a,b)=>a.at.localeCompare(b.at));
 return {actions,openedAt,closed:row.status==='RESOLVED'?closed:null};
}
export function guestCasesReport(cases:GuestCase[],selection:CaseReportSelection,propertyId:string,canSeeSensitive=false):GuestCasesReport{
 const rows:CaseReportRow[]=[],seen=new Set<string>();
 let unplaced=0,undatedClosures=0;
 for(const row of cases){
  if([('propertyId' in row?row.propertyId:null),row.conduct?.propertyId,row.cleaningObstruction?.propertyId].some(id=>id!=null&&id!==propertyId))continue;
  if(!row.id||seen.has(row.id))throw new Error('A saved case could not be uniquely identified.');
  seen.add(row.id);
  const resolved=row.status==='RESOLVED';
  if(selection.status==='OPEN'&&resolved||selection.status==='CLOSED'&&!resolved)continue;
  const {actions,openedAt,closed}=caseActions(row);
  if(resolved&&!closed?.at)undatedClosures++;
  if(!actions.length)unplaced++;
  const activity=actions.filter(action=>{const day=caseReportDay(action.at);return day>=selection.startDate&&day<=selection.endDate;});
  const sensitive=Boolean(row.conduct)||['Guest Conduct & Safety','Guest behavior','Safety'].includes(row.category);
  if(sensitive&&!canSeeSensitive&&closed)closed.note=null;
  // Direct closure may be recorded without the guest personally confirming recovery.
  const direct=(row as CaseWithClosure).caseClosure;
  const disposition=direct&&closed?.at&&closed.userId===direct.actorId&&closed.at===recordedTime(direct.at)
   &&['HANDLED_AT_DESK','GUEST_CONFIRMED_RECOVERY'].includes(direct.outcome)?direct.outcome:null;
  if(activity.length)rows.push({id:row.id,guest:row.guest,category:row.category,description:!sensitive||canSeeSensitive?row.detail:null,status:row.status,outcome:row.guestOutcome??null,disposition,openedAt,closed,activity});
 }
 rows.sort((a,b)=>b.activity[b.activity.length-1].at.localeCompare(a.activity[a.activity.length-1].at)||a.id.localeCompare(b.id));
 return {selection,rows,unplaced,undatedClosures};
}
export function caseReportCloser(row:CaseReportRow){
 if(row.status!=='RESOLVED')return '—';
 return row.closed?.by??row.closed?.userId??'Not recorded';
}
export const caseReportActivity=(row:CaseReportRow)=>row.activity.map(a=>[a.kind,caseReportTime(a.at),a.by??a.userId].filter(Boolean).join(' · ')).join('\n');
export function caseReportCsv(report:GuestCasesReport){
 const header=['Case ID','Guest','Category','Case description','Current status','Guest outcome','Opened (Mexico City)','Closed (Mexico City)','Closed by','Closing user ID','Closure disposition','Resolution note','Activity in selected dates (Mexico City)'];
 const lines=report.rows.map(r=>[r.id,r.guest,r.category,r.description??'',r.status,r.outcome??'Not recorded',r.openedAt?caseReportTime(r.openedAt):'Not recorded',r.closed?.at?caseReportTime(r.closed.at):r.status==='RESOLVED'?'Not recorded':'',r.status==='RESOLVED'?caseReportCloser(r):'',r.closed?.userId??'',r.disposition??'',r.closed?.note??'',caseReportActivity(r)]);
 const quote=(s:string)=>'"'+(/^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(s)?"'":'')+s.replaceAll('"','""')+'"';
 return '\uFEFF'+[header,...lines].map(row=>row.map(quote).join(',')).join('\r\n');
}
