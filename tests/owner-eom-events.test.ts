import {beforeEach,describe,expect,it,vi} from 'vitest';
import {masterAccessProfile} from '@/config/access/permissions';
import {buildActivityReport} from '@/domain/activity-performance';
import {linkPublishedActivities} from '@/domain/activity-publication';
import {briefingKey} from '@/domain/event-board';
import {programmingScope} from '@/domain/frontdesk-programming';
import type {EomContext,EomSection} from '@/domain/owner-eom';
import {reportingDates} from '@/domain/reporting-period';
import type {CalendarEvent,EventPlan,EventSuccessMeasure,ToolsState} from '@/domain/tools';
import {changeCalendar} from '@/server/calendar-change';
import {ownerEvents} from '@/server/owner-eom-events';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';

const deps=vi.hoisted(()=>({tools:vi.fn(),briefs:vi.fn()}));
vi.mock('@/server/house-store',()=>({readSharedDocumentFields:deps.tools,readSharedDocumentFieldsMany:deps.briefs}));

const from='2026-12-01',to='2026-12-31',date='2026-12-11';
const ctx=(sales:[string,number][]=[]):EomContext=>({
  period:'2026-12',from,to,dates:reportingDates(from,to),now:new Date('2027-01-03T17:00:00Z'),
  profile:masterAccessProfile,role:'Owner',userId:'private-id',nights:Promise.resolve(new Map(sales)),
});
const listing=(id:string,patch:Partial<CalendarEvent>={}):CalendarEvent=>({
  id,date,title:'Trivia',type:'ACTIVITY',status:'PUBLISHED',start:'20:00',end:'22:00',owner:'private-lead',
  location:'private-room',guestFacing:true,...patch,
});
const plan=(eventId:string,patch:Partial<EventPlan>={}):EventPlan=>({
  eventId,id:'plan-'+eventId,status:'PUBLISHED',notes:'private-notes',guestPromise:'',intention:'',
  dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],...patch,
});
const metric=(section:EomSection,label:string)=>section.metrics.find(row=>row.label===label);
function save(calendarEvents:CalendarEvent[],eventPlans:EventPlan[]=[]){
  deps.tools.mockResolvedValue({scope:'tools',state:{calendarEvents,eventPlans}});
}
const measure=(name:string,actual:number):EventSuccessMeasure=>({
  name,id:name,unit:'MXN',measurementScope:'OCCURRENCE',metric:'manual',actual,explanation:'private',
  actualSource:'private-source',actualActor:'private-actor',actualRecordedAt:'2026-12-12T06:00:00Z',actualVerification:'VERIFIED_MANUAL',
});
const debrief={worked:'private-win',surprised:'private-surprise',improve:'private-problem',nextChange:'private-change',
  improvementOwner:'private-lead',standardRevision:'private-reason',standardRevisionNeeded:true};
beforeEach(()=>{vi.resetAllMocks();deps.briefs.mockResolvedValue(new Map())});

describe('Owner EOM programme',()=>{
  it('uses the single published month for actuals, checks and debriefs, and never exports private fields',async()=>{
    save([listing('a'),listing('b',{type:'EVENT',date:to}),listing('c'),listing('draft',{status:'DRAFT'}),
      listing('old',{date:'2026-11-30'}),listing('later',{date:'2027-01-01'}),listing('deleted',{recurrenceArchived:true})],
      [plan('a',{debrief,performance:{participants:20,eventRevenue:350,commissionAmount:100},
        departmentWork:[{id:'one',department:'Bar',task:'private',status:'DONE'},{id:'two',department:'Bar',task:'private',status:'OPEN'}],
        successMeasures:[measure('Total event revenue',500),measure('Total event costs',750)]}),
       plan('b',{performance:{participants:0,eventRevenue:0},debrief:{...debrief,improvementOwner:'',standardRevisionNeeded:false}}),
       plan('c',{performance:{spotsSold:20,ticketPrice:10}}),plan('later',{debrief,performance:{participants:500}}),
       plan('old',{debrief,performance:{eventRevenue:6000}})]);
    const [events,learning]=await ownerEvents(ctx([[date,10000]]));
    expect(events.headline.value).toBe('3');
    expect(metric(events,'Recorded attendances')).toMatchObject({value:'20',note:'2 / 3 listings recorded',partial:true});
    expect(metric(events,'Required checks done')).toMatchObject({value:'1 / 2',partial:true});
    expect(metric(events,'Event revenue')).toMatchObject({value:'MX$500.00',partial:true});
    expect(metric(events,'Event profit')).toMatchObject({value:'MX$-250.00',partial:true});
    expect(learning.headline).toMatchObject({value:'2 / 3',note:'1 complete · 1 missing'});
    expect(metric(learning,'Changes with an owner')?.value).toBe('1 / 2');
    expect(metric(learning,'Standard reviews requested')?.value).toBe('1');
    expect(learning.recommendations?.map(r=>r.evidence)).toEqual([
      '1 of 2 proposals had an owner in the debrief.','2 of 3 published listings had a debrief.',
    ]);
    expect(JSON.stringify([events,learning])).not.toMatch(/private|2027|6000/);
    expect(deps.briefs).toHaveBeenCalledWith([programmingScope(date),programmingScope(to)],[briefingKey]);
  });
  it('ranks by average full night within kind, counts shared slots once, and honors NO GO',async()=>{
    save([listing('a',{recurrenceSeriesId:'a',title:'Old title'}),listing('b',{start:'23:00',end:'01:00'}),
      listing('c',{date:'2026-12-12',recurrenceSeriesId:'a'}),listing('d',{date:'2026-12-13',title:'Karaoke'}),
      listing('e',{type:'EVENT',title:'Concert'}),listing('cancelled',{title:'No show'}),
      listing('missing',{date:'2026-12-14',title:'Missing'}),listing('untimed',{start:'TBD'})]);
    const scope=programmingScope(date);
    deps.briefs.mockResolvedValue(new Map([[scope,{scope,state:{[briefingKey]:{
      a:{decision:{value:'GO',at:date+'T18:00:00-06:00'}},cancelled:{decision:{value:'NO GO',at:date+'T17:00:00-06:00'}},
    }}}]]));
    const [events]=await ownerEvents(ctx([[date,4000],['2026-12-12',6000],['2026-12-13',8000]]));
    expect(metric(events,'Lead decisions')?.value).toBe('1 GO · 1 NO GO');
    expect(metric(events,'Full-night bar sales')).toMatchObject({value:'5 / 7 listings',partial:true});
    expect(metric(events,'Activity · highest average')).toMatchObject({value:'MX$8,000.00',note:'Karaoke · 1 night'});
    expect(metric(events,'Activity · lowest average')).toMatchObject({value:'MX$5,000.00',note:'Trivia · 2 nights'});
    expect(metric(events,'Event · average')).toMatchObject({value:'MX$4,000.00',note:'Concert · 1 night'});
    expect(metric(events,'Event revenue')?.value).toBe('Unavailable');
    expect(JSON.stringify(events)).not.toMatch(/No show|Old title/);
  });
  it('matches Activity Performance when a cancelled date is restored and republished without a replacement',async()=>{
    const original={calendarEvents:[listing('a')],eventPlans:[plan('a')]} as ToolsState;
    const {state:cancelled}=changeCalendar(original,{action:'cancel',id:'a',date,confirmed:true,reason:'Venue unavailable'},
      {actorUserId:'test',actorName:'Demo',actorRole:'Owner',actorUserCode:'01'},new Date(date+'T11:00:00-06:00'),'unused');
    const transition=(before:ToolsState,status:'DRAFT'|'PUBLISHED')=>{
      const next=linkPublishedActivities(before,{...before,calendarEvents:before.calendarEvents.map(e=>({...e,status}))});
      expect(sharedToolsDenial(before,next,masterAccessProfile,{id:'test',displayName:'Demo',userCode:'01'})).toBeNull();
      return next;
    };
    const draft=transition(cancelled,'DRAFT'),published=transition(draft,'PUBLISHED');
    expect(published.calendarEvents[0].cancellation?.reason).toBe('Venue unavailable');
    const sales:[string,number][]=[[date,3200]];
    for(const state of [cancelled,draft,published]){
      save(state.calendarEvents,state.eventPlans);
      const [events]=await ownerEvents(ctx(sales));
      const report=buildActivityReport('month',date,'2027-01-03',state.calendarEvents,new Map(sales));
      expect(report.rankings).toHaveLength(state===published?1:0);
      expect(events.headline.value).toBe(String(report.rankings.length));
      expect(metric(events,'Activity · average')?.value).toBe(state===published?'MX$3,200.00':undefined);
    }
  });
  it('places 1 am starts in the previous service month only for ranking and preserves a real zero',async()=>{
    save([listing('a',{date:from,start:'01:00',end:'02:00',title:'Earlier'}),listing('b',{date:'2027-01-01',start:'01:00',end:'02:00',title:'Late show'}),
      listing('c',{date:'2027-01-01',start:'07:00',end:'08:00',title:'Morning'})],
      [plan('a',{performance:{participants:2}}),plan('b',{performance:{participants:30},debrief})]);
    const [events,learning]=await ownerEvents(ctx([['2026-11-30',100],[to,0],['2027-01-01',300]]));
    expect(events.headline.value).toBe('1');
    expect(metric(events,'Activity · average')).toMatchObject({value:'MX$0.00',note:'Late show · 1 night'});
    expect(metric(events,'Recorded attendances')?.value).toBe('2');
    expect(learning.headline.value).toBe('0 / 1');
    expect(metric(learning,'Changes proposed')).toBeUndefined();
  });
  it('does not present conflicting profit, estimated attendance or empty sources as real results',async()=>{
    save([listing('a',{expectedAttendance:42})],[plan('a',{successMeasures:[
      measure('Total event revenue',200),measure('Total event costs',100),measure('Event profit',190)]})]);
    const [events]=await ownerEvents(ctx());
    for(const label of ['Event profit','Recorded attendances','Nightly rankings'])expect(metric(events,label)?.value).toBe('Unavailable');
    save([]);
    const [empty,learning]=await ownerEvents(ctx());
    expect(empty.headline.value).toBe('0');
    expect(learning.headline.value).toBe('Unavailable');
    expect(learning.recommendations).toEqual([]);
  });
  it('blocks rankings on a failed brief read without discarding supported event outcomes',async()=>{
    save([listing('a')],[plan('a',{performance:{participants:0}})]);
    deps.briefs.mockRejectedValue(new Error('private-error'));
    const [events]=await ownerEvents(ctx([[date,5000]]));
    expect(metric(events,'Nightly rankings')?.value).toBe('Unavailable');
    expect(metric(events,'Recorded attendances')?.value).toBe('0');
    expect(JSON.stringify(events)).not.toMatch(/private|5,000/);
  });
  it('rejects duplicate event or plan identities and absent programme data',async()=>{
    save([listing('a'),listing('a')]);
    await expect(ownerEvents(ctx())).rejects.toThrow();
    save([listing('a')],[plan('a'),plan('a')]);
    await expect(ownerEvents(ctx())).rejects.toThrow();
    deps.tools.mockResolvedValue(null);
    await expect(ownerEvents(ctx())).rejects.toThrow();
  });
});

it('links only the next unambiguous date in the same activity series within the month, without inferring causality',async()=>{
  const series={recurrenceSeriesId:'a'};
  save([
    listing('a',{...series,date:'2026-12-01'}),listing('b',{date:'2026-12-02'}),
    listing('c',{...series,date:'2026-12-03',title:'Renamed'}),
    listing('d',{...series,date:'2026-12-05'}),listing('e',{...series,date:'2027-01-01'}),
  ],[
    plan('a',{debrief,performance:{participants:0}}),plan('b',{debrief,performance:{participants:50}}),
    plan('c',{debrief,performance:{participants:16}}),plan('d',{performance:{participants:14}}),
    plan('e',{debrief,performance:{participants:25}}),
  ]);
  const [,learning]=await ownerEvents(ctx());
  expect(metric(learning,'Follow-up debriefs')?.value).toBe('1 / 2');
  expect(metric(learning,'Repeat attendance')).toMatchObject({value:'1 higher · 1 lower · 0 unchanged',partial:false});
  expect(JSON.stringify(learning)).not.toContain('private');
  save([listing('a',series),listing('b',{...series,date:to}),listing('c',{...series,date:to})],[plan('a',{debrief})]);
  const [,ambiguous]=await ownerEvents(ctx());
  expect(metric(ambiguous,'Follow-up debriefs')).toBeUndefined();
});

it('does not disclose non-public titles and preserves ties',async()=>{
  save([listing('a',{guestFacing:false,title:'private-title'}),listing('b',{title:'Bingo'})]);
  const [events]=await ownerEvents(ctx([[date,100]]));
  expect(metric(events,'Activity · tied average')).toMatchObject({value:'MX$100.00'});
  expect(JSON.stringify(events)).not.toContain('private-');
});
