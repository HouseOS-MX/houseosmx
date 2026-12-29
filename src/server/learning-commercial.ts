import {canReadActivityPerformance} from '@/domain/activity-performance-access';
import {buildActivityReport,type ActivityReport} from '@/domain/activity-performance';
import {canReadBarPerformance} from '@/domain/bar-performance-access';
import {canReadHouseScorecard} from '@/domain/house-scorecard-access';
import {barDailyGoal,barPeriodGoal} from '@/domain/bar-goals';
import {HOUSE_OCCUPANCY_TARGET} from '@/domain/house-day-score';
import {briefingKey,type BriefRecord} from '@/domain/event-board';
import {programmingScope} from '@/domain/frontdesk-programming';
import type {LearningContext,LearningItem,LearningRange} from '@/domain/learning-report';
import {reportingDates,shiftServiceDate} from '@/domain/reporting-period';
import {readSharedDocumentFields,readSharedDocumentFieldsMany} from './house-store';
import {roomRecords,roomValues} from './house-scorecard';
import {archivedBarReportDay} from './bar-performance-report';
import {readOvernightSales} from './bar-overnight-sales';
import {parrotLiveScope} from './parrot-live-population';
import {closedSales} from './activity-performance';
import {getArchivedParrotDays,type ArchivedParrotDay} from './parrot-history-read';

const mxn=(n:number)=>'MX$'+n.toLocaleString('en-US',{maximumFractionDigits:2});
const days=(r:LearningRange)=>reportingDates(r.from,r.to,31);
const percent=(n:number)=>n.toFixed(1)+'%';
const unavailable=(title:string):LearningItem=>({title,value:'Unavailable',detail:'Could not confirm the saved records. Refresh to retry.'});

async function occupancy(ctx:LearningContext):Promise<LearningItem>{
  const measure=async(r:LearningRange)=>{
    const dates=days(r),records=await roomRecords(dates,ctx.now);
    const values=dates.map(date=>roomValues(date,records,ctx.now)[0]);
    const known=values.filter((v):v is number=>v!==null);
    const average=known.length?percent(known.reduce((sum,n)=>sum+n,0)/known.length):'Unavailable';
    return {
      label:average+' · '+known.length+'/'+dates.length+' days',
      detail:known.length?known.filter(n=>n<HOUSE_OCCUPANCY_TARGET).length+' recorded days below '+HOUSE_OCCUPANCY_TARGET+'%.':'No confirmed Cloudbeds days.',
      evidence:dates.map((d,i)=>d+' · '+(values[i]===null?'Unconfirmed':percent(values[i]!)))
    };
  };
  const [a,b]=await Promise.all([measure(ctx.current),measure(ctx.previous)]);
  return {title:'Average daily occupancy',value:a.label,prior:b.label,detail:a.detail,
    evidence:a.evidence,links:[{label:'House Scorecard',href:'/tools/reports/house-scorecard?from='+ctx.current.from+'&to='+ctx.current.to}]};
}

type Archives=Map<string,ArchivedParrotDay>;
async function bar(ctx:LearningContext,archives:Archives):Promise<LearningItem>{
  const next=shiftServiceDate(ctx.current.to,1);
  const saved=archives.has(next)?null:await readSharedDocumentFields(parrotLiveScope(next),['overnightSales']).catch(()=>null);
  const overnight=readOvernightSales((saved?.state as {overnightSales?:unknown})?.overnightSales,next);
  const measure=(r:LearningRange)=>{
    const dates=days(r),points=dates.map(date=>archivedBarReportDay(date,archives,undefined,undefined,overnight).net);
    const known=points.filter((n):n is number=>n!==null);
    const net=known.reduce((sum,n)=>sum+Math.round(n*100),0)/100;
    return {
      label:known.length===dates.length?mxn(net):known.length?mxn(net)+' · '+known.length+'/'+dates.length+' nights':'Unavailable',
      detail:known.length===dates.length?mxn(net/known.length)+' per night · '+mxn(barPeriodGoal(dates))+' period goal.':'Partial coverage. Only confirmed nights are included.',
      evidence:dates.map((d,i)=>d+' · '+(points[i]===null?'Unconfirmed':mxn(points[i]!))+' · goal '+mxn(barDailyGoal(d)))
    };
  };
  const a=measure(ctx.current),b=measure(ctx.previous);
  return {title:'Bar sales',value:a.label,prior:b.label,detail:a.detail,evidence:['Parrot · 7 am to 7 am in Mexico City.',...a.evidence],
    links:[{label:'Bar Performance',href:'/tools/reports/bar-performance?selectionMode=range&startDate='+ctx.current.from+'&endDate='+ctx.current.to}]};
}

export function rankingItem(current:ActivityReport,previous:ActivityReport):LearningItem{
  const {rankings,excluded}=current;
  const leader=rankings[0],lowest=rankings.at(-1),prior=previous.rankings[0];
  const evidence=rankings.flatMap(r=>r.events.map(e=>e.date+' · '+r.name+' · '+e.start+'–'+e.end+' · '+mxn(e.sales)));
  const total=evidence.length;
  const links=rankings.flatMap(r=>r.events.map(e=>({
    label:r.name+' · '+e.date,href:'/tools/reports?report=ACTIVITY_PERFORMANCE&activityKind='+r.kind+'&activityPeriod=week&activityDate='+e.date
  })));
  const matched=leader&&previous.rankings.find(r=>r.name===leader.name&&r.kind===leader.kind);
  return {title:'Highest average bar sales during an event',
    value:leader?leader.name+' · '+mxn(leader.average):'No comparable sales',
    prior:prior?prior.name+' · '+mxn(prior.average):'No comparable sales',
    detail:[leader&&('Based on '+leader.count+(leader.count===1?' run.':' runs.')),
      lowest&&leader.average>lowest.average&&('Lowest average · '+lowest.name+' · '+mxn(lowest.average)+'.'),
      total+' event windows counted · '+excluded.length+' excluded.'].filter(Boolean).join(' '),
    evidence:['Sales during scheduled hours are part of bar sales. Neither event impact nor attendance is inferred.',
      ...(matched?['Previous average for '+matched.name+' · '+mxn(matched.average)+' across '+matched.count+' runs.']:[]),
      ...evidence,...excluded.map(x=>x.date+' · '+x.name+' · Excluded · '+x.reason)],
    links:links.length?links:[{label:'Activity Performance',href:'/tools/reports?report=ACTIVITY_PERFORMANCE&activityDate='+current.end}]};
}

async function eventSales(ctx:LearningContext,archives:Archives){
  const {calendarEvents}=await ctx.programme();
  const dates=reportingDates(shiftServiceDate(ctx.previous.from,-1),shiftServiceDate(ctx.current.to,1));
  const briefs=await readSharedDocumentFieldsMany(dates.map(programmingScope),[briefingKey]);
  const noGo=new Set<string>();
  for(const event of calendarEvents){
    const state=briefs.get(programmingScope(event.date))?.state as Record<string,Record<string,BriefRecord>>|undefined;
    if(state?.[briefingKey]?.[event.id]?.decision?.value==='NO GO')noGo.add(event.id);
  }
  const sales=closedSales(archives,dates);
  const build=(r:LearningRange)=>buildActivityReport(days(r).length===7?'week':'month',r.from,ctx.today,calendarEvents,sales,noGo,{start:r.from,end:r.to});
  return rankingItem(build(ctx.current),build(ctx.previous));
}

export async function readLearningCommercial(ctx:LearningContext):Promise<LearningItem[]>{
  const tasks:Promise<LearningItem>[]=[];
  if(canReadHouseScorecard(ctx.profile))tasks.push(occupancy(ctx).catch(()=>unavailable('Average daily occupancy')));
  const barAccess=canReadBarPerformance(ctx.profile),events=canReadActivityPerformance(ctx.profile);
  if(barAccess||events){
    // Share one certified archive read across both views and use the same overnight boundary as Bar Performance.
    const archives=getArchivedParrotDays(ctx.previous.from,shiftServiceDate(ctx.current.to,1),true);
    if(barAccess)tasks.unshift(archives.then(data=>bar(ctx,data)).catch(()=>unavailable('Bar sales')));
    if(events)tasks.push(archives.then(data=>eventSales(ctx,data)).catch(()=>unavailable('Event sales')));
  }
  return Promise.all(tasks);
}
