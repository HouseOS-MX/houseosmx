import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {seedRuntime} from '@/simulator/seed';
import {apapacho} from '@/config/properties/apapacho';
import {staffSourceFixture,staffProperty} from './helpers/staff-overview-fixture';
const m=vi.hoisted(()=>({date:'2026-11-03',permissions:'ALL' as string[]|'ALL',properties:['8335835769864192'],verification:'AUTHENTICATED',id:'synthetic-owner',controls:{} as Record<string,{status:string}>,source:null as unknown,pmsStatus:200,obstructions:[] as import('@/domain/cleaning-obstruction').CleaningObstructionView[]}));
// Render real navigation targets without mounting Next's browser-only intersection effects.
vi.mock('next/link',()=>({default:({children,prefetch,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:m.id,role:'Owner',active:true},verification:m.verification,profile:{id:m.id,permissions:m.permissions,properties:m.properties}})}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:{...seedRuntime,operatingDate:m.date,roomControls:m.controls,guestCases:[],cleaningObstructions:m.obstructions},addAudit:vi.fn()})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:{scheduleStatus:'DRAFT',scheduleAssignments:[],people:[],calendarEvents:[],maintenanceTickets:[],eventPlans:[]}})}));
vi.mock('@/components/GuestIssueCapture311',()=>({default:()=>null}));
vi.mock('@/components/FrontDeskExceptionControls311',()=>({default:()=>null}));
vi.mock('@/components/NoShowSourceContext',()=>({default:()=>null}));
vi.mock('@/lib/use-cloudbeds-work-state',()=>({useCloudbedsWorkState:()=>({work:{},sync:{status:'SYNCED'},setWork:vi.fn()})}));
vi.mock('@/lib/use-programming-checks',()=>({useProgrammingChecks:()=>({state:{},status:'SYNCED'})}));
vi.mock('@/components/DailyBriefNarrative',()=>({DailyBriefNarrative:()=>null}));
vi.mock('@/components/FrontDeskGuestExperience',()=>({FrontDeskGuestExperience:({children}:{children:React.ReactNode})=><>{children}</>}));
import FrontDeskCommand311 from '@/components/FrontDeskCommand311';
let view:ReactTestRenderer|undefined;
const stamp='2026-11-04T08:30:00.000Z';
const pms=()=>({...staffSourceFixture().today,date:'2026-11-04',asOf:stamp,property:{id:staffProperty},sync:{syncedAt:stamp,ageMs:0,freshness:'LIVE'},housekeeping:[{...staffSourceFixture().today.housekeeping[0],roomID:'syn-2',roomName:'2 - bed 1',roomOccupied:false,occupancyState:'VACANT',roomCondition:'clean'}]});
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date(stamp));m.date='2026-11-03';m.permissions='ALL';m.properties=[staffProperty];m.verification='AUTHENTICATED';m.controls={};m.id='synthetic-owner';
 m.source=pms();m.pmsStatus=200;m.obstructions=[];
 vi.stubGlobal('window',{setInterval,clearInterval,addEventListener:vi.fn(),removeEventListener:vi.fn()});
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.includes('/cloudbeds/today')?Response.json(m.pmsStatus===200?m.source:{ok:false},{status:m.pmsStatus}):Response.json({ok:false},{status:503})));
});
afterEach(async()=>{if(view){await act(async()=>view!.unmount());view=undefined}vi.useRealTimers();vi.unstubAllGlobals()});
const unitLabel=()=>view!.root.find(n=>n.type==='span'&&n.props['data-unit-id']==='syn-2').props['aria-label'];
const tile=(id:string)=>view!.root.findAll(n=>n.props['data-room-id']===id||n.type==='div'&&n.props['aria-label']?.startsWith(apapacho.rooms.find(r=>r.id===id)!.name+' ·'))[0];
describe('Front Desk physical map authority',()=>{
 it('keeps an active physical obstruction visible to Front Desk without raw GuestCase authority',async()=>{
  m.permissions=['FRONT_DESK_VIEW','HOUSE_MAP_VIEW','ROOM_OCCUPANCY_VIEW'];m.obstructions=[{id:'SYN-ISSUE',workId:'SYN-WORK',requirementId:'SYN-REQ',date:m.date,unitId:'syn-2',location:'Room 2 · Bed 1',reason:'GUEST_BELONGINGS',note:'Bag remains',status:'OPEN',version:1,reportedAt:stamp,reportedBy:'Synthetic Cleaner'}];
  await act(async()=>{view=create(<FrontDeskCommand311/>)});expect(tile('room-2')?.props['aria-label']).toBe('Room 2 · Front Desk review');expect(unitLabel()).toContain('Front Desk review · do not enter');expect(unitLabel()).toContain('House OS hold');expect(unitLabel()).not.toContain('Cloudbeds block');
 });
 it('keeps a vacant clean unit unverified across the date mismatch',async()=>{await act(async()=>{view=create(<FrontDeskCommand311/>)});expect(tile('room-2')?.props['aria-label']).toContain('UNKNOWN');expect(tile('room-2')?.props['aria-label']).not.toContain('READY');});
 it.each([['2026-11-04T05:59:59Z','2026-11-03','2026-11-03'],['2026-11-04T06:00:01Z','2026-11-03','2026-11-04'],['2026-11-04T12:59:59Z','2026-11-03','2026-11-04'],['2026-11-04T13:00:00Z','2026-11-04','2026-11-04']])('%s keeps the same physical states around midnight/07:00',async(at,houseDate,calendar)=>{
  vi.setSystemTime(new Date(at));m.date=houseDate;const s=pms();s.date=calendar;s.sync.syncedAt=at;s.asOf=at;s.housekeeping=apapacho.rooms.map((room,i)=>({...s.housekeeping[0],roomID:'syn-'+room.id,roomName:room.id.replace('room-','')+' - bed 1',roomOccupied:i%3===0,occupancyState:i%3===0?'OCCUPIED':'VACANT',roomBlocked:i===5}));m.source=s;
  await act(async()=>{view=create(<FrontDeskCommand311/>)});expect(view!.root.findAll(n=>Boolean(n.props['data-room-id']))).toHaveLength(27);expect(tile('room-1').props['aria-label']).toContain('OCCUPIED');expect(tile('room-6').props['aria-label']).toContain('BLOCKED');expect(tile('room-2').props['aria-label']).toContain('UNKNOWN');expect(tile('room-2').props['aria-label']).toContain('UNKNOWN');
 });
 it.each(['capability','property','session'] as const)('denies the map on %s loss before another read completes',async kind=>{
  await act(async()=>{view=create(<FrontDeskCommand311/>)});expect(tile('room-2')).toBeTruthy();if(kind==='capability')m.permissions=['FRONT_DESK_VIEW'];if(kind==='property')m.properties=['OTHER'];if(kind==='session')m.verification='UNAVAILABLE';await act(async()=>view!.update(<FrontDeskCommand311/>));expect(view!.root.findAll(n=>Boolean(n.props['data-room-id']))).toHaveLength(0);
 });
 it.each(['property','date','future','expired','incomplete'] as const)('%s source evidence shows a single map notice',async kind=>{
  const s=pms();if(kind==='property')s.property.id='OTHER';if(kind==='date')s.date='2026-11-02';if(kind==='future')s.sync.syncedAt='2026-11-04T09:00:00Z';if(kind==='expired')s.sync.syncedAt='2026-11-04T08:14:59Z';if(kind==='incomplete')s.counts.housekeepingAvailable=false;m.source=s;await act(async()=>{view=create(<FrontDeskCommand311/>)});expect(view!.root.findAll(n=>Boolean(n.props['data-room-id']))).toHaveLength(0);expect(JSON.stringify(view!.toJSON())).toContain('Current unit evidence is unconfirmed');
 });
 it('preserves current occupancy/blocks ahead of legacy READY and keeps House holds through a failed read',async()=>{
  m.controls={'room-2':{status:'READY'}};const s=pms();s.housekeeping[0].roomOccupied=true;s.housekeeping[0].occupancyState='OCCUPIED';m.source=s;await act(async()=>{view=create(<FrontDeskCommand311/>)});expect(tile('room-2').props['aria-label']).toContain('OCCUPIED');expect(tile('room-2').props['aria-label']).not.toContain('READY');
  m.controls={'room-2':{status:'SPECIAL_HOLD'}};m.pmsStatus=503;await act(async()=>{await vi.advanceTimersByTimeAsync(60000)});expect(tile('room-2').props['aria-label']).toBe('Room 2 · LAST_CONFIRMED');expect(unitLabel()).toContain('House OS hold');expect(unitLabel()).toContain('Last confirmed');expect(unitLabel()).not.toContain('Cloudbeds block');
 });
 it('recovers after refresh and accepts a genuinely newer physical state, never a stale cached occupancy',async()=>{
  await act(async()=>{view=create(<FrontDeskCommand311/>)});expect(tile('room-2').props['aria-label']).toContain('UNKNOWN');const s=pms();s.housekeeping[0].roomOccupied=true;s.housekeeping[0].occupancyState='OCCUPIED';s.sync.syncedAt='2026-11-04T08:31:00Z';m.source=s;await act(async()=>{await vi.advanceTimersByTimeAsync(60000)});expect(tile('room-2').props['aria-label']).toContain('OCCUPIED');m.pmsStatus=503;await act(async()=>{await vi.advanceTimersByTimeAsync(60000)});expect(tile('room-2').props['aria-label']).toContain('LAST_CONFIRMED');expect(JSON.stringify(view!.toJSON())).toContain('Last Cloudbeds count');expect(view!.root.findAllByProps({'data-state':'OCCUPIED'})).toHaveLength(0);expect(view!.root.findAllByProps({'data-state':'LAST_CONFIRMED'})).toHaveLength(1);
 });
 it('expires at the original confirmation without extra polling',async()=>{
  await act(async()=>{view=create(<FrontDeskCommand311/>)});await act(async()=>{await vi.advanceTimersByTimeAsync(900001)});expect(tile('room-2').props['aria-label']).toContain('LAST_CONFIRMED');expect(JSON.stringify(view!.toJSON())).toContain('Current unit evidence is unconfirmed');expect(vi.mocked(fetch).mock.calls.filter(([url])=>String(url)==='/api/integrations/cloudbeds/today')).toHaveLength(16);expect(vi.mocked(fetch).mock.calls.filter(([url])=>String(url)==='/api/integrations/cloudbeds/today?houseCondition=1')).toHaveLength(16);
 });
});
