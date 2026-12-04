import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {seedRuntime} from '@/simulator/seed';
import {operatingDateFor} from '@/domain/operating-day';
const m=vi.hoisted(()=>({date:'2026-10-27',sourceDate:'2026-10-27',unavailable:false}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic',role:'Reception',active:true},verification:'AUTHENTICATED',profile:{id:'synthetic',permissions:['DAILY_BRIEFING','FRONT_DESK_VIEW'],properties:['8335835769864192']}})}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:{...seedRuntime,operatingDate:m.date},addAudit:vi.fn()})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:{scheduleAssignments:[],people:[],calendarEvents:[],maintenanceTickets:[],eventPlans:[]}})}));
vi.mock('@/components/GuestIssueCapture311',()=>({default:()=>null}));
vi.mock('@/components/FrontDeskExceptionControls311',()=>({default:()=>null}));
vi.mock('@/components/NoShowSourceContext',()=>({default:()=>null}));
vi.mock('@/lib/use-cloudbeds-work-state',()=>({useCloudbedsWorkState:()=>({work:{},sync:{status:'SYNCED'},setWork:vi.fn()})}));
vi.mock('@/lib/use-programming-checks',()=>({useProgrammingChecks:()=>({state:{},status:'SYNCED'})}));
vi.mock('@/components/DailyBriefNarrative',()=>({DailyBriefNarrative:({date}:any)=><div data-brief-date={date}/> }));
import FrontDeskCommand311 from '@/components/FrontDeskCommand311';
import {TodayContextPanel,HouseProgrammingPanel} from '@/components/HouseTodayPanels';
import {TomorrowLookAhead} from '@/components/TomorrowLookAheadBridge';
let view:ReactTestRenderer|undefined;
const text=(node:any):string=>typeof node==='string'?node:(node?.children??[]).map(text).join('');
const context=()=>view!.root.findByType(TodayContextPanel);
const assertDate=()=>{expect(context().props.operatingDate).toBe(m.date);const dateCell=context().findByProps({'aria-label':'Open Daily House Brief'});expect(text(dateCell)).toContain(new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',weekday:'long',day:'2-digit',month:'long',year:'numeric'}).format(new Date(`${m.date}T12:00:00-06:00`)).toUpperCase());};
beforeEach(()=>{m.date='2026-10-27';m.sourceDate=m.date;m.unavailable=false;vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-27T20:00:00Z'));vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{setInterval:vi.fn(()=>1),clearInterval:vi.fn()});vi.stubGlobal('fetch',vi.fn(async(url:string)=>{if(m.unavailable)return Response.json({ok:false,error:'Synthetic unavailable'},{status:503});if(url.endsWith('/today'))return Response.json({ok:true,date:m.sourceDate,asOf:'2026-10-27T20:00:00Z',counts:{arrivals:9,departures:12,pendingArrivalUnits:5,pendingDepartureUnits:10}});if(url.endsWith('/operations'))return Response.json({ok:true,date:m.sourceDate,sourceFreshness:'LIVE',housekeepingAvailable:true,turnover:[],arrivalReadiness:[],counts:{}});if(url.endsWith('/guest-intelligence'))return Response.json({ok:true,date:m.sourceDate,birthdays:[],upcomingBirthdays:[],birthdayHorizonDays:7});return Response.json({ok:false},{status:503});}));});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.useRealTimers();vi.unstubAllGlobals();});
const mount=async()=>{await act(async()=>{view=create(<FrontDeskCommand311/>)});};
describe('Front Desk bounded loading feedback',()=>{
 const normalPms=()=>Response.json({ok:true,date:m.date,asOf:'2026-10-27T20:00:00Z',property:{id:'8335835769864192'},sync:{syncedAt:'2026-10-27T20:00:00Z'},counts:{arrivals:9,departures:12,pendingArrivalUnits:5,pendingDepartureUnits:10}});
 const tick=async()=>act(async()=>{for(const [fn,ms]of vi.mocked(window.setInterval).mock.calls)if(ms===60000)(fn as ()=>void)()});
 it('retains original PMS confirmation and date after a failed refresh, then retries using the existing reads',async()=>{
  const original=fetch;let mode=200;
  vi.stubGlobal('fetch',vi.fn((url:any,init:any)=>String(url).split('?')[0].endsWith('/today')?Promise.resolve(mode===200?normalPms():Response.json({ok:false,error:'Synthetic read failed'},{status:mode})):original(url,init)));
  await mount();expect(context().props.pms?.counts.arrivals).toBe(9);mode=503;await tick();expect(context().props.pms?.sync.syncedAt).toBe('2026-10-27T20:00:00Z');expect(context().props.pmsFailed).toBe(true);assertDate();
  expect(JSON.stringify(view!.toJSON())).toContain('Live house context refresh unavailable');
  mode=200;await act(async()=>view!.root.findAllByType('button').find(b=>b.children.includes('Retry'))!.props.onClick());expect(context().props.pmsFailed).toBe(false);assertDate();
  mode=403;await tick();expect(context().props.pms).toBeNull();assertDate();expect(JSON.stringify(view!.toJSON())).toContain('Live house context unavailable');
 });
 it('never hides the date or Brief behind a slow PMS read and cancels obsolete refreshes',async()=>{
  const original=fetch;let complete!:(r:Response)=>void;
  const signals:AbortSignal[]=[];
  vi.stubGlobal('fetch',vi.fn((url:any,init:any)=>String(url).split('?')[0].endsWith('/today')?new Promise<Response>((done,reject)=>{complete=done;signals.push(init.signal);init.signal.addEventListener('abort',()=>reject(init.signal.reason))}):original(url,init)));
  await mount();assertDate();await tick();await tick();expect(signals.slice(0,-1).every(signal=>signal.aborted)).toBe(true);expect(signals.at(-1)?.aborted).toBe(false);
  await act(async()=>complete(normalPms()));expect(context().props.pms?.counts.arrivals).toBe(9);assertDate();
 });
 it('aborts obsolete Front Desk reads when the view closes',async()=>{
  const original=fetch;let signal:AbortSignal|undefined;
  vi.stubGlobal('fetch',vi.fn((url:any,init:any)=>String(url).split('?')[0].endsWith('/today')?new Promise<Response>((_,reject)=>{signal=init?.signal;signal?.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')))}):original(url,init)));
  await mount();await act(async()=>view!.unmount());view=undefined;expect(signal?.aborted).toBe(true);
 });
 it('ends a hanging Front Desk read at 45 seconds with visible retry feedback',async()=>{
  vi.spyOn(AbortSignal,'timeout').mockImplementation(ms=>{const c=new AbortController();setTimeout(()=>c.abort(new DOMException('Timed out','TimeoutError')),ms);return c.signal;});
  const original=fetch;vi.stubGlobal('fetch',vi.fn((url:any,init:any)=>String(url).split('?')[0].endsWith('/today')?new Promise<Response>((_,reject)=>init?.signal?.addEventListener('abort',()=>reject(init.signal.reason))):original(url,init)));
  await mount();await act(async()=>{await vi.advanceTimersByTimeAsync(45000)});assertDate();expect(JSON.stringify(view!.toJSON())).toContain('Live house context unavailable');expect(view!.root.findAllByType('button').some(b=>b.children.includes('Retry'))).toBe(true);vi.restoreAllMocks();
 });
});

describe('Front Desk date and Brief use the canonical operating day',()=>{
 it.each([false,true])('preserves the same visible date and click target with unavailable sources=%s',async unavailable=>{m.unavailable=unavailable;await mount();assertDate();await act(async()=>context().props.onOpenBrief());expect(view!.root.findByProps({'data-brief-date':m.date})).toBeTruthy();});
 it('ignores stale PMS and queue dates and labels their Context values unavailable',async()=>{m.sourceDate='2026-10-26';await mount();assertDate();expect(context().props.pms).toBeNull();expect(context().props.workQueue).toBeNull();expect(context().props.guestIntel).toBeNull();expect(context().props.pmsFailed).toBe(true);expect(context().props.workQueueAttempted).toBe(true);expect(context().props.guestIntelFailed).toBe(true);expect(text(context())).toContain('PMS unavailable');expect(context().props.frontDeskFlows).toBeNull();await act(async()=>context().props.onOpenBrief());expect(view!.root.findByProps({'data-brief-date':m.date})).toBeTruthy();expect(view!.root.findByType(HouseProgrammingPanel).props.operatingDate).toBe(m.date);expect(view!.root.findByType(TomorrowLookAhead).props.baseDate).toBe(m.date);});
 it('tracks the existing 07:00 Mexico City rollover rather than midnight or device time',async()=>{
  vi.setSystemTime(new Date('2026-10-27T12:59:59Z'));m.date=operatingDateFor();expect(m.date).toBe('2026-10-26');await mount();assertDate();await act(async()=>context().props.onOpenBrief());expect(view!.root.findByProps({'data-brief-date':m.date})).toBeTruthy();
  vi.setSystemTime(new Date('2026-10-27T13:00:00Z'));m.date=operatingDateFor();m.sourceDate=m.date;expect(m.date).toBe('2026-10-27');await act(async()=>view!.update(<FrontDeskCommand311/>));assertDate();await act(async()=>context().props.onOpenBrief());expect(view!.root.findByProps({'data-brief-date':m.date})).toBeTruthy();
 });
});
