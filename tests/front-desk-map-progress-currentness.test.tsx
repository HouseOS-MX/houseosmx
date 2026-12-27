import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
import {seedRuntime} from '@/simulator/seed';
const m=vi.hoisted(()=>({state:{} as any,work:{} as any,permissions:['FRONT_DESK_VIEW','DAILY_BRIEFING','EVENTS_VIEW'] as any,callbacks:[] as Array<()=>void>,fail:false,workStatus:'SYNCED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-front-desk',role:'Reception',displayName:'Synthetic desk'},profile:{id:'synthetic-front-desk',label:'Synthetic Front Desk',mode:'ROLE',properties:['8335835769864192'],permissions:m.permissions},verification:'AUTHENTICATED'})}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:m.state,sync:{status:'SYNCED',revision:1},addAudit:vi.fn(),transitionTask:vi.fn(),verifyTask:vi.fn(),rejectTask:vi.fn()})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:{scheduleAssignments:[],people:[],calendarEvents:[],maintenanceTickets:[],eventPlans:[]}})}));
vi.mock('@/components/GuestIssueCapture311',()=>({default:()=>null}));
vi.mock('@/components/FrontDeskExceptionControls311',()=>({default:()=>null}));
vi.mock('@/components/NoShowSourceContext',()=>({default:()=>null}));
vi.mock('next/link',()=>({default:({children,...props}:any)=>React.createElement('a',props,children)}));
vi.mock('@/components/StaffAvatar',()=>({StaffAvatar:()=>null}));
vi.mock('@/lib/use-cloudbeds-work-state',()=>({useCloudbedsWorkState:()=>({work:m.work,sync:{status:m.workStatus,revision:1},setWork:vi.fn()})}));
vi.mock('@/lib/use-programming-checks',()=>({useProgrammingChecks:()=>({state:{},toggle:vi.fn(),status:'SYNCED',message:''})}));
import FrontDeskCommand311 from '@/components/FrontDeskCommand311';
import {TURNOVER_ACCEPTANCE_CRITERIA,createTurnoverAcceptanceRecord} from '@/domain/turnover-acceptance';
import {establishClientSecurity,clearClientSecurity} from '@/lib/client-security-context';
import {TurnoverTrainingNotice} from '@/components/TurnoverTrainingNotice';
import {rolePermissions} from '@/config/access/permissions';
let view:ReactTestRenderer|undefined;
const queue={ok:true,property:{id:'8335835769864192',name:'Synthetic Apapacho'},date:'2026-10-19',asOf:'2026-10-19T18:00:01Z',sourceFreshness:'LIVE',housekeepingAvailable:true,counts:{turnoverItems:1,arrivalReadinessItems:0,sameDayTurnarounds:0,unassignedDepartures:0,unassignedArrivals:0},turnover:[{id:'synthetic-turnover',kind:'TURNOVER',reservationID:'synthetic-stay',guestName:'Synthetic',roomID:'synthetic-unit',roomName:'8 - bed 2',houseRoomId:'room-8',units:1,priority:'STANDARD',ownerFunction:'Cleaning',dueAt:'Today',outcome:'Clean and verify',evidence:'Synthetic release',workReleased:true}],arrivalReadiness:[]};
const output=()=>JSON.stringify(view!.toJSON());
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(queue.asOf));
 m.state={...structuredClone(seedRuntime),operatingDate:'2026-10-19'};m.callbacks=[];m.fail=false;m.workStatus='SYNCED';m.work={};m.permissions=['FRONT_DESK_VIEW','DAILY_BRIEFING','EVENTS_VIEW'];
 clearClientSecurity();establishClientSecurity({id:'synthetic-front-desk',role:'Reception'},{id:'synthetic-front-desk',label:'Synthetic Front Desk',mode:'ROLE',properties:['8335835769864192'],permissions:m.permissions});vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('window',{setInterval:vi.fn((fn:()=>void)=>{m.callbacks.push(fn);return m.callbacks.length}),clearInterval:vi.fn(),requestAnimationFrame:vi.fn((fn:any)=>fn())});
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.split('?')[0].endsWith('/operations')?m.fail?Response.json({ok:false,error:'Synthetic linkage unavailable'},{status:503}):Response.json(queue):Response.json({ok:false},{status:503})));
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals();vi.useRealTimers()});

function readinessFixture(){
 m.permissions='ALL';establishClientSecurity({id:'synthetic-front-desk',role:'Reception'},{id:'synthetic-front-desk',label:'Synthetic Front Desk',mode:'ROLE',properties:['8335835769864192'],permissions:'ALL'});
 const source={...structuredClone(queue),counts:{...queue.counts,turnoverItems:11},turnover:Array.from({length:11},(_,n)=>({...queue.turnover[0],id:'verified-'+n,roomID:'synthetic-'+n,roomName:'8 - bed '+(n+1),roomOccupied:false,roomBlocked:false}))};
 m.work=Object.fromEntries(source.turnover.slice(0,9).map(item=>[item.id,{status:'VERIFIED',evidence:[],updatedAt:queue.asOf,acceptance:createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Synthetic inspector',queue.asOf)}]));
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.split('?')[0].endsWith('/operations')?m.fail?Response.json({error:'Transient source unavailable'},{status:503}):Response.json(source):url.split('?')[0].endsWith('/today')?Response.json({ok:true,date:queue.date,asOf:queue.asOf,property:source.property,arrivals:[],departures:[],inHouse:[],counts:{housekeepingAvailable:true},housekeeping:source.turnover.map(item=>({roomID:item.roomID,roomName:item.roomName,roomOccupied:item.roomOccupied,roomBlocked:item.roomBlocked,roomCondition:'dirty',occupancyState:item.roomOccupied?'OCCUPIED':'VACANT'})),sync:{syncedAt:queue.asOf,freshness:'LIVE'}}):Response.json({ok:false},{status:503})));
 return source;
}
const card=()=>view!.root.findByProps({'aria-label':"Today's bed inspections"});
const render=async()=>act(async()=>{view=create(<FrontDeskCommand311/>)});
const refresh=async()=>act(async()=>{for(const fn of m.callbacks)fn()});
const summaryText=()=>{
 const text=(node:any):string=>typeof node==='string'||typeof node==='number'?String(node):node.children.map(text).join('');
 return text(view!.root.findByProps({'data-testid':'inspection-day-summary'}));
};
function expectUnknown(){expect(summaryText()).toContain('Awaiting inspection count unconfirmed');expect(card().findAllByProps({role:'progressbar'})).toHaveLength(0);expect(output()).not.toContain('9 / 11 READY');}
it.each(['LOADING','OFFLINE','CONFLICT','RESTRICTED'])('retains saved records but removes visible and accessible progress during %s',async status=>{
 readinessFixture();await render();expect(summaryText()).toContain('No beds awaiting inspection');expect(card().findAllByProps({role:'progressbar'})).toHaveLength(0);const before=JSON.stringify(m.work);
 m.workStatus=status;await act(async()=>view!.update(<FrontDeskCommand311/>));expectUnknown();expect(summaryText()).toContain(status==='OFFLINE'?'Last confirmed · ':status==='LOADING'?'Reading saved inspections':'Saved inspection count unavailable');
 m.workStatus='SYNCED';await act(async()=>view!.update(<FrontDeskCommand311/>));expect(summaryText()).toContain('No beds awaiting inspection');expect(JSON.stringify(m.work)).toBe(before);expect(vi.mocked(fetch).mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(0);
});
it('failed queue refresh retains receipts but clears the green bar until a current recovery and reopen',async()=>{
 readinessFixture();await render();const before=JSON.stringify(m.work);m.fail=true;await refresh();expectUnknown();m.fail=false;await refresh();expect(summaryText()).toContain('No beds awaiting inspection');await act(async()=>view!.unmount());view=undefined;await render();expect(summaryText()).toContain('No beds awaiting inspection');expect(JSON.stringify(m.work)).toBe(before);
});
it('unknown governed work is neither a percentage nor known numeric accessibility',async()=>{
 const source=readinessFixture();Object.assign(source,{turnoverGovernance:{status:'INCOMPLETE',issues:[{workId:source.turnover[0].id,code:'MISSING_REQUIREMENT',message:'Missing canonical proof'}]}});await render();expectUnknown();expect(output()).not.toContain('82%');
});
it('an exact current empty queue is distinct from loading or unknown',async()=>{
 const source=readinessFixture();source.turnover=[];source.counts.turnoverItems=0;await render();expect(summaryText()).toContain('No beds awaiting inspection');expect(card().findAllByProps({role:'progressbar'})).toHaveLength(0);
});
it('source age alone does not recreate awaiting work on the same saved bed, and expiry becomes unknown',async()=>{
 const source=readinessFixture();source.turnover=source.turnover.slice(0,1);source.counts.turnoverItems=1;const before=JSON.stringify(m.work);await render();
 for(const age of [30000,30001,60000,300000]){vi.setSystemTime(Date.parse(queue.asOf)+age);await act(async()=>view!.update(<FrontDeskCommand311/>));const tile=view!.root.findByProps({'data-room-id':'room-8'});expect(tile.props['aria-label']).toContain('UNKNOWN');expect(tile.props['aria-label']).not.toContain('awaiting inspection');}
 vi.setSystemTime(Date.parse(queue.asOf)+300001);await act(async()=>view!.update(<FrontDeskCommand311/>));expectUnknown();expect(JSON.stringify(m.work)).toBe(before);
});

it('matching saved work without original Requirement confirmation stays unconfirmed on the local map',async()=>{
 const source=readinessFixture(),unit=source.turnover[0];source.turnover=[unit];source.counts.turnoverItems=1;m.work={};m.state.role='Reception';
 const ordinary=vi.mocked(fetch).getMockImplementation()!;
 const saved={status:'VERIFIED',evidence:[],verifier:'Synthetic inspector',updatedBy:'Synthetic inspector',updatedAt:queue.asOf,acceptance:createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Synthetic inspector',queue.asOf)};
 vi.mocked(fetch).mockImplementation((url,init)=>String(url)==='/api/housekeeping/dorm'?Promise.resolve(Response.json({day:queue.date,rooms:{},revision:0})):init?.method==='POST'?Promise.resolve(Response.json({ok:false,committed:true,workRevision:2,workState:saved,error:'Requirement confirmation incomplete'},{status:503})):String(url).startsWith('/api/housekeeping/work?')?Promise.resolve(Response.json({scope:'housekeeping-'+queue.date,revision:2,state:{[unit.id]:saved},removedIds:[]})):ordinary(url,init));
 source.turnover[0]={...unit} as any;m.work={[unit.id]:{status:'SUBMITTED',evidence:[],updatedAt:queue.asOf}};
 await render();const checks=view!.root.findAllByType('input').filter(n=>n.props.type==='checkbox');expect(checks).toHaveLength(40);await act(async()=>{for(const box of checks)box.props.onChange()});await act(async()=>view!.root.findByProps({'data-testid':'turnover-verify-'+unit.id}).props.onClick());
 expect(output()).toContain('Requirement confirmation remains incomplete');expectUnknown();expect(output()).not.toContain('1 / 1 READY');expect(output()).not.toContain('100%');const tile=view!.root.findByProps({'data-room-id':'room-8'});expect(tile.props['aria-label']).toContain('UNKNOWN');expect(tile.props['aria-label']).not.toContain('verified ready');expect(vi.mocked(fetch).mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(1);
});

it('Reception sees fourteen saved inspections after beds leave turnover, inside the inspection-only card after refresh and reopen',async()=>{
 const source=readinessFixture();m.state.role='Reception';m.permissions=rolePermissions.Reception;
 establishClientSecurity({id:'synthetic-front-desk',role:'Reception'},{id:'synthetic-front-desk',label:'Synthetic Front Desk',mode:'ROLE',properties:['8335835769864192'],permissions:m.permissions});
 const saved=Object.values(m.work)[0];
 m.work=Object.fromEntries(Array.from({length:14},(_,n)=>[`turnover-${queue.date}-saved-bed-${n}`,structuredClone(saved)]));
 source.turnover=source.turnover.slice(0,4);source.counts.turnoverItems=4;
 for(const item of source.turnover.slice(0,2))m.work[item.id]=saved;
 const before=JSON.stringify(m.work);await render();
 expect(summaryText()).toContain('14 inspections completed today · No beds awaiting inspection');
 expect(summaryText()).toContain('Today · Bed inspections');expect(card().findAllByProps({'data-testid':'inspection-day-summary'})).toHaveLength(1);expect(output()).not.toContain('2 / 4 READY');expect(output()).not.toContain('Today · Housekeeping turnover progress');
 await refresh();expect(summaryText()).toContain('14 inspections completed today · No beds awaiting inspection');
 await act(async()=>view!.unmount());view=undefined;await render();
 expect(summaryText()).toContain('14 inspections completed today · No beds awaiting inspection');
 expect(JSON.stringify(m.work)).toBe(before);expect(vi.mocked(fetch).mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(0);
});

it('does not replace unavailable counts with zero, and saved inspection facts survive a queue failure',async()=>{
 const source=readinessFixture();const saved=Object.values(m.work)[0];m.work={[`turnover-${queue.date}-saved-bed`]:saved};source.turnover=[];source.counts.turnoverItems=0;
 await render();expect(summaryText()).toContain('1 inspection completed today · No beds awaiting inspection');
 m.fail=true;await refresh();expect(summaryText()).toContain('1 inspection completed today · Awaiting inspection count unconfirmed');
 m.workStatus='OFFLINE';await act(async()=>view!.update(<FrontDeskCommand311/>));
 expect(summaryText()).toContain('Last confirmed · 1 inspection completed today · Awaiting inspection count unconfirmed');
 m.workStatus='SYNCED';m.fail=false;await refresh();expect(summaryText()).toContain('1 inspection completed today · No beds awaiting inspection');
 m.state.operatingDate='2026-10-20';await act(async()=>view!.update(<FrontDeskCommand311/>));expect(summaryText()).toContain('Saved inspection count unavailable');
});

it('shows rework and the independent inspector warning on the summaries before filling the form',async()=>{
 const source=readinessFixture();
 const date='2026-12-22',asOf=date+'T20:00:00Z';
 vi.setSystemTime(new Date(asOf));
 m.state.operatingDate=date;
 Object.assign(source,{date,asOf,turnoverTraining:{enabled:true,available:true,propertyId:source.property.id,revision:1}});
 source.turnover=source.turnover.slice(0,3);
 source.counts.turnoverItems=3;
 for(const item of source.turnover)Object.assign(item,{mappingConfidence:'EXACT_ID',releaseState:'RELEASED',readinessReason:'DEPARTURE'});
 Object.assign(source.turnover[2],{readinessReason:'PRIOR_RELEASE',conditionCheck:'DAILY_VACANCY',conditionCheckAfter:asOf});
 m.work={'verified-0':{status:'IN_PROGRESS',updatedBy:'Synthetic desk',evidence:[]},
    'verified-1':{status:'REJECTED',rejectionReason:'Stains on sheet',evidence:[]}};
 await render();
 const summary=(n:number)=>JSON.stringify(view!.root.findByProps({'data-testid':'inspection-summary-verified-'+n}).children.map((child:any)=>child.props?.children));
 expect(summary(0)).toContain('Another inspector required');
 expect(view!.root.findByProps({'data-testid':'turnover-check-verified-0-CORRECT_BED'}).props.disabled).toBe(true);
 expect(summary(1)).toContain('Stains on sheet');
 expect(summary(2)).toContain('Check condition');
});
