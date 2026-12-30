import {activityMoney} from '@/domain/activity-money';
import {activityOutcomes} from '@/domain/activity-outcomes';
import {briefingKey,validDay,type BriefRecord} from '@/domain/event-board';
import {standardRevisionRequested} from '@/domain/event-debrief';
import {programmingScope} from '@/domain/frontdesk-programming';
import {HOUSE_DAY_START_HOUR} from '@/domain/operating-day';
import {missingMetric,mxn,type EomContext,type EomMetric,type EomRecommendation,type EomSection} from '@/domain/owner-eom';
import {shiftServiceDate} from '@/domain/reporting-period';
import type {CalendarEvent,EventPlan} from '@/domain/tools';
import {readSharedDocumentFields,readSharedDocumentFieldsMany} from './house-store';

type Listing=CalendarEvent&{type:'ACTIVITY'|'EVENT'};
type Result={event:Listing;outcome:ReturnType<typeof activityOutcomes>;money:ReturnType<typeof activityMoney>;review:boolean};
const clock=(time:string)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(time);
const nightOf=(e:Listing)=>clock(e.start)&&Number(e.start.slice(0,2))<HOUSE_DAY_START_HOUR?shiftServiceDate(e.date,-1):e.date;
const timed=(e:Listing)=>clock(e.start)&&clock(e.end)&&e.start!==e.end&&
  (!e.endDate||e.endDate===e.date||(e.endDate===shiftServiceDate(e.date,1)&&e.end<e.start));

function listings(events:CalendarEvent[],ctx:EomContext){
  const next=shiftServiceDate(ctx.to,1);
  // Restoring a date without a replacement preserves its cancellation history.
  const selected=events.filter((e):e is Listing=>e.status==='PUBLISHED'&&!e.briefArchive&&!e.recurrenceArchived&&!e.cancellation?.replacementId&&
    (e.type==='ACTIVITY'||e.type==='EVENT')&&e.date>=ctx.from&&e.date<=next)
    .filter(e=>e.date<=ctx.to||nightOf(e)===ctx.to);
  for(const e of selected){
    if(!validDay(e.date)||!e.id||!e.title?.trim()||events.filter(row=>row.id===e.id).length!==1)throw Error('Invalid event listing');
  }
  return selected.sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start));
}

// One occurrence can cross midnight. Only the ranking follows the Bar service
// date. Execution, financial results and learning follow the actual calendar date.
function nightMetrics(selected:Listing[],briefs:Map<string,BriefRecord>|null,nights:ReadonlyMap<string,number>,ctx:EomContext):EomMetric[]{
  if(!briefs)return [missingMetric('Nightly rankings','Lead decisions could not be checked.')];
  const runs=selected.filter(e=>nightOf(e)>=ctx.from&&briefs.get(e.id)?.decision?.value!=='NO GO');
  if(!runs.length)return [];
  const eligible=runs.filter(timed);
  const series=new Map<string,Listing>();
  const title=(e:Listing)=>e.title.trim().replace(/\s+/g,' ');
  for(const e of eligible)if(e.recurrenceSeriesId)series.set(e.recurrenceSeriesId,e);
  const groups=new Map<string,{name:string;kind:Listing['type'];sales:Map<string,number>}>();
  let recorded=0;
  for(const e of eligible){
    const date=nightOf(e),amount=nights.get(date);
    if(amount===undefined||!Number.isSafeInteger(Math.round(amount*100)))continue;
    const latest=e.recurrenceSeriesId?series.get(e.recurrenceSeriesId)!:e;
    const name=title(latest);
    const key=e.type+':'+name.normalize('NFKC').toLowerCase();
    const group=groups.get(key)??{name,kind:e.type,sales:new Map<string,number>()};
    if(!e.guestFacing||!latest.guestFacing)group.name='Non-public listing';
    group.sales.set(date,Math.round(amount*100));
    groups.set(key,group);
    recorded++;
  }
  if(!recorded)return [missingMetric('Nightly rankings','No listings with both confirmed night sales and valid times.')];
  const partial=recorded<runs.length;
  const rows=[...groups.values()].map(({name,kind,sales})=>{
    const cents=[...sales.values()].reduce((sum,n)=>sum+n,0);
    if(!Number.isSafeInteger(cents))throw Error('Night sales out of range');
    return {name,kind,count:sales.size,average:Math.round(cents/sales.size)/100};
  }).sort((a,b)=>b.average-a.average||b.count-a.count||a.name.localeCompare(b.name));
  const metrics:EomMetric[]=[{label:'Full-night bar sales',value:recorded+' / '+runs.length+' listings',
    note:'7 am to 7 am in Mexico City. Shared nights count once per title. Sales include all bar business.',partial}];
  for(const kind of ['ACTIVITY','EVENT'] as const){
    const kindRows=rows.filter(r=>r.kind===kind);
    if(!kindRows.length)continue;
    const label=kind==='ACTIVITY'?'Activity':'Event';
    const high=kindRows[0].average,low=kindRows[kindRows.length-1].average;
    for(const average of new Set([high,low])){
      const names=kindRows.filter(r=>r.average===average).map(r=>r.name+' · '+r.count+(r.count===1?' night':' nights'));
      const rank=high===low?(names.length===1?'average':'tied average'):average===high?'highest average':'lowest average';
      metrics.push({label:label+' · '+rank,value:mxn(average),note:names.join(' / '),partial});
    }
  }
  return metrics;
}

function recorded(rows:Result[],label:string,get:(row:Result)=>number|null,money=true):EomMetric{
  const values=rows.map(get).filter((n):n is number=>n!==null);
  if(!values.length)return missingMetric(label,'No verified entries.');
  const amount=values.reduce((sum,n)=>sum+Math.round(n*100),0);
  if(!Number.isSafeInteger(amount))return missingMetric(label);
  return {label,value:money?mxn(amount/100):String(amount/100),note:values.length+' / '+rows.length+' listings recorded',partial:values.length<rows.length};
}

function eventSection(rows:Result[],decisionsAvailable:boolean,ranking:EomMetric[]):EomSection{
  const total=rows.length,activities=rows.filter(r=>r.event.type==='ACTIVITY').length;
  const determined=rows.filter(r=>r.outcome.decision!==null);
  const go=determined.filter(r=>r.outcome.decision==='GO').length;
  const sheets=rows.flatMap(r=>r.outcome.execution?[r.outcome.execution]:[]);
  const done=sheets.reduce((sum,s)=>sum+s.done,0),checks=sheets.reduce((sum,s)=>sum+s.total,0);
  const metrics:EomMetric[]=total?[
    decisionsAvailable&&determined.length?{label:'Lead decisions',value:go+' GO · '+(determined.length-go)+' NO GO',
      note:determined.length+' / '+total+' decisions recorded',partial:determined.length<total}:missingMetric('Lead decisions'),
    checks?{label:'Required checks done',value:done+' / '+checks,note:sheets.length+' / '+total+' listings with a day sheet',
      partial:sheets.length<total}:missingMetric('Required checks done'),
    recorded(rows,'Recorded attendances',r=>Number.isSafeInteger(r.outcome.participants)?r.outcome.participants:null,false),
    recorded(rows,'Event revenue',r=>r.money.status==='RECORDED'?r.money.totalRevenue??r.money.eventRevenue:null),
    recorded(rows,'Event costs',r=>r.money.status==='RECORDED'?r.money.actualCosts:null),
    recorded(rows,'Event profit',r=>r.money.status==='RECORDED'?r.money.profit:null),
  ]:[];
  return {id:'events',title:'Events and activities',
    headline:{label:'Published listings',value:String(total),note:'Activities '+activities+' · Events '+(total-activities)+'. Attendance is reported separately.'},
    metrics:[...metrics,...ranking],
    source:'House Calendar and Event Command · Saved results by listing date. Event amounts are never added to house sales.'};
}

// As in Learning, a repeated title alone is not a follow-up. Only the next
// unambiguous published date with the same series ID can supply evidence.
function followUp(rows:Result[],changes:Result[]):EomMetric[]{
  const pairs=changes.flatMap(({event,outcome})=>{
    if(event.type!=='ACTIVITY'||!event.recurrenceSeriesId||outcome.decision==='NO GO')return [];
    const series=rows.filter(r=>r.event.type==='ACTIVITY'&&r.event.recurrenceSeriesId===event.recurrenceSeriesId);
    const next=series.find(r=>r.event.date>event.date);
    if(!next||next.outcome.decision==='NO GO'||[event.date,next.event.date].some(date=>
      series.filter(r=>r.event.date===date).length!==1))return [];
    return [{before:outcome.participants,after:next.outcome.participants,filed:!!next.outcome.debrief}];
  });
  if(!pairs.length)return [];
  const metrics:EomMetric[]=[{label:'Follow-up debriefs',value:pairs.filter(p=>p.filed).length+' / '+pairs.length,
    note:'The next recorded date in the same activity series after a proposal, within this month.'}];
  const deltas=pairs.flatMap(({before,after})=>before!==null&&after!==null&&
    Number.isSafeInteger(before)&&Number.isSafeInteger(after)?[after-before]:[]);
  if(!deltas.length)return [...metrics,missingMetric('Repeat attendance','No pairs with attendance recorded on both dates.')];
  const higher=deltas.filter(n=>n>0).length,lower=deltas.filter(n=>n<0).length;
  return [...metrics,{label:'Repeat attendance',value:higher+' higher · '+lower+' lower · '+(deltas.length-higher-lower)+' unchanged',
    note:deltas.length+' / '+pairs.length+' pairs with both counts. Attendance alone cannot establish what caused a change.',
    partial:deltas.length<pairs.length}];
}

function learningSection(rows:Result[],decisionsAvailable:boolean):EomSection{
  const total=rows.length,filed=rows.filter(r=>r.outcome.debrief),changes=filed.filter(r=>r.outcome.debrief?.nextChange);
  const complete=filed.filter(r=>r.outcome.debrief?.complete).length;
  const owned=changes.filter(r=>r.outcome.debrief?.improvementOwner).length;
  const review=filed.filter(r=>r.review).length;
  const recommendations:EomRecommendation[]=[];
  if(owned<changes.length)recommendations.push({
    finding:'Ownership was incomplete for proposed changes.',
    evidence:owned+' of '+changes.length+(changes.length===1?' proposal':' proposals')+' had an owner in the debrief.',
    impact:changes.length-owned===1?'One proposal lacked a contact for follow-up.':(changes.length-owned)+' proposals lacked a contact for follow-up.',
    action:'Assign the unowned changes in Event Command and record which ones were tested.',
  });
  if(filed.length<total)recommendations.push({
    finding:'Debrief coverage was incomplete.',
    evidence:filed.length+' of '+total+' published '+(total===1?'listing':'listings')+' had a debrief.',
    impact:'Without a debrief, the team cannot tell what worked or what went wrong.',
    action:'Confirm which listings ran and collect missing debriefs from the event leads.',
  });
  return {id:'learning',title:'Learning and follow-up',
    headline:total?{label:'Debriefs filed',value:filed.length+' / '+total,note:complete+' complete · '+(total-filed.length)+' missing'}:
      missingMetric('Debriefs filed','No published activities or events.'),
    metrics:filed.length?[
      {label:'What worked',value:String(filed.filter(r=>r.outcome.debrief?.worked).length),note:'Debriefs recording a success'},
      {label:'Changes proposed',value:String(changes.length),note:'A proposal alone cannot confirm implementation.'},
      ...(changes.length?[{label:'Changes with an owner',value:owned+' / '+changes.length}]:[]),
      ...(decisionsAvailable?followUp(rows,changes):[]),
      {label:'Standard reviews requested',value:String(review)},
    ]:[],recommendations,source:'Event Command · Debriefs attached to this month’s published listings.'};
}

export async function ownerEvents(ctx:EomContext):Promise<EomSection[]>{
  const doc=await readSharedDocumentFields('tools',['calendarEvents','eventPlans']);
  const data=doc?.state as {calendarEvents?:CalendarEvent[];eventPlans?:EventPlan[]}|undefined;
  if(doc?.scope!=='tools'||!Array.isArray(data?.calendarEvents)||!Array.isArray(data?.eventPlans))throw Error('Programme unavailable');
  const selected=listings(data.calendarEvents,ctx),plans=data.eventPlans;
  const scopes=[...new Set(selected.map(e=>programmingScope(e.date)))];
  const [saved,nights]=await Promise.all([
    readSharedDocumentFieldsMany(scopes,[briefingKey]).catch(()=>null),
    ctx.nights.catch(()=>new Map<string,number>()),
  ]);
  const briefs=saved?new Map<string,BriefRecord>():null;
  for(const event of selected){
    const scope=programmingScope(event.date),record=saved?.get(scope);
    if(!record)continue;
    if(record.scope!==scope)throw Error('Unconfirmed brief date');
    const state=record.state as Record<string,Record<string,BriefRecord>>;
    const entries=state[briefingKey];
    if(entries!=null&&(typeof entries!=='object'||Array.isArray(entries)))throw Error('Malformed brief data');
    const brief=entries?.[event.id];
    if(brief)briefs?.set(event.id,brief);
  }
  const rows=selected.filter(e=>e.date<=ctx.to).map(event=>{
    const candidates=plans.filter(p=>p.eventId===event.id),plan=candidates[0];
    if(candidates.length>1||plan&&(!plan.id||plans.filter(p=>p.id===plan.id).length!==1))throw Error('Ambiguous event plan');
    const outcome=activityOutcomes(event,plan,briefs?.get(event.id));
    return {event,outcome,money:activityMoney(event,plans),review:!!outcome.debrief&&standardRevisionRequested(plan.debrief)};
  });
  return [eventSection(rows,!!briefs,nightMetrics(selected,briefs,nights,ctx)),learningSection(rows,!!briefs)];
}
