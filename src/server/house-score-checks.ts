import {BAR_CHECKLIST_PROPERTY as property,barChecklistItems,readBarChecklistDay,type BarChecklistReceipt} from '@/domain/bar-checklists';
import {exceptionAffectsHouseState} from '@/domain/exception-lifecycle';
import type {HouseScoreInput} from '@/domain/house-day-score';
import {validFields} from '@/domain/house-manager-day';
import {sections} from '@/domain/house-manager-checklist';
import {isScoredRepair,repairDeadline} from '@/domain/maintenance-deadline';
import {operatingDateFor} from '@/domain/operating-day';
import {requirementDeadline,requirementTimestamp} from '@/domain/requirement-timestamp';
import {inspectionScore,inspectionStart,validInspectionReleases} from '@/domain/turnover-inspection-deadline';
import type {MaintenanceTicket} from '@/domain/tools';
import type {OperationalException} from '@/domain/types';
import {readBedInspectionEvents} from './binding-store';
import {getSharedDocumentsRaw,readSharedDocumentFieldsMany,type SharedDocument} from './house-store';
import {inspectionHistoryScope} from './turnover-inspection-history';

type Docs=Map<string,SharedDocument>|null;
type Credit=HouseScoreInput['credit'];
const op=(key:string,label:string,credit:Credit,detail:string):HouseScoreInput=>({area:'Operations',key,label,credit,detail});
const due=(date:string,time:string)=>Date.parse(requirementTimestamp(time,date));

// Use the checklist itself for names. Never copy free text, actors or notes
// into the stored score. Keep long lists readable in the ring and report.
function unchecked(labels:string[]){
 const shown:string[]=[];
 for(const label of labels){
  if(shown.length===3||[...shown,label].join(' · ').length>170)break;
  shown.push(label);
 }
 const rest=labels.length-shown.length;
 return labels.length?' · Unchecked · '+shown.join(' · ')+(rest?' · +'+rest+' more':''):'';
}
const managerItems=sections.flatMap(section=>section.checks);

// The two huddles allow ten minutes. The first huddle follows the property walk.
// The manager records checkboxes, not individual completion times. Never treat a
// later edit to an observation as a late completion of every check on the page.
const managerChecks=[
 ['walkthrough','Property walk','walkthrough','10:30'],
 ['morningHuddle','Morning huddle','morning-huddle','10:40'],
 ['afternoonHuddle','Afternoon huddle','afternoon-huddle','16:10'],
 ['housekeeping','Housekeeping readiness','readiness','18:00'],
 ['handover','Manager handover','handover','18:00']
] as const;
function manager(date:string,at:number,docs:Docs){
 const scope='house-manager-day:'+property+':'+date;
 const doc=docs?.get(scope);
 const fields=!docs?null:!doc?{}:
  doc.scope===scope&&Number.isSafeInteger(doc.revision)&&doc.revision>=1&&validFields(doc.state)?doc.state:null;
 return managerChecks.map(([key,label,prefix,time])=>{
  if(at<due(date,time))return op(key,label,'PENDING','Due by '+time);
  if(!fields)return op(key,label,'UNCONFIRMED','Manager checklist unavailable');
  const tasks=managerItems.filter(task=>task.id.startsWith(prefix+'-'));
  const missing=tasks.filter(task=>fields[task.id]!=='yes');
  const count=tasks.length-missing.length;
  const names=missing.map(task=>task.label.replace(/ \(MX\$.*$/, ''));
  return op(key,label,count/tasks.length,count+'/'+tasks.length+' manager checks recorded · due by '+time+unchecked(names));
 });
}

function bar(date:string,at:number,closing:boolean,docs:Docs):HouseScoreInput[]{
 const scope='bar-checklists:'+property+':'+date;
 const doc=docs?.get(scope);
 let rows:BarChecklistReceipt[]|null=docs?[]:null;
 if(doc){
  try{
   const {history}=readBarChecklistDay(doc.state,date);
   rows=doc.scope===scope&&history.length>0&&doc.revision===history.length&&
    history.every((r,i)=>r.requestedRevision===i&&operatingDateFor(new Date(r.completedAt))===date&&Date.parse(r.completedAt)<=at)?history:null;
  }catch{rows=null;}
 }
 // Only the opening announcement has a stated clock deadline. Remaining
 // unsigned checks cannot incur a loss before the day's final review.
 const deadline=due(date,'17:30')+60_000; // A reminder recorded during the 17:30 minute is on time.
 return (['OPENING','CLOSING'] as const).map(phase=>{
  const opening=phase==='OPENING';
  const label=opening?(closing?'Bar opening':'17:30 group reminder'):'Bar closing';
  const base={area:'Bar' as const,key:opening?'opening':'closing',label};
  const total=barChecklistItems[phase].length;
  const complete=rows?.filter(r=>r.phase===phase);
  const reminder=opening&&complete?.find(r=>r.itemId==='group-messages');
  const late=reminder&&Date.parse(reminder.completedAt)>=deadline;
  const pending=!closing&&(!opening||at<deadline);
  if(!complete)return {...base,credit:pending?'PENDING':'UNCONFIRMED',detail:'Checklist receipts unavailable'};
  const count=complete.length;
  const missing=barChecklistItems[phase].filter(item=>!complete.some(row=>row.itemId===item.id));
  const progress=count+'/'+total+' checks recorded'+(closing?unchecked(missing.map(item=>item.title)):'');
  if(pending)return {...base,credit:'PENDING',detail:progress+(opening?' · reminder by 17:30':' · due at day close')};
  const reason=opening?(late?' · Group messages · 17:30 reminder late (half credit)':
   !reminder?' · Group messages · 17:30 reminder missing':' · 17:30 reminder recorded'):'';
  const credit=closing?(count-(late?0.5:0))/total:!reminder?0:late?0.5:1;
  const units=opening&&closing?{missed:missing.filter(r=>r.id!=='group-messages').length,reminder:!reminder?1:late?0.5:0}:undefined;
  return {...base,credit,...(units?{units}:{}),detail:progress+reason+(!closing&&count<total?' · other checks due at close':'')};
 });
}

async function inspections(date:string,now:Date,docs:Docs):Promise<HouseScoreInput>{
 const unknown=op('inspections','Turnover inspections','UNCONFIRMED','Release or inspection evidence unavailable');
 const scope=inspectionHistoryScope(date),doc=docs?.get(scope);
 if(!doc||doc.scope!==scope)return unknown;
 try{
  const at=now.getTime(),data=(doc.state as {releases?:unknown})?.releases;
  // Legacy rows report reoccupation only. Never infer an earlier vacancy from
  // a check-in. The next complete live observation establishes eligibility.
  if(!validInspectionReleases(data,date)||Date.parse(data.asOf)>at||
    at-Date.parse(data.asOf)>10*60_000)return unknown;
  const events=data.rows.length?await readBedInspectionEvents(new Date(inspectionStart(date)).toISOString(),new Date(at+1).toISOString()):[];
  return inspectionScore(date,at,data,events);
 }catch{return unknown;}
}

// A delayed release without another occupant is due at the actual boundary.
// Receipts in the last minutes count, the next operating day's receipts do not.
export async function closedInspectionChecks(date:string,boundary:Date):Promise<HouseScoreInput>{
 const docs=await getSharedDocumentsRaw([inspectionHistoryScope(date)]).catch(()=>null);
 return inspections(date,new Date(boundary.getTime()-1),docs);
}

type Control={deadline:number|null;severity:string};
function unresolved(key:string,label:string,active:Control[]|null,at:number,closing:boolean,includeNormal=false):HouseScoreInput{
 if(!active)return op(key,label,'UNCONFIRMED','Current records unavailable');
 let missed=0,critical=0,normal=0,unknown=0;
 for(const row of active){
  if(row.deadline===null||!Number.isFinite(row.deadline))unknown++;
  else if(row.deadline<=at){
   if(row.severity==='CRITICAL')critical++;
   else if(row.severity==='NORMAL')normal++;
   else missed++;
  }
 }
 const overdue=missed+critical+normal;
 const uncertainty=unknown+(includeNormal&&unknown===1?' deadline':' deadlines')+' unconfirmed';
 if(overdue){
  const detail=includeNormal?normal+' normal · '+missed+' urgent · '+critical+' critical':
    overdue+' still open past deadline'+(critical?' · '+critical+' critical':'');
  return {...op(key,label,0,detail+(unknown?' · '+uncertainty:'')),
    units:{missed,critical,...(normal?{normal}:{})}};
 }
 if(unknown)return op(key,label,'UNCONFIRMED',uncertainty);
 if(active.length)return op(key,label,closing?'NA':'PENDING',active.length+' open within deadline');
 return op(key,label,1,'None outstanding');
}

function exceptionDeadline(issue:OperationalException){
 try{
  const deadline=requirementDeadline(issue.deadline,issue.createdAt);
  return deadline?Date.parse(deadline):null;
 }catch{return null;}
}

function controls(date:string,at:number,closing:boolean,docs:Docs){
 const tickets=(docs?.get('tools')?.state as {maintenanceTickets?:MaintenanceTicket[]})?.maintenanceTickets;
 const house=docs?.get('house')?.state as {operatingDate?:string;exceptions?:OperationalException[]}|undefined;
 let maintenance:Control[]|null=null,exceptions:Control[]|null=null;
 const repairs=new Set<string>();
 if(Array.isArray(tickets)&&tickets.every(t=>t?.id&&['OPEN','DIAGNOSING','ASSIGNED','SUBMITTED','VERIFIED','CLOSED'].includes(t.status)
   &&['CRITICAL','URGENT','NORMAL','PREVENTIVE'].includes(t.severity))){
  maintenance=[];
  for(const ticket of tickets){
   if(!isScoredRepair(ticket)||repairs.has(ticket.id))continue;
   repairs.add(ticket.id);
   maintenance.push({deadline:repairDeadline(ticket),severity:ticket.severity});
  }
 }
 if(house?.operatingDate===date&&Array.isArray(house.exceptions)&&house.exceptions.every(e=>e?.id&&
   ['OPEN','MITIGATING','RESOLVED'].includes(e.status)&&['LOW','MEDIUM','HIGH','CRITICAL'].includes(e.severity))){
  exceptions=[];
  for(const issue of house.exceptions){
   if(!['CRITICAL','HIGH'].includes(issue.severity)||repairs.has(issue.sourceRef)||!exceptionAffectsHouseState(issue,date))continue;
   exceptions.push({deadline:exceptionDeadline(issue),severity:issue.severity});
  }
 }
 const repair=unresolved('maintenance','Overdue repairs',maintenance,at,closing,true);
 // Retain the former evidence for readers that only understand urgent and
 // critical repairs. Both versions use the exact same resolved deadlines.
 if(maintenance?.some(row=>row.severity==='NORMAL')){
  repair.legacyMaintenance=unresolved('maintenance','Urgent and critical repairs',
   maintenance.filter(row=>row.severity!=='NORMAL'),at,closing);
 }
 return [repair,unresolved('exceptions','High and critical exceptions',exceptions,at,closing)];
}

/** No rollover, upstream refresh, scheduled work or saves. A missing dated
 * checklist is empty. Failed reads and invalid records never become zeroes. */
export async function houseScoreChecks(date:string,now:Date,closing:boolean):Promise<HouseScoreInput[]>{
 const [days,current]=await Promise.all([
  getSharedDocumentsRaw(['house-manager-day:'+property+':'+date,'bar-checklists:'+property+':'+date,inspectionHistoryScope(date)]).catch(()=>null),
  readSharedDocumentFieldsMany(['tools','house'],['maintenanceTickets','operatingDate','exceptions']).catch(()=>null)
 ]);
 const at=now.getTime();
 return [...manager(date,at,days),await inspections(date,now,days),...controls(date,at,closing,current),...bar(date,at,closing,days)];
}

// Bar completion receipts are individually timestamped. Include eligible
// checks recorded after the final scheduled observation but before rollover.
export async function closedBarChecks(date:string,boundary:Date):Promise<HouseScoreInput[]>{
 const docs=await getSharedDocumentsRaw(['bar-checklists:'+property+':'+date]).catch(()=>null);
 return bar(date,boundary.getTime()-1,true,docs);
}
