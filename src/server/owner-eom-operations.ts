import {hasPermission} from '@/config/access/permissions';
import {canReadOwnerEom} from '@/domain/owner-eom-access';
import {canReadBedInspections,inspectionProperty as property} from '@/domain/bed-inspection-report';
import {caseReportDay,guestCasesReport} from '@/domain/guest-case-report';
import {HOUSE_SCORE_START} from '@/domain/house-day-score';
import {localDate,readWeeklyReviews} from '@/domain/house-scorecard';
import {canReadHouseScorecard} from '@/domain/house-scorecard-access';
import {canReadMaintenanceLog,isClosed,reportDay,selectRepairs} from '@/domain/maintenance-log';
import {operatingDateFor} from '@/domain/operating-day';
import {missingMetric,type EomContext,type EomMetric,type EomRecommendation,type EomSection} from '@/domain/owner-eom';
import {currentClass,validLog,type InterventionLog} from '@/domain/owner-interventions';
import {shiftServiceDate} from '@/domain/reporting-period';
import {serviceCases} from '@/domain/scorecard-service';
import {canReadAttendance} from '@/domain/time-clock';
import type {MaintenanceTicket} from '@/domain/tools';
import {inspectionStart} from '@/domain/turnover-inspection-deadline';
import type {GuestCase} from '@/domain/types';
import {readInspectionDecisions} from './binding-store';
import {readHostelworldReputation} from './hostelworld-reputation';
import {closedScores} from './house-score-record';
import {getSharedDocumentRaw,readSharedDocumentFields} from './house-store';
import {report as attendance} from './time-clock';

type Part={metrics:EomMetric[];recommendations?:EomRecommendation[]};
const within=(date:string,c:EomContext)=>date>=c.from&&date<=c.to;
const coverage=(n:number,c:EomContext)=>n+'/'+c.dates.length+' days';
const fraction=(n:number,total:number)=>n+' / '+total;
const pct=(n:number)=>Number(n.toFixed(1))+'%';

// Isolate each saved source. A missing receipt never becomes a perfect result.
async function read(c:EomContext,allowed:boolean,label:string,load:(ctx:EomContext)=>Promise<Part>):Promise<Part>{
  if(!allowed)return {metrics:[missingMetric(label,'Restricted')]};
  try{return await load(c)}
  catch{return {metrics:[missingMetric(label,'Could not confirm saved records.')]}}
}

// The case report keeps dated activity even when the current record is open.
// A later reopening can erase the outcome from the current status. Use only a
// receipt matching the in-month closure, never the outcome from a later close.
function recoveredAt(row:GuestCase,at:string):boolean|null{
  const same=(time:string|undefined)=>!!time&&Date.parse(time)===Date.parse(at);
  if(same(row.caseClosure?.at)){
    if(row.caseClosure?.outcome==='GUEST_CONFIRMED_RECOVERY')return true;
    if(row.caseClosure?.outcome==='HANDLED_AT_DESK')return false;
  }
  if(row.followUpHistory?.some(r=>same(r.recordedAt)&&r.outcome==='RECOVERED'))return true;
  const receipt=row.lifecycleHistory?.find(r=>same(r.at)&&r.to.status==='RESOLVED');
  if(!receipt)return null;
  try{
    const action=JSON.parse(receipt.request);
    if(action.type===receipt.action&&action.type==='CLOSE_GUEST_CASE'){
      if(action.outcome==='HANDLED_AT_DESK')return false;
      if(action.outcome==='GUEST_CONFIRMED_RECOVERY')return true;
    }
    if(action.type===receipt.action&&action.type==='COMPLETE_FOLLOW_UP'&&action.outcome==='RECOVERED')return true;
  }catch{return null}
  return null;
}

function recurringIssue(rows:GuestCase[],c:EomContext){
  // Match Learning Report categories. Never classify free text or display a guest or location.
  const categories=['Noise','Cleanliness','Bathroom','Room / bed','Payment','Wi-Fi','Activity / event','Staff interaction','Service recovery'];
  const issues=rows.filter(r=>categories.includes(r.category)&&!r.intake?.alertId&&r.intake?.risk!=='yes'&&r.intake?.risk!=='unsure');
  const report=guestCasesReport(issues,{startDate:c.from,endDate:c.to,status:'ALL'},property);
  const opened=report.rows.filter(r=>r.openedAt&&within(caseReportDay(r.openedAt),c));
  const top=categories.map(label=>({label,count:opened.filter(r=>r.category===label).length}))
    .sort((a,b)=>b.count-a.count)[0];
  return top.count>=2?top:null;
}

async function care(c:EomContext):Promise<Part>{
  const source=await readSharedDocumentFields('house',['guestCases']);
  const rows=(source?.state as {guestCases?:GuestCase[]})?.guestCases;
  if(source?.scope!=='house'||!Array.isArray(rows))throw Error();
  const eligible=rows.filter(r=>!r.noShow&&!r.conduct&&!r.cleaningObstruction&&!r.commissioningDisposition);
  const historic=new Map<string,GuestCase>();
  const complaints=eligible.filter(r=>['Complaint','Guest complaint'].includes(r.category)).map((r):GuestCase=>{
    // Preserve the last closure at the cutoff, including a legacy desk closure
    // whose only lifecycle transition is a reopening in a later month.
    const history=r.lifecycleHistory??[];
    const firstLater=history.findIndex(h=>reportDay(h.at)>c.to);
    if(firstLater<0||history[firstLater].from.status!=='RESOLVED')return r;
    historic.set(r.id,r);
    return {...r,status:'RESOLVED',lifecycleHistory:history.slice(0,firstLater),
      caseClosure:reportDay(r.caseClosure?.at)>c.to?undefined:r.caseClosure,
      guestOutcomeAt:reportDay(r.guestOutcomeAt)>c.to?undefined:r.guestOutcomeAt,
      followUpHistory:r.followUpHistory?.filter(h=>reportDay(h.recordedAt)<=c.to)};
  });
  const report=guestCasesReport(complaints,{startDate:c.from,endDate:c.to,status:'ALL'},property);
  const opened=report.rows.filter(r=>r.openedAt&&within(caseReportDay(r.openedAt),c));
  // A later resolution must never hide an open complaint at the end of this month.
  const open=opened.filter(r=>r.activity.at(-1)?.kind!=='Closed').length;
  const service=serviceCases(complaints,c.dates);
  const unknownStart=!!report.unplaced||report.rows.some(r=>!r.openedAt);
  const uncertain=unknownStart||!!report.undatedClosures;
  const due=service?.followUp;
  let recovery=service?{met:0,total:0}:undefined;
  for(const row of report.rows){
    const last=row.activity.at(-1);
    if(!recovery||last?.kind!=='Closed')continue;
    const prior=historic.get(row.id);
    const outcome=prior?recoveredAt(prior,last.at):
      row.closed?.at===last.at?row.outcome==='RECOVERED'&&row.disposition!=='HANDLED_AT_DESK':null;
    if(outcome===null){recovery=undefined;break}
    recovery.total++;
    recovery.met+=Number(outcome);
  }
  const metrics:EomMetric[]=[
    {label:'Complaints opened',value:unknownStart&&!opened.length?'Unavailable':String(opened.length),partial:uncertain,
      note:uncertain?'Some case dates are missing.':open+' still open at close · '+(service?.reopened??'Unknown')+' reopened'},
    recovery?{label:'Guest-confirmed recovery',value:recovery.total?fraction(recovery.met,recovery.total):'None closed',
      note:recovery.total?'Of complaints closed this month':'No complaints closed'}:missingMetric('Guest-confirmed recovery'),
    due?{label:'On-time follow-ups',value:due.total?fraction(due.met,due.total):'None due',
      note:due.total?'Of promised updates due this month':'No updates due'}:missingMetric('On-time follow-ups'),
  ];
  const recommendations:EomRecommendation[]=[];
  const repeated=recurringIssue(eligible,c);
  if(repeated){
    const {label,count}=repeated;
    metrics.push({label:'Recurring guest issue',value:label,note:count+' dated cases opened this month'});
    recommendations.push({
      finding:label+' recurred in Guest Care',evidence:count+' dated cases opened in this category during the month.',
      impact:'The team had to address the same type of issue repeatedly.',
      action:'Compare the '+label+' cases by shift and location. Check for a shared cause before revising the procedure.'});
  }
  if(due&&due.met<due.total)recommendations.push({
    finding:'Follow-up deadlines lacked confirmation',evidence:(due.total-due.met)+' of '+due.total+(due.total===1?' follow-up':' follow-ups')+' lacked an on-time receipt.',
    impact:'The team could not verify timely follow-up on these complaints.',
    action:'Give each promised update a named contact and check its deadline at handover.'});
  else if(!uncertain&&open)recommendations.push({
    finding:open===1?'One complaint remained open.':'Complaints remained open.',
    evidence:open+' of '+opened.length+(opened.length===1?' complaint':' complaints')+' opened this month remained open at close.',
    impact:'Guest recovery was still unresolved in the closing record.',
    action:'Review the unresolved cases and check the handoff and recovery notes.'});
  return {metrics,recommendations};
}

async function reviews(c:EomContext):Promise<Part>{
  const scope='house-scorecard-hostelworld-v1:'+property;
  const doc=await getSharedDocumentRaw(scope);
  const days=doc?.scope===scope?readWeeklyReviews(doc.state,localDate(c.now))?.filter(r=>within(r.date,c)):null;
  if(!days?.length)return {metrics:[missingMetric('New reviews','No daily review detail for this month.')]};
  const count=days.reduce((s,d)=>s+d.count,0),tenths=days.reduce((s,d)=>s+d.totalTenths,0);
  return {metrics:[{label:'New reviews',value:String(count),partial:days.length<c.dates.length,
    note:(count?(tenths/count/10).toFixed(2)+' / 10 average · ':'')+coverage(days.length,c)+' covered'}]};
}

async function reputation(c:EomContext):Promise<Part>{
  const {state}=await readHostelworldReputation(property);
  const saved=state.snapshots.filter(r=>r.propertyId===property&&within(r.observedDate,c)).at(-1);
  if(!saved||!Number.isFinite(saved.rating)||saved.rating<0||saved.rating>10||saved.scale!==10)throw Error();
  return {metrics:[{label:'Hostelworld listing',value:saved.rating.toFixed(2)+' / 10',note:'Public rating on '+saved.observedDate}]};
}

async function scores(c:EomContext):Promise<Part>{
  const rights={manager:hasPermission(c.profile,'HOUSE_MANAGER_DAILY'),moments:hasPermission(c.profile,'GUEST_MOMENTS_VIEW'),
    inspections:canReadBedInspections(c.profile)};
  const days=(await closedScores(c.dates,c.now,rights))
    .filter(s=>s.status==='CLOSED'&&s.date>=HOUSE_SCORE_START&&within(s.date,c));
  const valid=days.flatMap(s=>s.percent===null?[]:[s.percent]);
  const partial=valid.length!==c.dates.length||days.some(s=>s.partial);
  const metrics:EomMetric[]=[valid.length?{
    label:'Average House Score',value:pct(valid.reduce((s,n)=>s+n,0)/valid.length),partial,
    note:coverage(valid.length,c)+' scored at close'+(days.some(s=>s.partial)?' · Some checks unconfirmed':''),
  }:missingMetric('Average House Score','No closed scores for this month.')];
  if(!rights.manager||!rights.inspections)return {metrics};
  const inspections=days.flatMap(s=>{
    const check=s.items.find(r=>r.area==='Operations'&&r.key==='inspections');
    if(s.formula!==4||!check)return [];
    return check.state==='NA'?[0]:check.units?[check.units.missed]:[];
  });
  const missed=inspections.reduce((s,n)=>s+n,0);
  metrics.push(inspections.length?{label:'Missed inspection deadlines',value:String(missed),partial:inspections.length<c.dates.length,
    note:coverage(inspections.length,c)+' with deadline records'}:missingMetric('Missed inspection deadlines'));
  const handovers=days.flatMap(s=>s.items.filter(r=>r.area==='Operations'&&r.key==='handover'&&typeof r.credit==='number'));
  metrics.push(handovers.length?{label:'Manager handover',value:fraction(handovers.filter(h=>h.state==='MET').length,handovers.length),
    partial:handovers.length<c.dates.length,note:'Days fully met / assessed'}:missingMetric('Manager handover'));
  if(missed)return {metrics,recommendations:[{
    finding:'Inspection deadlines were missed',evidence:missed+' missed across '+inspections.length+(inspections.length===1?' assessed day.':' assessed days.'),
    impact:'Readiness by the required time was unconfirmed for these turnovers.',
    action:'Check release times and inspection coverage against the 2 pm or earlier occupancy deadline.'}]};
  return {metrics};
}

async function rework(c:EomContext):Promise<Part>{
  const start=inspectionStart(c.from),end=inspectionStart(shiftServiceDate(c.to,1));
  const rows=await readInspectionDecisions(new Date(start).toISOString(),new Date(end).toISOString());
  const days=new Set<string>(),rejected=new Set<string>(),checked=new Set<string>();
  for(const row of rows){
    const time=Date.parse(row.at);
    if(!row.unitId||!row.workId||!Number.isFinite(time)||time<start||time>=end||time>c.now.getTime())throw Error();
    const id=JSON.stringify([row.workId,row.unitId]);
    days.add(operatingDateFor(new Date(time)));
    checked.add(id);
    if(row.kind==='TURNOVER_VERIFICATION_REJECTED')rejected.add(id);
    else if(row.kind!=='TURNOVER_VERIFIED_READY')throw Error();
  }
  return {metrics:[checked.size?{label:'Inspection rework',value:fraction(rejected.size,checked.size),
    note:'Turnovers rejected at least once · '+coverage(days.size,c)+' with decisions',
    partial:days.size<c.dates.length||end>c.now.getTime()}:missingMetric('Inspection rework','No recorded decisions.')]};
}

async function repairs(c:EomContext):Promise<Part>{
  const doc=await readSharedDocumentFields('tools',['maintenanceTickets']);
  const tickets=(doc?.state as {maintenanceTickets?:MaintenanceTicket[]})?.maintenanceTickets;
  if(doc?.scope!=='tools'||!Array.isArray(tickets)||tickets.some(t=>!t.id)||new Set(tickets.map(t=>t.id)).size!==tickets.length)throw Error();
  // The intake cohort is this month's only. The open queue also contains
  // earlier repairs that had no dated closure by this month's final day.
  const through=selectRepairs(tickets,{from:'',to:c.to,route:'ALL',status:'ALL'});
  const incoming=through.filter(r=>r.reportedDay>=c.from);
  const undated=tickets.some(t=>!reportDay(t.reportedAt));
  const partial=undated||through.some(r=>isClosed(r.ticket)&&(!r.closedDay||r.closedDay<r.reportedDay));
  const open=through.filter(r=>!isClosed(r.ticket)||r.closedDay>c.to);
  const receivedOpen=open.filter(r=>r.reportedDay>=c.from).length;
  const urgent=open.filter(r=>['URGENT','CRITICAL'].includes(r.ticket.severity)).length;
  const metrics=[
    {label:'Repairs reported',value:String(incoming.length),partial:undated,
      note:partial?'Missing report or closure dates.':receivedOpen+' still open at close'},
    partial?missingMetric('All repairs open at close','Missing report or closure dates.'):
      {label:'All repairs open at close',value:String(open.length),note:(open.length-receivedOpen)+' carried in · '+urgent+' urgent or critical'}
  ];
  if(!partial&&urgent)return {metrics,recommendations:[{
    finding:urgent===1?'One priority repair remained open.':'Priority repairs remained open.',
    evidence:open.length===1?'The only open ticket was marked '+open[0].ticket.severity.toLowerCase()+'.':
      urgent+' of '+open.length+' open tickets '+(urgent===1?'was':'were')+' marked urgent or critical.',
    impact:'The month ended without verified completion of the priority work.',
    action:'Check the assignment, safety precautions and verification evidence for each priority repair.'}]};
  return {metrics};
}

async function arrivals(c:EomContext):Promise<Part>{
  const log=await attendance({from:c.from,to:c.to});
  const rows=log.rows.filter(r=>within(r.day,c));
  const known=rows.filter(r=>(r.status==='Late'||r.status==='On time')&&r.arrivalDay&&r.arrivalDay<=c.to);
  const excluded=rows.filter(r=>r.status==='Not tracked').length;
  const missing=rows.length-known.length-excluded;
  if(known.some(r=>r.late===undefined||!Number.isSafeInteger(r.late)||r.late<0))throw Error();
  const note=missing+' missing clock-in'+(missing===1?'':'s')+' · '+excluded+' untracked shift'+(excluded===1?'':'s');
  if(!known.length)return {metrics:[missingMetric('Late arrivals',!log.enabled||!rows.length?'No tracked shifts.':note)]};
  return {metrics:[{label:'Late arrivals',value:fraction(known.filter(r=>r.status==='Late').length,known.length),
    note:known.reduce((n,r)=>n+r.late!,0)+' min late · '+note,partial:missing+excluded>0}]};
}

async function interventions(c:EomContext):Promise<Part>{
  const scope='owner-interventions-v1:'+property;
  const doc=await getSharedDocumentRaw(scope);
  const log=doc?.state as InterventionLog&{version:number;propertyId:string;ownerUserId:string};
  if(doc?.scope!==scope||log?.version!==1||log.propertyId!==property||!c.userId||log.ownerUserId!==c.userId||!validLog(log))throw Error();
  const entries=log.entries.filter(e=>{
    if(!within(e.date,c))return false;
    const day=reportDay(e.recordedAt);
    if(!day)throw Error();
    return day<=c.to;
  });
  const decisions=log.decisions.filter(d=>{
    const day=reportDay(d.at);
    if(!day)throw Error();
    return day<=c.to;
  });
  const classes=entries.map(e=>currentClass({entries,decisions},e));
  const avoidable=classes.filter(k=>k==='Avoidable').length,pending=classes.filter(k=>k==='Pending review').length;
  const metrics=[{label:'Owner interventions',value:entries.length?String(entries.length):'None logged',
    note:avoidable+' avoidable · '+(entries.length-avoidable-pending)+' required · '+pending+' pending review'}];
  if(avoidable)return {metrics,recommendations:[{
    finding:'Avoidable owner interventions',evidence:avoidable+' of '+entries.length+(entries.length===1?' intervention':' interventions')+' classified as avoidable.',
    impact:'The team relied on the owner for decisions within its remit.',
    action:'Review the escalation notes and clarify who had authority to act.'}]};
  return {metrics};
}

export async function ownerOperations(c:EomContext):Promise<EomSection[]>{
  const {profile:p}=c;
  if(!canReadOwnerEom(c.role,p))throw Error('Owner access required');
  const guest=hasPermission(p,'REPORT_GUEST_VIEW')&&hasPermission(p,'GUEST_CASE_VIEW');
  const card=canReadHouseScorecard(p);
  const [complaints,rating,newReviews,score,maintenance,checks,staff,owner]=await Promise.all([
    read(c,guest,'Guest complaints',care),read(c,card,'Hostelworld listing',reputation),read(c,card,'New reviews',reviews),
    read(c,card,'Average House Score',scores),read(c,canReadMaintenanceLog(p),'Repairs reported',repairs),
    read(c,canReadBedInspections(p),'Inspection rework',rework),read(c,canReadAttendance(c.role,p),'Late arrivals',arrivals),
    read(c,hasPermission(p,'HOUSE_OVERVIEW_VIEW'),'Owner interventions',interventions)
  ]);
  function section(id:EomSection['id'],title:string,source:string,parts:Part[]):EomSection{
    const [headline,...metrics]=parts.flatMap(r=>r.metrics);
    return {id,title,source,headline,metrics,recommendations:parts.flatMap(p=>p.recommendations??[]).slice(0,2)};
  }
  return [
    section('guests','Guest experience','Guest Care · Hostelworld',[complaints,rating,newReviews]),
    section('operations','Operations and people','House Scorecard and inspections · 7 am to 7 am in Mexico City · Maintenance · Time Clock · Deeper House',
      [score,maintenance,checks,staff,owner])
  ];
}
