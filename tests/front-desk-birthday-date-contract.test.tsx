import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {birthdayCalendarDate} from '@/domain/birthday-activation';
import {operatingDateFor} from '@/domain/operating-day';
import {birthdayView,type BirthdaySnapshot} from '@/domain/front-desk-birthdays';
import {useBirthdayCalendarDate,useFrontDeskBirthdays} from '@/lib/use-front-desk-birthdays';
import {seedRuntime} from '@/simulator/seed';
const m=vi.hoisted(()=>({operatingDate:'2026-10-27',id:'synthetic-owner',permissions:'ALL' as string[]|'ALL',properties:['8335835769864192'],verification:'AUTHENTICATED',condition:null as any}));
// Render real navigation targets without mounting Next's browser-only intersection effects.
vi.mock('next/link',()=>({default:({children,prefetch,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:m.id,role:'Owner',active:true},verification:m.verification,profile:{id:m.id,permissions:m.permissions,properties:m.properties}})}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:{...seedRuntime,operatingDate:m.operatingDate},addAudit:vi.fn()})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:{scheduleStatus:'DRAFT',scheduleAssignments:[],people:[],calendarEvents:[],maintenanceTickets:[],eventPlans:[]}})}));
vi.mock('@/components/GuestIssueCapture311',()=>({default:()=>null}));
vi.mock('@/components/FrontDeskExceptionControls311',()=>({default:()=>null}));
vi.mock('@/components/NoShowSourceContext',()=>({default:()=>null}));
vi.mock('@/lib/use-cloudbeds-work-state',()=>({useCloudbedsWorkState:()=>({work:{},sync:{status:'SYNCED'},setWork:vi.fn()})}));
vi.mock('@/lib/use-programming-checks',()=>({useProgrammingChecks:()=>({state:{},status:'SYNCED'})}));
vi.mock('@/components/DailyBriefNarrative',()=>({DailyBriefNarrative:({date}:any)=><div data-brief-date={date}/>}));
vi.mock('@/components/FrontDeskGuestExperience',()=>({FrontDeskGuestExperience:({children,snapshot}:{children:React.ReactNode;snapshot:unknown})=>{m.condition=snapshot;return <>{children}</>}}));
import FrontDeskCommand311 from '@/components/FrontDeskCommand311';
import {TodayContextPanel,HouseProgrammingPanel} from '@/components/HouseTodayPanels';
import {TomorrowLookAhead} from '@/components/TomorrowLookAheadBridge';
import {BirthdayPlanningPanel} from '@/components/BirthdayPlanningBridge';

const guest=(date:string,name='Synthetic Birthday',days=0)=>({reservationID:'synthetic-stay-'+name,guestID:'synthetic-guest-'+name,guestName:name,birthDate:'2000-'+date.slice(5),birthdayDate:date,birthdayInDays:days,checkIn:'2026-10-25',checkOut:'2026-11-02',status:'checked_in',birthdayToday:days===0});
const snapshot=(date=birthdayCalendarDate(new Date().toISOString()),extra:Partial<BirthdaySnapshot>={}):BirthdaySnapshot=>({ok:true,date,birthdays:[guest(date)] as never,upcomingBirthdays:[guest(date),guest('2026-10-29','Synthetic Next Day',1)] as never,birthdayHorizonDays:7,dobSync:{status:'COMPLETE',lastConfirmedAt:new Date().toISOString(),quality:{birthdays:{status:'COMPLETE',populationComplete:true,unresolved:0}}},guestDataCoverage:{birthdayAlertsComplete:true,populationComplete:true},...extra});
let view:ReactTestRenderer|undefined,last:ReturnType<typeof useFrontDeskBirthdays>,date:string;
function CalendarProbe(){date=useBirthdayCalendarDate();last=useFrontDeskBirthdays(date);return <span>{date}:{last.phase}</span>}
const tick=async(ms:number)=>act(async()=>{await vi.advanceTimersByTimeAsync(ms)});
const mount=async(node=<CalendarProbe/>)=>act(async()=>{view=create(node)});
const text=(node:any):string=>typeof node==='string'?node:(node?.children??[]).map(text).join('');
beforeEach(()=>{
 m.operatingDate='2026-10-27';m.id='synthetic-owner';m.permissions='ALL';m.properties=['8335835769864192'];m.verification='AUTHENTICATED';
 vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-28T07:00:00Z'));
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{setInterval,clearInterval,addEventListener:vi.fn(),removeEventListener:vi.fn()});
 vi.spyOn(AbortSignal,'timeout').mockImplementation(ms=>{const c=new AbortController();setTimeout(()=>c.abort(new DOMException('Request timed out','TimeoutError')),ms);return c.signal});
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.includes('guest-intelligence')?Response.json(snapshot()):Response.json({ok:false},{status:503})));
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.restoreAllMocks();vi.useRealTimers();vi.unstubAllGlobals()});

describe('Front Desk birthday calendar contract',()=>{
 it('advances the Mexico City clock at midnight without changing the operating day',async()=>{
  vi.setSystemTime(new Date('2026-10-28T05:59:59.750Z'));
  await mount(<FrontDeskCommand311/>);
  const context=view!.root.findByType(TodayContextPanel);
  expect(text(context)).toContain('Mexico City · 23:59');
  await tick(250);
  expect(text(context)).toContain('Mexico City · 00:00');
  expect(context.props.operatingDate).toBe('2026-10-27');
 });
 it.each([
  ['2026-10-27T23:59:00-06:00','2026-10-27','2026-10-27'],
  ['2026-10-28T00:01:00-06:00','2026-10-27','2026-10-28'],
  ['2026-10-28T06:59:00-06:00','2026-10-27','2026-10-28'],
  ['2026-10-28T07:00:00-06:00','2026-10-28','2026-10-28']
 ])('keeps operational and birthday dates distinct at %s',async(instant,operating,birthday)=>{
  vi.setSystemTime(new Date(instant));m.operatingDate=operatingDateFor();expect(m.operatingDate).toBe(operating);
  await mount(<FrontDeskCommand311/>);
  const context=view!.root.findByType(TodayContextPanel),lookAhead=view!.root.findByType(TomorrowLookAhead);
  expect(context.props.operatingDate).toBe(operating);expect(context.props.birthdayCalendarDate).toBe(birthday);
  expect(context.props.guestIntel?.date).toBe(birthday);expect(context.props.guestIntel?.birthdays[0].guestName).toBe('Synthetic Birthday');
  expect(text(context)).toContain('Birthday calendar date · '+birthday);expect(text(context)).not.toContain('Operating date ·');
  expect(text(context)).toContain('Mexico City · '+instant.slice(11,16));
  expect(view!.root.findByType(HouseProgrammingPanel).props.operatingDate).toBe(operating);
  expect(lookAhead.props.baseDate).toBe(operating);expect(lookAhead.props.birthdayBaseDate).toBe(birthday);
  expect(view!.root.findByType(BirthdayPlanningPanel).props.calendarDate).toBe(birthday);
  await act(async()=>context.props.onOpenBrief());expect(view!.root.findByProps({'data-brief-date':operating})).toBeTruthy();
 });
 it('keeps valid control metadata during a weak refresh while accepting the new PMS counts',async()=>{vi.setSystemTime(new Date('2026-10-28T18:00:00Z'));m.operatingDate='2026-10-28';let complete=true;const condition={condition:{state:'CURRENT',asOf:new Date().toISOString(),source:'Synthetic controls',data:{condition:'STABLE',dataHealth:'COMPLETE',tone:'CLEAR',reason:'Synthetic',controls:{pmsStatus:'LIVE',exceptions:{active:0,critical:0},maintenance:{active:0,critical:0},event:{recorded:0,required:15,atRisk:0,blockers:0},turnover:{total:0,atRisk:0,inspectionDue:0},blockedBeds:0}}},priorities:{state:'UNAVAILABLE',asOf:null,source:'Synthetic',data:null}};vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.includes('/cloudbeds/today')?Response.json({ok:true,date:m.operatingDate,asOf:new Date().toISOString(),property:{id:'8335835769864192'},counts:{arrivals:complete?3:4,departures:2},housekeeping:[],inHouse:[],arrivals:[],departures:[],houseCondition:complete?condition:null}):url.includes('guest-intelligence')?Response.json(snapshot()):Response.json({ok:false},{status:503})));await mount(<FrontDeskCommand311/>);expect(vi.mocked(fetch).mock.calls.filter(([url])=>String(url).includes('houseCondition=1'))).toHaveLength(1);expect(m.condition?.condition.state).toBe('CURRENT');complete=false;await tick(60000);expect(m.condition?.condition.state).toBe('LAST_CONFIRMED');expect(m.condition?.condition.asOf).toBe(condition.condition.asOf);expect(view!.root.findByType(TodayContextPanel).props.frontDeskFlows.arrivals).toBe(4);m.id='synthetic-second';await act(async()=>view!.update(<FrontDeskCommand311/>));expect(m.condition).toBeNull();complete=true;await tick(60000);expect(m.condition?.condition.state).toBe('CURRENT')});
 it('advances an open tab at midnight and rejects a delayed prior-day response',async()=>{
  vi.setSystemTime(new Date('2026-10-27T23:59:59-06:00'));let oldResolve:(r:Response)=>void=()=>{};
  const old=snapshot('2026-10-27');
  vi.stubGlobal('fetch',vi.fn((url:string)=>url.includes('retained')?Promise.resolve(Response.json(snapshot())):birthdayCalendarDate(new Date().toISOString())==='2026-10-27'?new Promise<Response>(r=>{oldResolve=r}):Promise.resolve(Response.json(snapshot()))));
  await mount();expect(date).toBe('2026-10-27');await tick(1000);expect(date).toBe('2026-10-28');expect(last.value?.date).toBe('2026-10-28');
  await act(async()=>oldResolve(Response.json(old)));expect(last.value?.date).toBe('2026-10-28');expect(last.phase).toBe('CURRENT');
 });
 it('keeps a valid birthday snapshot at the 07:00 operating rollover',async()=>{
  vi.setSystemTime(new Date('2026-10-28T06:59:59-06:00'));await mount(<FrontDeskCommand311/>);
  const before=view!.root.findByType(TodayContextPanel).props.guestIntel;
  const reads=vi.mocked(fetch).mock.calls.filter(([url])=>String(url).includes('guest-intelligence')).length;
  await tick(1000);m.operatingDate=operatingDateFor();await act(async()=>view!.update(<FrontDeskCommand311/>));
  const context=view!.root.findByType(TodayContextPanel);expect(context.props.operatingDate).toBe('2026-10-28');expect(context.props.guestIntel).toBe(before);
  expect(vi.mocked(fetch).mock.calls.filter(([url])=>String(url).includes('guest-intelligence'))).toHaveLength(reads);
 });
 it('retains the correct birthday date during the next periodic source refresh',async()=>{
  await mount();await tick(60000);expect(date).toBe('2026-10-28');expect(last.value?.date).toBe(date);expect(last.phase).toBe('CURRENT');
 });
 it('reconciles midnight after a suspended tab is shown again',async()=>{
  vi.setSystemTime(new Date('2026-10-27T23:59:59-06:00'));await mount();
  vi.setSystemTime(new Date('2026-10-28T08:00:00Z'));
  const callback=vi.mocked(window.addEventListener).mock.calls.find(([event])=>event==='pageshow')![1] as ()=>void;
  await act(async()=>callback());expect(date).toBe('2026-10-28');expect(last.value?.date).toBe(date);
 });
 it('preserves exact source confirmation time despite delayed arrival and expires at ten minutes',async()=>{
  const stamp=new Date(Date.now()-595000).toISOString(),row=snapshot(undefined,{dobSync:{status:'COMPLETE',lastConfirmedAt:stamp}});
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json(row)));await mount();expect(last.confirmedAt).toBe(stamp);await tick(5001);expect(last.phase).toBe('EXPIRED');expect(last.value).toBeNull();
 });
 it.each(['property','permission','identity','session'])('clears private data on unauthorized %s transition',async(kind)=>{
  await mount();expect(last.value).not.toBeNull();
  if(kind==='property')m.properties=['OTHER'];if(kind==='permission')m.permissions=[];if(kind==='identity'){m.id='unauthorized-next';m.permissions=[]}if(kind==='session')m.verification='UNAVAILABLE';
  await act(async()=>view!.update(<CalendarProbe/>));expect(last.value).toBeNull();expect(last.phase).toBe('RESTRICTED');
 });
 it('keeps known birthdays when the birthday slice is complete but the overall roster is partial',()=>{
  const row=snapshot(undefined,{dobSync:{status:'PARTIAL',lastConfirmedAt:new Date().toISOString(),quality:{birthdays:{status:'COMPLETE',populationComplete:true,unresolved:0}}},guestDataCoverage:{birthdayAlertsComplete:false,populationComplete:false}});
  const result=birthdayView(row,row.date,Date.now(),'SUCCESS');expect(result.phase).toBe('INCOMPLETE');expect(result.value?.birthdays).toHaveLength(1);expect(result.message).toContain('additional birthdays may be unconfirmed');
 });
 it('preserves confirmed today entries even when the upcoming slice is empty',()=>{
  const row=snapshot(undefined,{upcomingBirthdays:[],guestDataCoverage:{birthdayAlertsComplete:false}});
  expect(birthdayView(row,row.date,Date.now(),'SUCCESS')).toMatchObject({phase:'INCOMPLETE',value:{birthdays:row.birthdays}});
 });
 it('shows a partial positive birthday in Context without a false absence elsewhere',async()=>{
  const row=snapshot(undefined,{upcomingBirthdays:[],dobSync:{status:'PARTIAL',lastConfirmedAt:new Date().toISOString(),quality:{birthdays:{status:'COMPLETE',populationComplete:true,unresolved:0}}},guestDataCoverage:{birthdayAlertsComplete:false,populationComplete:false}});
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.includes('guest-intelligence')?Response.json(row):Response.json({ok:false},{status:503})));
  await mount(<FrontDeskCommand311/>);expect(text(view!.root.findByType(TodayContextPanel))).toContain('1 birthday today');expect(text(view!.root)).toContain('additional birthdays may be unconfirmed');expect(text(view!.root)).not.toContain('No birthday occurs during a scheduled stay');
 });
 it('qualifies complete birthday-slice zero independently of incomplete DOB roster coverage',()=>{
  const row=snapshot(undefined,{birthdays:[],upcomingBirthdays:[],dobSync:{status:'PARTIAL',lastConfirmedAt:new Date().toISOString(),quality:{birthdays:{status:'COMPLETE',populationComplete:true,unresolved:0}}},guestDataCoverage:{birthdayAlertsComplete:false,populationComplete:false}});
  const assessed=birthdayView(row,row.date,Date.now(),'SUCCESS');expect(assessed).toMatchObject({phase:'INCOMPLETE',value:{birthdays:[],upcomingBirthdays:[]}});expect(assessed.message).toContain('zero does not prove every guest DOB is known');
 });
 it('uses the equivalent canonical birthday observation in Overview and Front Desk',()=>{
  const row=snapshot(),props={operatingDate:m.operatingDate,pms:null,pmsFailed:true,weather:null,weatherFailed:true,guestIntel:row,guestIntelFailed:false,workQueue:null,workQueueAttempted:true,workState:{},blockedUnitIDs:new Set<string>()};
  const overview=renderToStaticMarkup(<TodayContextPanel {...props}/>),front=renderToStaticMarkup(<TodayContextPanel {...props} dateLabelBasis="operating" birthdayCalendarDate={row.date}/>);
  for(const html of [overview,front]){expect(html).toContain('1 birthday today');expect(html).toContain('Synthetic Birthday');expect(html).not.toContain('No birthday alert')}
 });
 it('retains only same-calendar-day confirmation after failure and rejects old-day evidence',async()=>{
  const row=snapshot();let full=0;vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.includes('retained')?Response.json(row):++full===1?Response.json(row):Response.json({ok:false},{status:503})));
  await mount();await tick(60000);expect(last.phase).toBe('LAST_CONFIRMED');expect(last.value?.date).toBe(date);
  vi.setSystemTime(new Date('2026-10-29T00:00:00-06:00'));const callback=vi.mocked(window.addEventListener).mock.calls.find(([event])=>event==='focus')![1] as ()=>void;await act(async()=>callback());
  expect(date).toBe('2026-10-29');expect(last.value).toBeNull();expect(last.phase).toBe('UNAVAILABLE');
 });
});

describe('mixed-date Tomorrow Look-Ahead',()=>{
 const tools={calendarEvents:[{id:'synthetic-operating-tomorrow',title:'Synthetic calendar October 28',date:'2026-10-28',status:'PUBLISHED',type:'ACTIVITY',start:'20:00',end:'22:00',owner:'Synthetic operator',location:'Rooftop'}]} as any;
 it('keeps programming on operating tomorrow and birthdays on calendar tomorrow',()=>{
  const html=renderToStaticMarkup(<TomorrowLookAhead tools={tools} baseDate="2026-10-27" birthdayBaseDate="2026-10-28" guestIntel={snapshot() as any} guestFailed={false}/>);
  expect(html).toContain('Synthetic calendar October 28');expect(html).toContain('Programming · 2026-10-28 / Birthdays · 2026-10-29');expect(html).toContain('Synthetic Next Day');expect(html).not.toContain('🎂 Synthetic Birthday');
 });
 it('never uses a wrong-date source for birthday tomorrow',()=>{
  const html=renderToStaticMarkup(<TomorrowLookAhead tools={{calendarEvents:[]} as any} baseDate="2026-10-27" birthdayBaseDate="2026-10-28" guestIntel={snapshot('2026-10-27') as any} guestFailed={true}/>);
  expect(html).not.toContain('Synthetic Next Day');expect(html).toContain('birthday feed unavailable');
 });
 it('never claims complete birthday absence from an incomplete source',()=>{
  const html=renderToStaticMarkup(<TomorrowLookAhead tools={{calendarEvents:[]} as any} baseDate="2026-10-27" birthdayBaseDate="2026-10-28" birthdayIncomplete guestIntel={snapshot(undefined,{birthdays:[],upcomingBirthdays:[]}) as any} guestFailed={false}/>);
  expect(html).toContain('birthday evidence incomplete');expect(html).not.toContain('no stay');expect(html).not.toContain('or birthday stay tomorrow.');
 });
 it('keeps shared Overview markup unchanged when the new Front Desk date option is absent',()=>{
  const a=renderToStaticMarkup(<TomorrowLookAhead tools={tools} baseDate="2026-10-28" guestIntel={snapshot() as any} guestFailed={false}/>),b=renderToStaticMarkup(<TomorrowLookAhead tools={tools} baseDate="2026-10-28" birthdayBaseDate="2026-10-28" guestIntel={snapshot() as any} guestFailed={false}/>);
  expect(a).toBe(b);expect(a).not.toContain('Programming ·');
 });
});
