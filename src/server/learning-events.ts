import {hasPermission} from '@/config/access/permissions';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import {periodDays} from '@/domain/reporting-period';
import {eventCommandHref} from '@/domain/event-builder-navigation';
import {standardRevisionRequested} from '@/domain/event-debrief';
import {eventPerformanceRows} from '@/domain/event-performance';
import type {HouseDayScore} from '@/domain/house-day-score';
import type {LearningContext,LearningItem,LearningParts,LearningRange} from '@/domain/learning-report';
import type {CalendarEvent,EventPlan} from '@/domain/tools';

type EventParts = Pick<LearningParts,'recurring'|'commercial'|'improvements'|'standards'>;
type Occurrence = {event:CalendarEvent;plan?:EventPlan;filed:boolean;attendance:number|null};
const inRange=(date:string,range:LearningRange)=>date>=range.from&&date<=range.to;
const label=({event}:Occurrence)=>event.date+' · '+event.title;
// Without a plan, Event Command shows the saved instance instead of a results form.
const source=(row:Occurrence)=>({label:label(row)+(row.plan?'':' · No plan'),href:eventCommandHref(row.event)+(row.plan?'#event-results':'')});
function earlierChanges(row:Occurrence,all:Occurrence[]){
 const {event}=row;
 if(event.type!=='ACTIVITY'||!event.recurrenceSeriesId)return [];
 return all.filter(r=>r.event.type==='ACTIVITY'&&r.event.recurrenceSeriesId===event.recurrenceSeriesId&&
   r.event.date<event.date&&change(r)).slice(-3).reverse();
}
const excerpt=(value?:string)=>{
 const text=value?.trim()||'';
 return text.length>240?text.slice(0,239)+'…':text;
};
const change=(row:Occurrence)=>excerpt(row.plan?.debrief?.nextChange);
const owner=(row:Occurrence)=>excerpt(row.plan?.debrief?.improvementOwner);

// Use the same published population and five narrative fields as the Business Plan.
// The date of the occurrence follows a calendar move. A template is never a result.
function occurrences({calendarEvents,eventPlans}:Awaited<ReturnType<LearningContext['programme']>>,profile:LearningContext['profile']):Occurrence[]{
 const events=calendarEvents.filter(e=>e.status==='PUBLISHED'&&!e.briefArchive&&!e.recurrenceArchived&&
   (e.type==='ACTIVITY'||e.type==='EVENT'));
 return events.map(event=>{
   const plans=eventPlans.filter(plan=>plan.eventId===event.id);
   if(!event.id||['.','..'].includes(event.id)||!event.title.trim()||!canAccessProductionPath(profile,eventCommandHref(event))||
      calendarEvents.filter(e=>e.id===event.id).length!==1||
      plans.length>1||plans.some(p=>!p.id||eventPlans.filter(row=>row.id===p.id).length!==1))
     throw Error('Ambiguous event identity');
   const plan=plans[0],d=plan?.debrief;
   const filed=!!d&&[d.worked,d.improve,d.surprised,d.nextChange,d.notes].some(s=>s?.trim());
   const attendance=eventPerformanceRows([event],plans)[0].participants;
   return {event,plan,filed,attendance};
 }).sort((a,b)=>a.event.date.localeCompare(b.event.date)||a.event.start.localeCompare(b.event.start));
}

function attendance(rows:Occurrence[]){
 const known=rows.filter(row=>row.attendance!==null);
 const total=known.reduce((n,row)=>n+(row.attendance??0),0);
 return known.length?Number((total/known.length).toFixed(1))+' avg · '+known.length+'/'+rows.length+' entries':
   rows.length?'Unrecorded · 0/'+rows.length:'No entries';
}

function summary(rows:Occurrence[]){
 const filed=rows.filter(row=>row.filed).length;
 return rows.length?filed+'/'+rows.length+' · '+Math.round(100*filed/rows.length)+'%':'No entries';
}

function nextReview(row:Occurrence,all:Occurrence[],today:string):LearningItem{
 const {event,plan}=row,d=plan!.debrief!;
 const links=[source(row)];
 const evidence=[
   d.worked?.trim()&&'Worked · '+excerpt(d.worked),
   d.improve?.trim()&&'Improve · '+excerpt(d.improve),
   d.surprised?.trim()&&'Unexpected · '+excerpt(d.surprised),
   d.notes?.trim()&&'Additional notes in Event Command'
 ].filter((line):line is string=>!!line);
 // Only a published recurring ID connects dates. Never infer adoption from
 // similar titles, a second debrief or a change in participant numbers.
 let action=change(row)?'Review this change at the next comparable event.':'Agree on the next change.';
 if(event.type==='ACTIVITY'&&event.recurrenceSeriesId){
   const series=all.filter(r=>r.event.type==='ACTIVITY'&&r.event.recurrenceSeriesId===event.recurrenceSeriesId);
   for(const prior of earlierChanges(row,all)){
     evidence.push('Earlier suggestion · '+prior.event.date+' · '+change(prior));
     links.push(source(prior));
   }
   const next=series.find(r=>r.event.date>event.date);
   if(next&&series.filter(r=>r.event.date===next.event.date).length>1)
     action='Confirm which listing on '+next.event.date+' was the next occurrence.';
   else if(next){
     links.push(source(next));
     const follow=next.plan?.debrief;
     if(next.event.date>=today)action='Next date · '+next.event.date+' · Confirm the plan with the lead.';
     else {
       action='Next date · '+next.event.date+' · '+(next.filed?'Check whether the change was tested.':'No follow-up debrief recorded.');
       if(follow?.worked?.trim())evidence.push('Next debrief · Worked · '+excerpt(follow.worked));
       if(follow?.improve?.trim())evidence.push('Next debrief · Improve · '+excerpt(follow.improve));
       if(follow?.nextChange?.trim())evidence.push('Next debrief · Proposed · '+excerpt(follow.nextChange));
       if(next.attendance!==null||row.attendance!==null)
         evidence.push('Participants · '+(row.attendance??'Unknown')+' → '+(next.attendance??'Unknown'));
     }
   }
 }
 return {title:label(row),value:change(row)?owner(row)||'Owner missing':'No change recorded',
   detail:change(row)||excerpt(d.improve)||excerpt(d.worked)||excerpt(d.surprised)||'See notes in Event Command.',
   action,tone:change(row)&&owner(row)?'neutral':'review',evidence,links};
}

function eventParts(ctx:LearningContext,all:Occurrence[]):EventParts{
 const rows=all.filter(r=>inRange(r.event.date,ctx.current));
 const prior=all.filter(r=>inRange(r.event.date,ctx.previous));
 const actions=rows.filter(change);
 const missing=rows.filter(r=>!r.filed);
 const owned=actions.filter(owner).length;
 const proposals=actions.length+(actions.length===1?' change proposed':' changes proposed');
 const improvements:LearningItem[]=[{
   title:'Debriefs filed',value:summary(rows),prior:summary(prior),
   detail:rows.length?proposals+' · '+owned+' with an owner · '+missing.length+(missing.length===1?' entry':' entries')+' without a debrief':'No published events or activities.',
   tone:missing.length||owned<actions.length?'review':'neutral',
   action:owned<actions.length?'Name an owner in Results & debrief.':undefined,
   evidence:rows.map(r=>label(r)+' · '+(r.filed?'Filed':r.plan?'No debrief':'No saved plan')),
   links:rows.map(source)
 }];
 // Same time and place can be one event listed twice. Keep both calendar
 // entries in coverage until confirmed and never sum attendance across them.
 const slots=new Map<string,Occurrence[]>();
 for(const row of rows){
   const {date,start,end,location}=row.event;
   if(!location?.trim()||!/^\d\d:\d\d$/.test(start)||!/^\d\d:\d\d$/.test(end))continue;
   const key=JSON.stringify([date,start,end,location.trim().toLowerCase()]);
   const group=slots.get(key)??[];
   group.push(row);slots.set(key,group);
 }
 for(const group of slots.values())if(group.length>1){
   const {date,start,end,location}=group[0].event;
   improvements.push({title:'Possible duplicate · '+date,value:start+'–'+end,detail:group.map(r=>r.event.title).join(' / ')+' · '+location,
     action:'Both listings count toward coverage. Confirm how many events ran before chasing missing debriefs.',tone:'review',links:group.map(source)});
 }
 for(const row of rows.slice().reverse()){
   if(row.filed){
     improvements.push(nextReview(row,all,ctx.today));
     continue;
   }
   // Surface a prior period's open question when its next run has no review.
   const {event}=row;
   if(event.type!=='ACTIVITY'||!event.recurrenceSeriesId)continue;
   const previousRun=all.filter(r=>r.event.type==='ACTIVITY'&&r.event.recurrenceSeriesId===event.recurrenceSeriesId&&
     r.event.date<event.date).at(-1);
   if(previousRun&&change(previousRun)&&!inRange(previousRun.event.date,ctx.current)){
     const priorChanges=earlierChanges(row,all);
     improvements.push({title:label(row),value:'Follow-up unconfirmed',tone:'review',
       detail:previousRun.event.date+' · '+change(previousRun),action:'Check whether the previous suggestion was tried.',
       evidence:['Previous owner · '+(owner(previousRun)||'Unrecorded'),...priorChanges.slice(1).map(r=>'Earlier suggestion · '+r.event.date+' · '+change(r))],
       links:[...priorChanges.map(source),source(row)]});
   }
 }
 const requested=rows.filter(r=>standardRevisionRequested(r.plan?.debrief));
 const standards:LearningItem[]=[{
   title:'Event standard reviews requested',value:String(requested.length),
   prior:String(prior.filter(r=>standardRevisionRequested(r.plan?.debrief)).length),
   detail:requested.length?'Review these requests before changing the checklist.':'Only explicit requests in saved debriefs count.',
   tone:requested.length?'review':'neutral',
   evidence:requested.map(r=>label(r)+' · '+(excerpt(r.plan?.debrief?.standardRevision)||'Review requested')),
   links:requested.map(source)
 }];
 if(missing.length>1)standards.push({title:'Event closeout checklist',value:missing.length+' without a debrief',
   detail:'Check which listed activities ran. Review the closeout steps with their leads.',tone:'review',links:missing.map(source)});
 return {improvements,standards,recurring:[],commercial:[{
   title:'Participants per event',value:attendance(rows),prior:attendance(prior),
   detail:'Average per published entry with recorded attendance. Ticket sales and capacity are excluded.',
   evidence:rows.map(r=>label(r)+' · '+(r.attendance===null?'Unrecorded':r.attendance+' participants')),links:rows.map(source)
 }]};
}

// Only closed, validated scorecard counters are evidence of missed preflights.
// Guest birthdays are already deduplicated at source and have separate rights.
function preflights(scores:HouseDayScore[],range:LearningRange,key:'preflight'|'birthday'){
 const days=periodDays(range.from,range.to);
 const evidence:string[]=[];
 let covered=0,missed=0,due=0,missingDue=false;
 const closed=scores.filter(s=>s.status==='CLOSED'&&inRange(s.date,range));
 for(const day of closed){
   if(closed.filter(s=>s.date===day.date).length!==1)continue;
   const item=day.items.find(i=>i.key===key);
   if(!item)continue;
   if(item.credit==='NA'){covered++;continue}
   // Older scorecards may lack counters. Keep explicit misses where supplied,
   // but never reconstruct a denominator from rounded credit or display text.
   if(typeof item.credit!=='number'||!item.units)continue;
   if(key==='preflight'&&!item.units.due)missingDue=true;
   covered++;
   missed+=item.units.missed;
   due+=item.units.due??0;
   evidence.push(day.date+' · '+item.units.missed+' missed'+(item.units.due?' of '+item.units.due:''));
 }
 const value=!covered?'Unconfirmed':!evidence.length?'None due':missed+(key==='preflight'&&!missingDue?' of '+due:'')+' missed';
 return {value,coverage:covered+'/'+days+' days',evidence,missed,partial:covered!==days||missingDue};
}

async function readPreflights(ctx:LearningContext):Promise<LearningItem[]>{
 if(!canAccessProductionPath(ctx.profile,'/tools/reports/house-scorecard'))return [];
 try{
   const scores=await ctx.scores();
   const keys=['preflight'] as ('preflight'|'birthday')[];
   if(hasPermission(ctx.profile,'GUEST_MOMENTS_VIEW'))keys.push('birthday');
   return keys.map(key=>{
     const now=preflights(scores,ctx.current,key),before=preflights(scores,ctx.previous,key);
     return {title:key==='preflight'?'Event and activity preflights':'Birthday preflights',
       value:now.value,prior:before.value,
       detail:'Closed scorecard evidence · '+now.coverage+' · Previously '+before.coverage+'.',
       action:now.partial||before.partial?'Coverage is incomplete. Compare confirmed dates only.':undefined,
       tone:now.missed?'review':'neutral',evidence:now.evidence,
       links:[{label:'House Scorecard',href:'/tools/reports/house-scorecard?'+new URLSearchParams(ctx.current)}]};
   });
 }catch{
   return [{title:'Preflights',value:'Closed scores unavailable',tone:'review'}];
 }
}

export async function readLearningEvents(ctx:LearningContext):Promise<EventParts>{
 const parts:EventParts={improvements:[],standards:[],recurring:[],commercial:[]};
 if(!canAccessProductionPath(ctx.profile,'/tools/reports'))return parts;
 if(hasPermission(ctx.profile,'REPORT_EVENT_VIEW')&&canAccessProductionPath(ctx.profile,'/operations/events')){
   try{Object.assign(parts,eventParts(ctx,occurrences(await ctx.programme(),ctx.profile)))}
   catch{
     parts.improvements.push({title:'Event debriefs',value:'Unavailable',detail:'Check calendar entries and saved plans.',tone:'review'});
     parts.commercial.push({title:'Event attendance',value:'Unavailable'});
     parts.standards.push({title:'Event standard reviews',value:'Unavailable'});
   }
 }
 parts.recurring=await readPreflights(ctx);
 return parts;
}
