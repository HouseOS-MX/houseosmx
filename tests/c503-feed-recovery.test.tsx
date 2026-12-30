import {rolePermissions} from '@/config/access/permissions';
import {establishClientSecurity,clearClientSecurity} from '@/lib/client-security-context';
import {sharedChecks} from '@/domain/dorm-inspection';
import {DORM_STANDARD,dormBedIds,createTurnoverAcceptanceRecord} from '@/domain/turnover-acceptance';
import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
import {seedRuntime} from '@/simulator/seed';
const m=vi.hoisted(()=>({state:{} as any,work:{} as any,permissions:['FRONT_DESK_VIEW','DAILY_BRIEFING','EVENTS_VIEW'] as any,callbacks:[] as Array<()=>void>,fail:false,userId:'synthetic-front-desk',workStatus:'SYNCED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:m.userId,role:'Reception'},profile:{id:m.userId,mode:'ROLE',properties:['8335835769864192'],permissions:m.permissions},verification:'AUTHENTICATED'})}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:m.state,sync:{status:'SYNCED',revision:1},addAudit:vi.fn(),transitionTask:vi.fn(),verifyTask:vi.fn(),rejectTask:vi.fn()})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:{scheduleAssignments:[],people:[],calendarEvents:[],maintenanceTickets:[],eventPlans:[]}})}));
vi.mock('@/components/GuestIssueCapture311',()=>({default:()=>null}));
vi.mock('@/components/FrontDeskExceptionControls311',()=>({default:({children}:{children?:React.ReactNode})=><>{children}</>}));
vi.mock('@/components/NoShowSourceContext',()=>({default:()=>null}));
vi.mock('next/link',()=>({default:({children,...props}:any)=>React.createElement('a',props,children)}));
vi.mock('@/components/StaffAvatar',()=>({StaffAvatar:()=>null}));
vi.mock('@/lib/use-cloudbeds-work-state',()=>({useCloudbedsWorkState:()=>({work:m.work,sync:{status:m.workStatus,revision:1},setWork:vi.fn()})}));
vi.mock('@/lib/use-programming-checks',()=>({useProgrammingChecks:()=>({state:{},toggle:vi.fn(),status:'SYNCED',message:''})}));
import FrontDeskCommand311 from '@/components/FrontDeskCommand311';
import HousekeepingPage from '@/app/operations/housekeeping/page';
import {TurnoverTrainingNotice} from '@/components/TurnoverTrainingNotice';
let view:ReactTestRenderer|undefined;
const queue={ok:true,property:{id:'8335835769864192',name:'Synthetic Apapacho'},date:'2026-10-19',asOf:'2026-10-19T18:00:01Z',sourceFreshness:'LIVE',housekeepingAvailable:true,counts:{turnoverItems:1,arrivalReadinessItems:0,sameDayTurnarounds:0,unassignedDepartures:0,unassignedArrivals:0},turnover:[{id:'synthetic-turnover',kind:'TURNOVER',reservationID:'synthetic-stay',guestName:'Synthetic',roomID:'synthetic-unit',roomName:'8 - bed 2',houseRoomId:'room-8',units:1,priority:'STANDARD',ownerFunction:'Cleaning',dueAt:'Today',outcome:'Clean and verify',evidence:'Synthetic release',workReleased:true}],arrivalReadiness:[]};
const output=()=>JSON.stringify(view!.toJSON());
const inspectionSummary=()=>{const text=(node:any):string=>typeof node==='string'||typeof node==='number'?String(node):node.children.map(text).join('');return text(view!.root.findByProps({'data-testid':'inspection-day-summary'}));};
const expectNoTurnoverPercentage=()=>{expect(view!.root.findByProps({'aria-label':"Today's bed inspections"}).findAllByProps({role:'progressbar'})).toHaveLength(0);expect(output()).not.toContain('1 / 1 READY');};
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(queue.asOf));
 m.userId='synthetic-front-desk';m.workStatus='SYNCED';clearClientSecurity();
 m.state={...structuredClone(seedRuntime),operatingDate:'2026-10-19'};m.callbacks=[];m.fail=false;m.work={};m.permissions=['FRONT_DESK_VIEW','DAILY_BRIEFING','EVENTS_VIEW'];
 establishClientSecurity({id:m.userId,role:'Reception'},{id:m.userId,label:'Synthetic',mode:'USER',properties:['8335835769864192'],permissions:m.permissions});
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('window',{setInterval:vi.fn((fn:()=>void)=>{m.callbacks.push(fn);return m.callbacks.length}),clearInterval:vi.fn(),requestAnimationFrame:vi.fn((fn:any)=>fn())});
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.split('?')[0].endsWith('/operations')?m.fail?Response.json({ok:false,error:'Synthetic linkage unavailable'},{status:503}):Response.json(queue):Response.json({ok:false},{status:503})));
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals();vi.useRealTimers()});
describe('C503 operator feed failure and recovery',()=>{
 it('keeps blocked historical work out of READY without displaying a room-move list',async()=>{
  m.permissions='ALL';m.state.guestCases=[{id:'FD-AUTO-MOVE-SYNTHETIC-123-3-2026-10-17',reservationID:'SYNTHETIC',category:'Room move turnover',immediateAction:'AUTO_DETECTED · Room move turnover',severity:'medium',status:'OPEN',blockedUnitIds:['123-3'],roomId:'room-25'}];
  const source={...queue,turnover:[{...queue.turnover[0],id:'turnover-2026-10-19-123-3',roomID:'123-3',houseRoomId:'room-25'}]};m.work={[source.turnover[0].id]:{status:'VERIFIED',evidence:[],updatedAt:'2026-10-17T18:00:00Z'}};
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.split('?')[0].endsWith('/operations')?Response.json(source):Response.json({ok:false},{status:503})));
  await act(async()=>{view=create(<FrontDeskCommand311/>)});
  expect(output()).not.toContain('Room-move exceptions');
  expect(output()).not.toContain('Review historical physical holds');
  expect(view!.root.findAllByProps({'data-routine-room-moves':true})).toHaveLength(0);
  expectNoTurnoverPercentage();expect(inspectionSummary()).toContain('0 inspections completed today');
  expect(view!.root.findAllByProps({'data-state':'VACANT'})).toHaveLength(0);expect(output()).toContain('Current unit evidence is unconfirmed');expect(m.state.guestCases[0].blockedUnitIds).toEqual(['123-3']);
  expect(m.work[source.turnover[0].id].status).toBe('VERIFIED');expect(vi.mocked(fetch).mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(0);
 });
 it('Front Desk marks retained readiness unavailable, warns visibly, then recovers',async()=>{
  await act(async()=>{view=create(<FrontDeskCommand311/>)});expect(inspectionSummary()).toContain('No beds awaiting inspection');expectNoTurnoverPercentage();expect(output()).not.toContain('Current inspection queue is unconfirmed');
  m.fail=true;await act(async()=>{for(const refresh of m.callbacks)refresh();});expect(inspectionSummary()).toContain('Awaiting inspection count unconfirmed');expectNoTurnoverPercentage();expect(output()).toContain('Current inspection queue is unconfirmed');
  expect(view!.root.findAllByProps({role:'alert'}).filter(node=>node.children.some(child=>typeof child==='string'&&child.includes('Current inspection queue is unconfirmed')))).toHaveLength(1);
  m.fail=false;await act(async()=>{for(const refresh of m.callbacks)refresh();});expect(inspectionSummary()).toContain('No beds awaiting inspection');expectNoTurnoverPercentage();expect(output()).not.toContain('Current inspection queue is unconfirmed');
 });
 it('Housekeeping retains its fail-closed unavailable state and recovers its cleaning route',async()=>{
  m.fail=true;await act(async()=>{view=create(<HousekeepingPage/>)});expect(output()).toContain('Housekeeping source unavailable');expect(output()).not.toContain('CLEAN NOW');
  m.fail=false;await act(async()=>{for(const refresh of m.callbacks)refresh();});expect(output()).not.toContain('Housekeeping source unavailable');expect(output()).toContain('CLEAN NOW');
 });
 it('does not lend retained inspection evidence to physical reconciliation, and recovers the original note without a write',async()=>{
  m.permissions='ALL';const id='FD-AUTO-MOVE-SYNTHETIC-123-3-2026-10-17';
  m.state.guestCases=[{id,reservationID:'SYNTHETIC',category:'Room move turnover',immediateAction:'AUTO_DETECTED · Room move turnover',guest:'Synthetic Guest',time:'2026-10-17T19:35:00Z',severity:'medium',detail:'Original unresolved physical move',guestOwner:'Reception',opsOwner:'Cleaning',status:'OPEN',roomId:'room-25',location:'Room 25 · Bed 3',blockedUnitIds:['123-3'],guestOutcome:'UNKNOWN'}];
  const original=JSON.stringify(m.state.guestCases),source={...queue,turnover:[{...queue.turnover[0],id:'turnover-2026-10-19-123-3',roomID:'123-3',houseRoomId:'room-25',mappingConfidence:'EXACT_LABEL',roomOccupied:false,roomBlocked:false}]};
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.split('?')[0].endsWith('/operations')?m.fail?Response.json({ok:false,error:'Synthetic unavailable current source'},{status:503}):Response.json(source):Response.json({ok:false},{status:503})));
  await act(async()=>{view=create(<FrontDeskCommand311/>)});
  const save=()=>view!.root.findAllByType('button').find(button=>button.children.join('')==='Reconcile for Cleaning');
  const note=()=>view!.root.findByProps({'aria-label':`Physical reconciliation note ${id}`});
  await act(async()=>{note().props.onChange({target:{value:'Original exact bed physically checked'}});view!.root.findByProps({type:'checkbox'}).props.onChange({target:{checked:true}});});expect(save()?.props.disabled).toBe(false);
  m.fail=true;await act(async()=>{for(const refresh of m.callbacks)refresh();});
  expect(save()===undefined||save()!.props.disabled===true).toBe(true);expect(output()).toContain('Current turnover binding unavailable');
  m.fail=false;await act(async()=>{for(const refresh of m.callbacks)refresh();});
  expect(note().props.value).toBe('Original exact bed physically checked');expect(view!.root.findByProps({type:'checkbox'}).props.checked).toBe(true);expect(save()?.props.disabled).toBe(false);
  expect(JSON.stringify(m.state.guestCases)).toBe(original);expect(vi.mocked(fetch).mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(0);
 });
 it('a delayed older success cannot hide a newer failed explicit Front Desk control reread',async()=>{
  await act(async()=>{view=create(<FrontDeskCommand311/>)});
  let release!:(value:Response)=>void;
  vi.mocked(fetch).mockImplementation(async(url:any)=>String(url).split('?')[0].endsWith('/operations')?new Promise<Response>(resolve=>release=resolve):Response.json({ok:false},{status:503}));
  await act(async()=>{for(const refresh of m.callbacks)refresh();});
  const operationsReads=()=>vi.mocked(fetch).mock.calls.filter(([url])=>String(url).split('?')[0].endsWith('/operations')).length;
  const heldReads=operationsReads();
  vi.mocked(fetch).mockImplementation(async()=>Response.json({ok:false,error:'Newer refresh failed'},{status:503}));
  await act(async()=>{for(const refresh of m.callbacks)refresh();});expect(operationsReads()).toBe(heldReads);
  await act(async()=>view!.root.findByType(TurnoverTrainingNotice).props.onConfirmedChange());expect(operationsReads()).toBe(heldReads+1);expect(inspectionSummary()).toContain('Awaiting inspection count unconfirmed');
  await act(async()=>release(Response.json(queue)));
  expect(output()).toContain('Newer refresh failed');expect(inspectionSummary()).toContain('Awaiting inspection count unconfirmed');expectNoTurnoverPercentage();expect(vi.mocked(fetch).mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(0);
 });

 it('shows all thirty actionable beds immediately with one checklist, retains partial checks and never awaits optional House context',async()=>{
  m.permissions='ALL';const source={...queue,property:{id:'8335835769864192',name:'Synthetic'},physicalBlocks:{status:'CURRENT',unitIds:[]},turnover:Array.from({length:30},(_,i)=>({...queue.turnover[0],id:'turnover-2026-10-19-synthetic-'+i,roomID:'synthetic-'+i}))};m.work=Object.fromEntries(source.turnover.map(item=>[item.id,{status:'SUBMITTED',evidence:['Synthetic Cleaning'],updatedAt:queue.asOf}]));
  let optional!:()=>void;vi.stubGlobal('fetch',vi.fn(async(url:string)=>String(url).includes('houseCondition=1')?new Promise<Response>(resolve=>{optional=()=>resolve(Response.json({ok:true,date:queue.date,property:source.property,houseCondition:null}));}):url.split('?')[0].endsWith('/operations')?Response.json(source):Response.json({ok:false},{status:503})));
  await act(async()=>{view=create(<FrontDeskCommand311/>)});
  const checks=()=>view!.root.findAllByType('input').filter(input=>input.props.type==='checkbox'),disclosures=()=>view!.root.findAllByType('details').filter(d=>d.findAllByType('summary').some(summary=>String(summary.props['data-testid']||'').startsWith('inspection-summary-')));
  expect(disclosures()).toHaveLength(30);expect(checks()).toHaveLength(28);expect(checks()[0].props.disabled).toBe(false);expect(vi.mocked(fetch).mock.calls.filter(([url])=>String(url).includes('houseCondition=1'))).toHaveLength(1);
  await act(async()=>checks()[0].props.onChange());await act(async()=>disclosures()[1].props.onToggle({currentTarget:{open:true}}));expect(checks()).toHaveLength(28);expect(checks()[0].props.checked).toBe(false);await act(async()=>disclosures()[0].props.onToggle({currentTarget:{open:true}}));expect(checks()[0].props.checked).toBe(true);
  expect(optional).toBeTypeOf('function');expect(checks()[0].props.disabled).toBe(false);expect(disclosures()).toHaveLength(30);await act(async()=>optional());expect(checks()[0].props.checked).toBe(true);expect(vi.mocked(fetch).mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(0);
 });
});

const inspectionRows=()=>view!.root.findAllByType('details').filter(d=>d.findAllByType('summary').some(n=>String(n.props['data-testid']||'').startsWith('inspection-summary-')));
const physicalChecks=()=>view!.root.findAllByType('input').filter(n=>String(n.props['data-testid']||'').startsWith('turnover-check-'));
function inspectionFixture(){
 m.permissions='ALL';const source={...structuredClone(queue),physicalBlocks:{status:'CURRENT',unitIds:[]},turnover:[0,1].map(n=>({...queue.turnover[0],id:'stage-'+n,roomID:'stage-unit-'+n,roomOccupied:false,roomBlocked:false}))};
 m.work=Object.fromEntries(source.turnover.map(item=>[item.id,{status:'SUBMITTED',evidence:[],updatedAt:queue.asOf}]));
 establishClientSecurity({id:m.userId,role:'Reception'},{id:m.userId,label:'Synthetic',mode:'USER',properties:['8335835769864192'],permissions:'ALL'});
 const review={room:'room-8',day:queue.date,workId:'prior-bed',by:'Synthetic inspector',at:queue.asOf,version:1,checks:sharedChecks.map(c=>c.id)};
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>url==='/api/housekeeping/dorm'?Response.json({day:queue.date,rooms:{'room-8':review},revision:1}):url.split('?')[0].endsWith('/operations')?m.fail?Response.json({error:'Transient source unavailable'},{status:503}):Response.json(source):Response.json({ok:false},{status:503})));
 return source;
}
it('six local checks survive a failed background read; local-only work continues, save waits and recovers without replay',async()=>{
 inspectionFixture();await act(async()=>{view=create(<FrontDeskCommand311/>)});
 await act(async()=>{for(const box of physicalChecks().slice(0,6))box.props.onChange()});
 m.fail=true;await act(async()=>{for(const refresh of m.callbacks)refresh()});
 expect(physicalChecks().filter(n=>n.props.checked)).toHaveLength(6);expect(physicalChecks().every(n=>!n.props.disabled)).toBe(true);
 expect(output()).toContain('checks retained, save paused');expect(view!.root.findByProps({'data-testid':'turnover-verify-stage-0'}).props.disabled).toBe(true);
 await act(async()=>{for(const box of physicalChecks().slice(6))box.props.onChange()});expect(physicalChecks().filter(n=>n.props.checked)).toHaveLength(28);
 await act(async()=>inspectionRows()[1].props.onToggle({currentTarget:{open:true}}));expect(physicalChecks().every(n=>!n.props.disabled)).toBe(true);
 await act(async()=>inspectionRows()[0].props.onToggle({currentTarget:{open:true}}));expect(physicalChecks().filter(n=>n.props.checked)).toHaveLength(28);
 m.fail=false;await act(async()=>{for(const refresh of m.callbacks)refresh()});expect(view!.root.findByProps({'data-testid':'turnover-verify-stage-0'}).props.disabled).toBe(false);
 expect(vi.mocked(fetch).mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(0);
});
it('pending POST and independent readback lock the original bed but let Reception prepare another, with one write only',async()=>{
 inspectionFixture();await act(async()=>{view=create(<FrontDeskCommand311/>)});await act(async()=>{for(const box of physicalChecks())box.props.onChange()});
 const ordinary=vi.mocked(fetch).getMockImplementation()!;let finish!:(r:Response)=>void,readback!:(r:Response)=>void;
 vi.mocked(fetch).mockImplementation((url,init)=>init?.method==='POST'?new Promise(r=>finish=r):String(url).startsWith('/api/housekeeping/work?')?new Promise(r=>readback=r):ordinary(url,init));
 let saved!:Promise<void>;await act(async()=>{saved=view!.root.findByProps({'data-testid':'turnover-verify-stage-0'}).props.onClick()});
 expect(output()).toContain('Saving inspection');expect(physicalChecks().every(n=>n.props.disabled)).toBe(true);
 await act(async()=>inspectionRows()[1].props.onToggle({currentTarget:{open:true}}));await act(async()=>{for(const box of physicalChecks().slice(0,6))box.props.onChange()});expect(physicalChecks().filter(n=>n.props.checked)).toHaveLength(6);expect(physicalChecks().every(n=>!n.props.disabled)).toBe(true);
 expect(view!.root.findByProps({'data-testid':'turnover-verify-stage-1'}).props.disabled).toBe(true);
 const state={status:'VERIFIED',evidence:[],verifier:'Synthetic inspector',updatedBy:'Synthetic inspector',updatedAt:queue.asOf,acceptance:createTurnoverAcceptanceRecord(dormBedIds,'Synthetic inspector',queue.asOf,DORM_STANDARD)};
 await act(async()=>finish(Response.json({ok:true,committed:true,workRevision:2,workState:state})));
 expect(output()).toContain('Checking saved inspection');await act(async()=>readback(Response.json({scope:'housekeeping-'+queue.date,revision:2,state:{'stage-0':state},removedIds:[]})));await act(async()=>{await saved});
 expect(physicalChecks().filter(n=>n.props.checked)).toHaveLength(6);expect(output()).toContain('Saved and confirmed');expect(vi.mocked(fetch).mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(1);
});
it.each(['hold','new-stay','occupied','access','account','date'] as const)('a real %s change invalidates local staging without submitting',async kind=>{
 const source=inspectionFixture();await act(async()=>{view=create(<FrontDeskCommand311/>)});await act(async()=>{for(const box of physicalChecks().slice(0,6))box.props.onChange()});
 if(kind==='hold')source.turnover[0].roomBlocked=true;if(kind==='occupied')source.turnover[0].roomOccupied=true;if(kind==='new-stay')source.turnover[0].reservationID='changed-stay';
 if(kind==='access')m.permissions=['FRONT_DESK_VIEW'];if(kind==='account')m.userId='another-user';if(kind==='date')m.state={...m.state,operatingDate:'2026-10-20'};
 await act(async()=>{view!.update(<FrontDeskCommand311/>);for(const refresh of m.callbacks)refresh()});
 expect(physicalChecks().filter(n=>n.props.checked)).toHaveLength(0);expect(vi.mocked(fetch).mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(0);
 if(kind==='hold'||kind==='access')expect(physicalChecks().every(n=>n.props.disabled)).toBe(true);
});

it('retains the same six-check draft during a normal stream reconnect, allows local checks and requires reconfirmed work before save',async()=>{
 inspectionFixture();await act(async()=>{view=create(<FrontDeskCommand311/>)});await act(async()=>{for(const box of physicalChecks().slice(0,6))box.props.onChange()});
 m.workStatus='OFFLINE';await act(async()=>view!.update(<FrontDeskCommand311/>));
 expect(physicalChecks().filter(n=>n.props.checked)).toHaveLength(6);expect(physicalChecks().every(n=>!n.props.disabled)).toBe(true);expect(output()).toContain('checks retained, save paused');
 await act(async()=>{for(const box of physicalChecks().slice(6))box.props.onChange()});expect(view!.root.findByProps({'data-testid':'turnover-verify-stage-0'}).props.disabled).toBe(true);
 m.workStatus='SYNCED';await act(async()=>view!.update(<FrontDeskCommand311/>));expect(physicalChecks().filter(n=>n.props.checked)).toHaveLength(28);expect(view!.root.findByProps({'data-testid':'turnover-verify-stage-0'}).props.disabled).toBe(false);expect(vi.mocked(fetch).mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(0);
});

it('does not show Ready on the Front Desk map when work persisted but its original Requirement confirmation is incomplete',async()=>{
 const source=inspectionFixture(),unit=source.turnover[0],ordinary=vi.mocked(fetch).getMockImplementation()!;source.turnover=[unit];source.counts.turnoverItems=1;
 const state={status:'VERIFIED',evidence:[],verifier:'Synthetic inspector',updatedBy:'Synthetic inspector',updatedAt:queue.asOf,acceptance:createTurnoverAcceptanceRecord(dormBedIds,'Synthetic inspector',queue.asOf,DORM_STANDARD)};
 vi.mocked(fetch).mockImplementation((url,init)=>init?.method==='POST'?Promise.resolve(Response.json({ok:false,committed:true,workRevision:2,workState:state,error:'Requirement confirmation incomplete'},{status:503})):String(url).startsWith('/api/housekeeping/work?')?Promise.resolve(Response.json({scope:'housekeeping-'+queue.date,revision:2,state:{[unit.id]:state},removedIds:[]})):String(url).split('?')[0].endsWith('/today')?Promise.resolve(Response.json({ok:true,date:queue.date,asOf:queue.asOf,property:source.property,arrivals:[],departures:[],inHouse:[],counts:{housekeepingAvailable:true},housekeeping:[{roomID:unit.roomID,roomName:unit.roomName,roomOccupied:false,roomBlocked:false,roomCondition:'dirty',occupancyState:'VACANT'}],sync:{syncedAt:queue.asOf,freshness:'LIVE'}})):ordinary(url,init));
 await act(async()=>{view=create(<FrontDeskCommand311/>)});await act(async()=>{for(const box of physicalChecks())box.props.onChange()});await act(async()=>view!.root.findByProps({'data-testid':'turnover-verify-stage-0'}).props.onClick());
 expect(output()).toContain('Requirement confirmation remains incomplete');const tile=view!.root.findByProps({'data-room-id':'room-8'});expect(tile.props['aria-label']).toContain('UNKNOWN');expect(tile.findAllByProps({role:'img'}).map(n=>n.props['data-state'])).toEqual(['UNKNOWN']);expect(tile.props['aria-label']).not.toContain('verified ready');expect(vi.mocked(fetch).mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(1);
});

it('distinguishes Reception loading, a failed queue and recovered source from saved-work sync',async()=>{
  m.permissions=rolePermissions.Reception;m.state.role='Reception';m.work={[queue.turnover[0].id]:{status:'SUBMITTED',evidence:['Synthetic Cleaning'],updatedAt:queue.asOf}};let finish!:(r:Response)=>void;
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.split('?')[0].endsWith('/operations')?new Promise<Response>(resolve=>{finish=resolve}):Response.json({ok:false},{status:503})));
  await act(async()=>{view=create(<FrontDeskCommand311/>)});
  expect(output()).toContain('Saved bed work');expect(output()).toContain('Reading the inspection queue');expect(output()).not.toContain('Inspection queue unavailable');expect(output()).toContain('READING SOURCE');
  await act(async()=>finish(Response.json({ok:false},{status:503})));
  expect(output()).toContain('Inspection queue unavailable');expect(output()).toContain('UNCONFIRMED');expect(output()).not.toContain('Reading the inspection queue');
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.split('?')[0].endsWith('/operations')?Response.json({...queue,physicalBlocks:{status:'CURRENT',unitIds:[]}}):Response.json({ok:false},{status:503})));
  await act(async()=>{for(const callback of [...m.callbacks])callback()});
  expect(output()).toContain('RECEPTION AUTHORIZED');expect(output()).not.toContain('Inspection queue unavailable');expect(view!.root.findAllByType('button').find(b=>String(b.props['data-testid']||'').startsWith('turnover-verify-'))?.props.disabled).toBe(true);
  expect(vi.mocked(fetch).mock.calls.every(([,init])=>!init?.method||init.method==='GET')).toBe(true);
 });

it('renders Room 01 in the same inspection state on the real Front Desk map and checklist and recovers after a failed read',async()=>{
 const {buildHouseInventoryMap}=await import('@/domain/house-inventory-map');
 const {trainingContextForQueue}=await import('@/domain/turnover-training');
 const date='2026-12-03',stamp=date+'T19:31:00Z',id='45579439718538-0',workId='turnover-'+date+'-'+id;
 vi.setSystemTime(new Date(stamp));m.state.operatingDate=date;m.permissions='ALL';
 const unit={roomID:id,roomName:'1 PR el aqua melon f1',roomOccupied:false,roomBlocked:false,occupancyState:'VACANT',roomCondition:'dirty'};
 const today={ok:true,property:queue.property,date,asOf:stamp,sync:{syncedAt:stamp,freshness:'LIVE'},arrivals:[],departures:[],inHouse:[],counts:{housekeepingAvailable:true},housekeeping:[unit]};
 const item={...queue.turnover[0],...unit,id:workId,houseRoomId:'room-1',readinessReason:'DEPARTURE',releaseState:'RELEASED',mappingConfidence:'EXACT_ID',nextGuest:'Synthetic arrival'};
 const source={...queue,date,asOf:stamp,turnover:[item],turnoverTraining:{propertyId:queue.property.id,enabled:true,available:true,revision:1},physicalBlocks:{status:'CURRENT',unitIds:[]}};
 let mapReadAvailable=true;const inventoryMap=buildHouseInventoryMap({today:today as unknown as import('@/server/cloudbeds').CloudbedsTodaySnapshot,confirmedAt:stamp,current:true,workCurrent:true,turnover:source.turnover as import('@/domain/cloudbeds-work').CloudbedsWorkItem[],training:trainingContextForQueue(source as unknown as import('@/domain/cloudbeds-work').CloudbedsWorkQueue),holdsKnown:true,roomHolds:new Set(),holds:new Set(),unconfirmed:new Set(),requirementIds:new Map(),proofs:[],work:{},now:Date.now()});
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>{
  if(m.fail)return Response.json({ok:false},{status:503});
  if(url.split('?')[0].endsWith('/operations'))return Response.json({...source,inventoryMap:mapReadAvailable?inventoryMap:null});
  if(url.split('?')[0].endsWith('/today'))return Response.json(today);
  return Response.json({ok:false},{status:503});
 }));
 await act(async()=>{view=create(<FrontDeskCommand311/>)});
 const check=()=>{
  expect(view!.root.findByProps({'data-unit-id':id}).props['data-state']).toBe('INSPECTION');
  const summary=view!.root.findByProps({'data-testid':'inspection-summary-'+workId});
  expect(summary.findByType('span').children.join('')).toContain('Awaiting inspection · 0/55');
  expect(physicalChecks()).toHaveLength(55);
  expect(output()).toContain('Entire shower dry');
  expect(output()).toContain('insides of doors');
 };
 check();mapReadAvailable=false;await act(async()=>{for(const refresh of m.callbacks)refresh()});check();m.fail=true;await act(async()=>{for(const refresh of m.callbacks)refresh()});
 expect(output()).toContain('Current unit evidence is unconfirmed');expect(view!.root.findAllByProps({'data-state':'VACANT'})).toHaveLength(0);
 m.fail=false;await act(async()=>{for(const refresh of m.callbacks)refresh()});check();
 expect(vi.mocked(fetch).mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(0);
});

it('applies one dorm checklist to the inspected beds only and keeps separate verified records',async()=>{
 const source=inspectionFixture();
 source.turnover.forEach((unit,index)=>Object.assign(unit,{bedNumber:index+1,houseRoomNumber:8,roomName:'Room 8 Bed '+(index+1)}));
 const append=(n:number)=>{
  const unit={...source.turnover[0],id:'bed-'+n,roomID:'physical-'+n,roomName:'Room 8 Bed '+n,bedNumber:n};
  source.turnover.push(unit);m.work[unit.id]={status:'SUBMITTED',evidence:[],updatedAt:queue.asOf};
 };
 append(3);
 const ordinary=vi.mocked(fetch).getMockImplementation()!;
 const saved:Record<string,unknown>={};
 const sent:Array<{workId:string;acceptanceCriteria:string[];dorm:{version:number}}>=[];
 vi.mocked(fetch).mockImplementation(async(url,init)=>{
  if(url==='/api/housekeeping/work'&&init?.method==='POST'){
   const body=JSON.parse(String(init.body));
   sent.push(body);
   const state={status:'VERIFIED',evidence:[],verifier:'Synthetic inspector',updatedBy:'Synthetic inspector',updatedAt:queue.asOf,acceptance:createTurnoverAcceptanceRecord(body.acceptanceCriteria,'Synthetic inspector',queue.asOf,DORM_STANDARD)};
   saved[body.workId]=state;
   return Response.json({ok:true,committed:true,workRevision:1+sent.length,workState:state});
  }
  if(String(url).startsWith('/api/housekeeping/work?'))return Response.json({scope:'housekeeping-'+queue.date,revision:1+sent.length,state:saved,removedIds:[]});
  return ordinary(url,init);
 });
 await act(async()=>{view=create(<FrontDeskCommand311/>)});
 expect(inspectionRows()).toHaveLength(1);
 expect(physicalChecks()).toHaveLength(28);
 await act(async()=>physicalChecks()[0].props.onChange());
 await act(async()=>view!.root.findByProps({'data-testid':'dorm-bed-stage-1'}).props.onClick());
 await act(async()=>view!.root.findAllByType('button').find(b=>b.children.includes('Set aside for later'))!.props.onClick());
 append(4);
 await act(async()=>{for(const refresh of m.callbacks)refresh()});
 await act(async()=>{for(const check of physicalChecks().slice(1))check.props.onChange()});
 const action=view!.root.findByProps({'data-testid':'turnover-verify-stage-0'});
 expect(action.props.disabled).toBe(false);
 await act(async()=>action.props.onClick());
 expect(sent.map(row=>row.workId)).toEqual(['stage-0','bed-3']);
 expect(sent.every(row=>row.dorm.version===1&&row.acceptanceCriteria.length===28)).toBe(true);
 expect(output()).toContain('Verified ready · 1, 3');
 expect(physicalChecks().filter(c=>c.props.checked)).toHaveLength(0);
});

it.each([12,23])('allows a failed dorm %s to be rechecked even when every bed needs rework, with no inherited bed checks',async room=>{
 const source=inspectionFixture(),day='2026-12-29',stamp=day+'T19:00:00Z',roomId='room-'+room;
 m.state.operatingDate=day;vi.setSystemTime(new Date(stamp));
 Object.assign(source,{date:day,asOf:stamp,turnoverTraining:{propertyId:source.property.id,enabled:true,available:true,revision:0}});
 source.turnover.forEach((unit,index)=>{
  Object.assign(unit,{houseRoomId:roomId,bedNumber:index+1,houseRoomNumber:room,roomName:'Room '+room+' Bed '+(index+1),mappingConfidence:'EXACT_ID',releaseState:'RELEASED',readinessReason:'DEPARTURE'});
  m.work[unit.id]={status:'REJECTED',evidence:[],updatedAt:stamp,rejectionReason:index?'BED NOT CLEAN':'Dorm failed · floor'};
 });
 const ordinary=vi.mocked(fetch).getMockImplementation()!;
 let review={room:roomId,day,workId:'stage-0',by:'Synthetic inspector',at:stamp,version:1,checks:[] as string[],failure:'Floor'};
 const posts:string[]=[];
 vi.mocked(fetch).mockImplementation(async(url,init)=>{
  if(url==='/api/housekeeping/dorm'){
   if(init?.method==='POST'){
    const body=JSON.parse(String(init.body));posts.push(body.action);
    expect(body).toMatchObject({room:roomId,version:1,action:'RECHECK',day});
    review={...review,version:2,checks:body.checks,failure:''};
    return Response.json({review});
   }
   return Response.json({day,rooms:{[roomId]:review},revision:review.version});
  }
  if(url==='/api/housekeeping/work'&&init?.method==='POST'){
   const body=JSON.parse(String(init.body));posts.push(body.workId);
   expect(body).toMatchObject({workId:'stage-1',action:'VERIFY',dorm:{version:2,room:roomId}});
   m.work[body.workId]={status:'VERIFIED',evidence:[],verifier:'Synthetic inspector',updatedBy:'Synthetic inspector',updatedAt:stamp,acceptance:createTurnoverAcceptanceRecord(body.acceptanceCriteria,'Synthetic inspector',stamp,DORM_STANDARD)};
   return Response.json({ok:true,committed:true,workRevision:2,workState:m.work[body.workId]});
  }
  if(String(url).startsWith('/api/housekeeping/work?'))return Response.json({scope:'housekeeping-'+day,revision:2,state:m.work,removedIds:[]});
  return ordinary(url,init);
 });
 await act(async()=>{view=create(<FrontDeskCommand311/>)});
 const round=()=>inspectionRows()[0];
 const button=(label:string)=>round().findAllByType('button').find(n=>n.children.join('')===label)!;
 expect(output()).toContain('Dorm recheck required');
 expect(physicalChecks()).toHaveLength(0);
 await act(async()=>button('Reinspect dorm '+room).props.onClick());
 expect(button('Save dorm pass').props.disabled).toBe(true);
 const shared=round().findAllByType('input').filter(n=>n.props.type==='checkbox');
 expect(shared).toHaveLength(12);
 for(let i=0;i<12;i++)await act(async()=>round().findAllByType('input')[i].props.onChange());
 expect(button('Save dorm pass').props.disabled).toBe(false);
 await act(async()=>button('Save dorm pass').props.onClick());
 expect(posts).toEqual(['RECHECK']);
 expect(review.checks).toEqual(sharedChecks.map(c=>c.id));
 expect(output()).toContain('Dorm passed');
 expect(physicalChecks()).toHaveLength(0);
 await act(async()=>button('Reinspect bed 2 after correction').props.onClick());
 expect(physicalChecks()).toHaveLength(28);expect(physicalChecks().every(n=>!n.props.checked)).toBe(true);
 await act(async()=>{for(const box of physicalChecks())box.props.onChange()});
 const verify=button('Verify 1 bed');
 expect(verify.props.disabled).toBe(false);
 await act(async()=>verify.props.onClick());
 expect(posts).toEqual(['RECHECK','stage-1']);
 expect(output()).toContain('Verified ready · 2');
 expect(output()).not.toContain('dorm-bed-stage-1');
 expect(m.work['stage-0'].status).toBe('REJECTED');
});

it('keeps other checked beds when one is rejected and retains the remaining checklist on a failed individual save',async()=>{
 const source=inspectionFixture(),ordinary=vi.mocked(fetch).getMockImplementation()!;
 const day='2026-12-29',stamp=day+'T19:00:00Z';
 m.state.operatingDate=day;vi.setSystemTime(new Date(stamp));
 Object.assign(source,{date:day,asOf:stamp,turnoverTraining:{propertyId:source.property.id,enabled:true,available:true,revision:0}});
 source.turnover.forEach((unit,index)=>Object.assign(unit,{bedNumber:index+1,houseRoomNumber:8,roomName:'Room 8 Bed '+(index+1),mappingConfidence:'EXACT_ID',releaseState:'RELEASED',readinessReason:'DEPARTURE'}));
 const posts:string[]=[];
 const state={status:'REJECTED',evidence:[],updatedBy:'Synthetic inspector',updatedAt:stamp,rejectionReason:'BED NOT CLEAN · cleaning / turnover acceptance failed'};
 vi.mocked(fetch).mockImplementation(async(url,init)=>{
  if(url==='/api/housekeeping/work'&&init?.method==='POST'){
   const body=JSON.parse(String(init.body));posts.push(body.workId);
   expect(body.action).toBe('REJECT');expect(body.dorm).toBeUndefined();
   return body.workId==='stage-1'?Response.json({error:'Physical source changed.'},{status:409}):Response.json({ok:true,committed:true,workRevision:2,workState:state});
  }
  if(String(url).startsWith('/api/housekeeping/work?'))return Response.json({scope:'housekeeping-'+day,revision:2,state:{'stage-0':state},removedIds:[]});
  return ordinary(url,init);
 });
 await act(async()=>{view=create(<FrontDeskCommand311/>)});
 await act(async()=>{for(const box of physicalChecks().slice(0,5))box.props.onChange()});
 for(const index of [0,1]){
  await act(async()=>view!.root.findByProps({'data-testid':'dorm-bed-stage-'+index}).props.onClick());
  const reject=view!.root.findAllByType('button').find(n=>n.children.includes('Bed not clean'))!;
  expect(reject.props.disabled).toBe(false);
  await act(async()=>reject.props.onClick());
  expect(physicalChecks().filter(n=>n.props.checked)).toHaveLength(5);
 }
 expect(posts).toEqual(['stage-0','stage-1']);expect(output()).toContain('Physical source changed.');
 expect(output()).toContain('BED NOT CLEAN');
});
