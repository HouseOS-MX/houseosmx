import {canReadActivityPerformance} from '@/domain/activity-performance-access';
import {activityWindow,buildActivityReport,type ActivityReport,type ActivitySales} from '@/domain/activity-performance';
import {canReadBarPerformance} from '@/domain/bar-performance-access';
import {canReadHouseScorecard} from '@/domain/house-scorecard-access';
import {barDailyGoal,barPeriodGoal} from '@/domain/bar-goals';
import {HOUSE_OCCUPANCY_TARGET} from '@/domain/house-day-score';
import {briefingKey,type BriefRecord} from '@/domain/event-board';
import {programmingScope} from '@/domain/frontdesk-programming';
import type {LearningContext,LearningItem,LearningPeriod,LearningRange} from '@/domain/learning-report';
import {reportingDates,shiftServiceDate} from '@/domain/reporting-period';
import {readSharedDocumentFieldsMany} from './house-store';
import {roomRecords,roomValues} from './house-scorecard';
import {closedNightSales} from './activity-night-sales';
import {operatingDateFor} from '@/domain/operating-day';
import {getArchivedParrotDays} from './parrot-history-read';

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

function bar(ctx:LearningContext,sales:ActivitySales):LearningItem{
  const measure=(r:LearningRange)=>{
    const dates=days(r),points=dates.map(date=>sales.get(date)??null);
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
  const leader=rankings[0],lowest=rankings.at(-1);
  const evidence=rankings.flatMap(r=>[...new Map(r.events.map(e=>[e.serviceDate,e])).values()].map(e=>
    e.serviceDate+' · '+r.name+' · '+mxn(e.sales)+(e.shared?' · Shared night':'')));
  const nights=new Set(rankings.flatMap(r=>r.events.map(e=>e.serviceDate))).size;
  const target=(date:string)=>'&activityPeriod='+current.range+'&activityDate='+(current.range==='weekEnding'?current.end:date);
  const links=rankings.flatMap(r=>[...new Set(r.events.map(e=>e.serviceDate))].map(date=>({
    label:r.name+' · '+date,href:'/tools/reports?report=ACTIVITY_PERFORMANCE&activityKind='+r.kind+target(date)
  })));
  const soleLeader=leader&&rankings[1]?.average!==leader.average;
  const matched=soleLeader&&previous.rankings.find(r=>r.name===leader.name&&r.kind===leader.kind);
  const top=(rows:ActivityReport['rankings'])=>rows.length?
    rows.filter(r=>r.average===rows[0].average).map(r=>r.name).join(' / ')+' · '+mxn(rows[0].average):'No comparable sales';
  return {title:'Highest average nightly bar revenue',
    value:top(rankings),prior:top(previous.rankings),
    detail:[soleLeader&&('Based on '+leader.count+(leader.count===1?' night.':' nights.')),
      lowest&&leader.average>lowest.average&&('Lowest average · '+rankings.filter(r=>r.average===lowest.average).map(r=>r.name).join(' / ')+' · '+mxn(lowest.average)+'.'),
      nights+(nights===1?' distinct night':' distinct nights')+' · '+excluded.length+' excluded.'].filter(Boolean).join(' '),
    evidence:['Net bar sales from 7 am to 7 am in Mexico City. Shared nights count once per activity or event.',
      ...(matched?['Previous average for '+matched.name+' · '+mxn(matched.average)]:[]),
      ...evidence,...excluded.map(x=>x.date+' · '+x.name+' · Excluded · '+x.reason)],
    links:links.length?links:[{label:'Activity Performance',href:'/tools/reports?report=ACTIVITY_PERFORMANCE'+target(current.end)}]};
}

async function eventSales(ctx:LearningContext,sales:ActivitySales,period:LearningPeriod){
  const {calendarEvents}=await ctx.programme();
  const dates=reportingDates(shiftServiceDate(ctx.previous.from,-1),shiftServiceDate(ctx.current.to,1));
  const briefs=await readSharedDocumentFieldsMany(dates.map(programmingScope),[briefingKey]);
  const noGo=new Set<string>();
  for(const event of calendarEvents){
    const state=briefs.get(programmingScope(event.date))?.state as Record<string,Record<string,BriefRecord>>|undefined;
    if(state?.[briefingKey]?.[event.id]?.decision?.value==='NO GO')noGo.add(event.id);
  }
  const openNight=operatingDateFor(ctx.now);
  const build=(r:LearningRange)=>{
    const range=period==='week'&&activityWindow('week',r.to).start!==r.from?'weekEnding':period;
    return buildActivityReport(range,r.to,ctx.today,calendarEvents,sales,noGo,{start:r.from,end:r.to},false,openNight);
  };
  return rankingItem(build(ctx.current),build(ctx.previous));
}

export async function readLearningCommercial(ctx:LearningContext,period:LearningPeriod):Promise<LearningItem[]>{
  const tasks:Promise<LearningItem>[]=[];
  if(canReadHouseScorecard(ctx.profile))tasks.push(occupancy(ctx).catch(()=>unavailable('Average daily occupancy')));
  const barAccess=canReadBarPerformance(ctx.profile),events=canReadActivityPerformance(ctx.profile);
  if(barAccess||events){
    // Share one certified archive read across both views and use the same overnight boundary as Bar Performance.
    const sales=getArchivedParrotDays(ctx.previous.from,shiftServiceDate(ctx.current.to,1),true)
      .then(data=>closedNightSales(data,[...days(ctx.previous),...days(ctx.current)],operatingDateFor(ctx.now)));
    if(barAccess)tasks.unshift(sales.then(data=>bar(ctx,data)).catch(()=>unavailable('Bar sales')));
    if(events)tasks.push(sales.then(data=>eventSales(ctx,data,period)).catch(()=>unavailable('Event sales')));
  }
  return Promise.all(tasks);
}
