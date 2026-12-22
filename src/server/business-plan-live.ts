import 'server-only';
import {hasPermission,type AccessProfile} from '@/config/access/permissions';
import {BUSINESS_PLAN_PROPERTY as property} from '@/domain/business-plan';
import {plannerReading,type LivePlan} from '@/domain/business-plan-live';
import {currentClass,dayInMexico,validLog,type InterventionLog} from '@/domain/owner-interventions';
import {canReadHouseScorecard} from '@/domain/house-scorecard-access';
import {closedDates} from '@/domain/house-scorecard';
import {barPeriodGoal} from '@/domain/bar-goals';
import {shiftServiceDate} from '@/domain/reporting-period';
import {getSharedDocumentRaw,readSharedDocumentFields} from './house-store';
import {activitiesOn,inspectionEvidence,sales} from './house-scorecard';

export const plannerScope='apapacho-planner-q4-2026-v1:'+property;
const ownerScope='owner-interventions-v1:'+property;
const money=(value:number)=>'MX$'+value.toLocaleString('en-US',{maximumFractionDigits:0});
async function optional<T>(read:()=>Promise<T>){try{return await read()}catch{return null}}

async function interventions(userId:string,from:string,to:string){
 const doc=await getSharedDocumentRaw(ownerScope);
 const log=doc?.state as InterventionLog&{version:number;propertyId:string;ownerUserId:string};
 if(doc?.scope!==ownerScope||log?.version!==1||log.propertyId!==property||!userId||log.ownerUserId!==userId||!validLog(log))return null;
 const period=log.entries.filter(e=>e.date>=from&&e.date<=to);
 return {total:period.length,avoidable:period.filter(e=>currentClass(log,e)==='Avoidable').length,
  pending:period.filter(e=>currentClass(log,e)==='Pending review').length};
}

export async function readLivePlan(userId:string,profile:AccessProfile,now=new Date()):Promise<LivePlan>{
 const today=dayInMexico(now),readAt=now.toISOString();
 const end=today>'2027-01-01'?'2027-01-01':today;
 const dates=end<'2026-10-02'?[]:closedDates(shiftServiceDate(end,-8),end,now).filter(d=>d>='2026-10-01'&&d<='2026-12-31').slice(-7);
 const from=dates[0]??null,through=dates.at(-1)??null;
 const reports=!!from&&canReadHouseScorecard(profile)&&(process.env.HOUSEOS_PROPERTY_CURRENCY||'MXN').trim().toUpperCase()==='MXN';
 const [planner,bar,events,checks,owner]=await Promise.all([
  optional(async()=>{
   const doc=await getSharedDocumentRaw(plannerScope);
   return doc?.scope===plannerScope&&doc.updatedBy==='apapacho-planner-sync-v1'?plannerReading(doc.state,now):null;
  }),
  reports?optional(()=>sales(dates)):null,
  reports?optional(async()=>{
   const doc=await readSharedDocumentFields('tools',['calendarEvents','eventPlans']);
   if(doc?.scope!=='tools')return null;
   const days=dates.map(d=>activitiesOn(d,doc.state).activities);
   return days.some(day=>!day)?null:days.flatMap(day=>day??[]);
  }):null,
  reports&&hasPermission(profile,'REPORT_HOUSEKEEPING_VIEW')?optional(()=>inspectionEvidence(dates,now)):null,
  from&&through?optional(()=>interventions(userId,from,through)):null,
 ]);
 const outcomes:LivePlan['outcomes']=[];
 const add=(area:string,result:string,next:string)=>outcomes.push({area,result,next});
 if(reports){
  const confirmed=bar?.filter((row,i)=>row.date===dates[i]&&Number.isFinite(row.net))??[];
  const net=confirmed.reduce((n,r)=>n+(r.net??0),0),goal=barPeriodGoal(dates);
  if(confirmed.length===dates.length)add('Financial & Commercial',money(net)+' bar sales · '+money(goal)+' goal',net<goal?'Review the '+money(goal-net)+' shortfall in Bar Performance.':'Review which service nights drove sales.');
  else add('Financial & Commercial',confirmed.length+' / '+dates.length+' nights confirmed','Check missing sales before comparing with the goal.');
  const turnout=events?.filter(e=>e.participants!==null)??[];
  add('Guest & Product',events?.length?turnout.length?turnout.reduce((n,e)=>n+(e.participants??0),0)+' participants · '+turnout.length+'/'+events.length+' activities reporting':'No attendance recorded':events?'No published activities':'Activity data unavailable',
   !events||turnout.length!==events.length?'Check missing attendance in Event Builder.':'Review turnout with the event leads.');
  if(hasPermission(profile,'REPORT_HOUSEKEEPING_VIEW')){
   const complete=checks&&dates.every(d=>checks.dates.includes(d));
   add('Operational Reliability',complete?(checks.total?checks.met+' / '+checks.total+' inspected before occupancy':'No observed turnovers'):'Inspection history incomplete',
    complete&&checks.met===checks.total?'Review turnover checks with Front Desk.':'Check exceptions in Bed Inspections.');
  }
 }
 if(owner)add('Management Independence',owner.total+' owner interventions · '+owner.avoidable+' avoidable',owner.pending?'Classify '+owner.pending+' pending in Deeper House.':'Review recurring causes in Deeper House.');
 if(reports){
  const filed=events?.filter(e=>e.filed).length??0;
  add('Organizational Learning',events?.length?filed+' / '+events.length+' debriefs recorded':events?'No published activities':'Debrief data unavailable',
   events&&filed===events.length?'Review agreed changes at the next event.':'Check missing debriefs in Event Builder.');
 }
 return {readAt,from,through,planner,stale:!planner||now.getTime()-Date.parse(planner.observedAt)>36*3600000,outcomes};
}
