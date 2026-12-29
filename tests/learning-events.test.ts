import {describe,expect,it,vi} from 'vitest';
import type {CalendarEvent,EventDebrief,EventPlan} from '@/domain/tools';
import type {LearningContext} from '@/domain/learning-report';
import type {HouseDayScore} from '@/domain/house-day-score';
import {EMPTY_EVENT_DEBRIEF} from '@/domain/event-debrief';
import {readLearningEvents} from '@/server/learning-events';

const entry=(id:string,date:string,override:Partial<CalendarEvent>={}):CalendarEvent=>({
 id,date,type:'ACTIVITY',status:'PUBLISHED',title:'Karaoke',start:'20:00',end:'22:00',owner:'Lead',
 location:'Rooftop',guestFacing:true,...override
});
const plan=(eventId:string,debrief:Partial<EventDebrief>,participants?:number)=>({
 id:'plan-'+eventId,eventId,debrief:{...EMPTY_EVENT_DEBRIEF,...debrief},performance:{participants}
} as EventPlan);
function context(calendarEvents:CalendarEvent[]=[],eventPlans:EventPlan[]=[]):LearningContext{
 return {today:'2027-01-19',now:new Date('2027-01-19T15:00:00Z'),
   current:{from:'2027-01-12',to:'2027-01-18'},previous:{from:'2027-01-05',to:'2027-01-11'},
   profile:{id:'test',label:'test',mode:'USER',permissions:'ALL',properties:'ALL'},
   programme:vi.fn(async()=>({calendarEvents,eventPlans})),scores:vi.fn(async()=>[])};
}
describe('Learning from published activities',()=>{
 it('matches Business Plan filing rules, distinguishes an owner from a change and reads actual turnout only',async()=>{
   const result=await readLearningEvents(context([
     entry('a','2027-01-12'),entry('b','2027-01-13'),entry('c','2027-01-14',{type:'EVENT',expectedAttendance:100}),
     entry('past','2027-01-11'),entry('archived','2027-01-14',{recurrenceArchived:true}),entry('draft','2027-01-14',{status:'DRAFT'})
   ],[plan('a',{nextChange:'Start earlier',improvementOwner:'Event lead'},0),plan('b',{notes:'Great turnout'},20),
     plan('c',{improvementOwner:'Shift lead',standardRevisionNeeded:true,standardRevision:'Review the welcome'}),
     plan('past',{worked:'Signage'}),plan('draft',{worked:'Ignore draft'}),plan('archived',{worked:'Ignore archive'})]));
   expect(result.improvements[0]).toMatchObject({value:'2/3 · 67%',prior:'1/1 · 100%'});
   expect(result.improvements[0].detail).toContain('1 change proposed · 1 with an owner');
   expect(result.improvements.at(-1)).toMatchObject({value:'Event lead',detail:'Start earlier'});
   expect(result.commercial[0].value).toBe('10 avg · 2/3 entries');
   expect(result.standards[0].value).toBe('1');
   expect(result.standards[0].evidence?.[0]).toContain('Review the welcome');
   expect(JSON.stringify(result)).not.toContain('Ignore');
   expect(JSON.stringify(result)).not.toContain('Great turnout');
 });
 it('links only the confirmed series and shows saved later evidence without claiming adoption',async()=>{
   const series={recurrenceSeriesId:'a'};
   const result=await readLearningEvents(context([
     entry('past','2027-01-05',series),entry('this / one','2027-01-12',series),
     entry('same-name','2027-01-13'),entry('retired','2027-01-14',{...series,recurrenceArchived:true}),
     entry('after','2027-01-18',{...series,title:'Renamed'}),entry('upcoming','2027-01-25',series)
   ],[plan('past',{nextChange:'Add lighting'}),plan('this / one',{nextChange:'Promote at reception'},10),
     plan('after',{worked:'The room was full',nextChange:'Order ice'},20)]));
   const review=result.improvements.at(-1)!;
   expect(review.value).toBe('Owner missing');
   expect(review.evidence).toContain('Earlier suggestion · 2027-01-05 · Add lighting');
   expect(review.evidence).toContain('Next debrief · Worked · The room was full');
   expect(review.evidence).toContain('Participants · 10 → 20');
   expect(review.links?.map(l=>l.href)).toEqual(['this%20%2F%20one','past','after'].map(id=>'/operations/events/'+id+'#event-results'));
   expect(result.improvements[1].action).toContain('2027-01-25');
 });
 it('brings back an earlier proposal when its next dated debrief is missing',async()=>{
   const series={recurrenceSeriesId:'a'};
   const result=await readLearningEvents(context([entry('before','2027-01-05',series),entry('this','2027-01-12',series)],
     [plan('before',{nextChange:'Schedule a DJ',improvementOwner:'Bar lead'})]));
   expect(result.improvements[1].detail).toContain('Schedule a DJ');
   expect(result.improvements[1].value).toBe('Follow-up unconfirmed');
   expect(result.improvements[1].evidence).toContain('Previous owner · Bar lead');
 });
 it('shows the last three dated suggestions from the same series without an unbounded note history',async()=>{
   const dates=['2026-12-15','2026-12-22','2026-12-29','2027-01-05','2027-01-12'];
   const output=await readLearningEvents(context(
     dates.map(date=>entry(date,date,{recurrenceSeriesId:'a'})),
     dates.map(date=>plan(date,{nextChange:'Try another format'}))));
   const lines=output.improvements[1].evidence??[];
   expect(lines).toEqual(dates.slice(1,4).reverse().map(d=>'Earlier suggestion · '+d+' · Try another format'));
 });
 it('flags simultaneous listings without merging and withholds ambiguous records',async()=>{
   const a=entry('a','2027-01-12'),other=entry('other',a.date,{type:'EVENT',title:'Karaoke 2027'});
   const result=await readLearningEvents(context([a,other]));
   expect(result.improvements[0].value).toBe('0/2 · 0%');
   expect(result.improvements[1].title).toContain('Possible duplicate');
   expect(result.improvements[0].links?.[0].href).toBe('/operations/events/a');
   expect(result.commercial[0].value).toContain('Unrecorded');
   const conflict=await readLearningEvents(context([a],[plan('a',{worked:'secret'}),plan('a',{})]));
   expect(conflict.improvements[0].value).toBe('Unavailable');
   expect(JSON.stringify(conflict)).not.toContain('secret');
 });
 it('skips sources without their grants and isolates source outages',async()=>{
   const ctx=context();
   ctx.profile.permissions=['REPORT_EVENT_VIEW','TOOLS_REPORTS'];
   const restricted=await readLearningEvents(ctx);
   expect(restricted).toEqual({commercial:[],improvements:[],recurring:[],standards:[]});
   expect(ctx.scores).not.toHaveBeenCalled();expect(ctx.programme).not.toHaveBeenCalled();
   ctx.profile.permissions='ALL';
   ctx.profile.frontDeskOnly=true;
   await readLearningEvents(ctx);
   delete ctx.profile.frontDeskOnly;
   ctx.profile.properties=['other'];
   await readLearningEvents(ctx);
   expect(ctx.scores).not.toHaveBeenCalled();expect(ctx.programme).not.toHaveBeenCalled();
   ctx.profile.properties='ALL';
   ctx.scores=async()=>{throw Error('private data')};
   const output=await readLearningEvents(ctx);
   expect(output.recurring[0].value).toContain('unavailable');
   expect(output.improvements[0].value).toBe('No entries');
   expect(JSON.stringify(output)).not.toContain('private data');
 });
 it('never infers missing counters from a historic preflight percentage or free text',async()=>{
   const ctx=context();
   ctx.scores=async()=>[{date:'2027-01-12',status:'CLOSED',items:[
     {key:'preflight',credit:0.5,detail:'1/2 ready on time'}]} as HouseDayScore];
   expect((await readLearningEvents(ctx)).recurring[0].value).toBe('Unconfirmed');
   ctx.scores=async()=>[{date:'2027-01-12',status:'CLOSED',items:[
     {key:'preflight',credit:0.5,units:{missed:1}}]} as HouseDayScore];
   expect((await readLearningEvents(ctx)).recurring[0].value).toBe('1 missed');
 });
 it('uses only closed scorecard units, separates birthday misses, and shows partial coverage',async()=>{
   const ctx=context();
   const day={date:'2027-01-12',status:'CLOSED',items:[
     {key:'preflight',credit:0.5,units:{missed:1,due:2}},{key:'birthday',credit:0,units:{missed:1}}
   ]} as HouseDayScore;
   ctx.scores=async()=>[day,{...day,date:'2027-01-13',status:'LIVE'},
      {...day,date:'2027-01-14',items:[]},{...day,date:'2027-01-08'}];
   const r=await readLearningEvents(ctx);
   expect(r.recurring.map(i=>i.value)).toEqual(['1 of 2 missed','1 missed']);
   expect(r.recurring[0].detail).toContain('1/7 days');
   expect(r.recurring[0].prior).toBe('1 of 2 missed');
   ctx.profile.permissions=['REPORT_EVENT_VIEW','TOOLS_REPORTS','REPORT_FINANCE_VIEW','REPORT_GUEST_VIEW','REPORT_OPERATIONS_VIEW','HOUSE_OVERVIEW_VIEW','GUEST_CASE_VIEW','OWNER_FINANCIAL_PULSE'];
   const limited=await readLearningEvents(ctx);
   expect(limited.recurring).toHaveLength(1);
   expect(limited.recurring[0].title).toContain('Event');
 });
});
