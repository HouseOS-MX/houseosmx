import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {defaultCommercialWave1Policy} from '@/domain/commercial-wave1';

const f=vi.hoisted(()=>({path:'/operations/money',host:false,identity:'synthetic-owner',role:'Owner',permission:true,property:'8335835769864192',verification:'AUTHENTICATED',observe:null as null|(()=>void),fetch:vi.fn(),interval:vi.fn(),clear:vi.fn(),next:null as Promise<Response>|null,write:null as Promise<Response>|null}));
vi.mock('next/navigation',()=>({usePathname:()=>f.path}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({verification:f.verification,user:{id:f.identity,role:f.role},profile:{id:f.identity,properties:[f.property],permissions:f.permission?['OWNER_FINANCIAL_HEALTH']:[]}})}));
vi.mock('react-dom',()=>({createPortal:(node:React.ReactNode)=>node}));
import {FinancialHealthBridge} from '@/components/FinancialHealthBridge';
let tree:ReactTestRenderer|undefined;
const text=()=>JSON.stringify(tree?.toJSON());
const model=()=>({ok:true,asOf:'2026-11-14T16:00:00Z',date:'2026-11-14',policy:defaultCommercialWave1Policy('2026-11-14T16:00:00Z'),policyRevision:3,policyActive:false,policyErrors:[],bedHealth:null,financial:{growth:[],targets:[],investment:{}},demand:{privateRoomDays:[],pickupAlerts:[],upgradeOpportunities:[],eventCheckpoints:[],warnings:[],seasonSignal:'SYNTHETIC_SAVED_SOURCE',averageOccupancyNext14:null},source:{mutationBoundary:'SYNTHETIC SAVED READ · no operational writes'}});
const render=async()=>act(async()=>{if(tree)tree.update(<FinancialHealthBridge/>);else tree=create(<FinancialHealthBridge/>)});
const host=async(on:boolean)=>{f.host=on;await act(async()=>f.observe?.())};
const editFloor=async(value='987654')=>{await act(async()=>tree!.root.findByType('button').props.onClick());await act(async()=>tree!.root.findAllByType('input')[0].props.onChange({target:{value}}))};
const floor=()=>tree!.root.findAllByType('input')[0]?.props.value;
const saveDraft=async()=>act(async()=>tree!.root.findAllByType('button').find(button=>button.children.includes('Save draft'))!.props.onClick());
beforeEach(()=>{
 f.path='/operations/money';f.host=false;f.identity='synthetic-owner';f.role='Owner';f.permission=true;f.property='8335835769864192';f.verification='AUTHENTICATED';f.observe=null;f.next=null;f.write=null;f.fetch.mockReset();f.interval.mockReset().mockReturnValue(11);f.clear.mockReset();
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);const slot={};
 vi.stubGlobal('document',{body:{},querySelector:(selector:string)=>{expect(selector).toBe('[data-financial-health-v2-host]');return f.host?slot:null}});
 vi.stubGlobal('requestAnimationFrame',(fn:()=>void)=>{fn();return 1});vi.stubGlobal('cancelAnimationFrame',()=>{});vi.stubGlobal('MutationObserver',class{constructor(fn:()=>void){f.observe=fn}observe(){}disconnect(){f.observe=null}});
 vi.stubGlobal('window',{setInterval:f.interval,clearInterval:f.clear});
 vi.stubGlobal('fetch',f.fetch.mockImplementation(async(url:string,init?:RequestInit)=>{expect(url).toBe('/api/commercial/financial-health');if(init?.method==='PUT'){expect(f.write).not.toBeNull();return f.write!}expect(init?.method).toBeUndefined();expect(init?.cache).toBe('no-store');return f.next??Response.json(model())}));
});
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;expect(f.fetch.mock.calls.every(([,init])=>!init?.method||init.method==='GET'||init.method==='PUT'&&f.write!==null)).toBe(true);vi.useRealTimers();vi.unstubAllGlobals()});

it.each(['expenses','pnl','budget','payments','history'])('%s has no Financial Health host, request or interval',async()=>{await render();expect(tree!.toJSON()).toBeNull();expect(f.fetch).not.toHaveBeenCalled();expect(f.interval).not.toHaveBeenCalled()});
it.each(['/operations/overview','/operations/staff-overview','/app','/owner'])('%s never starts this unrelated bridge even when a stale host was retained',async path=>{f.path=path;f.host=true;await render();expect(tree!.toJSON()).toBeNull();expect(f.fetch).not.toHaveBeenCalled();expect(f.interval).not.toHaveBeenCalled()});
it('starts exactly one existing read/interval only when Revenue is selected, then cancels both when it leaves',async()=>{
 await render();await host(true);expect(f.fetch).toHaveBeenCalledTimes(1);expect(text()).toContain('Financial health');expect(text()).toContain('SYNTHETIC SAVED READ');expect(f.interval).toHaveBeenCalledWith(expect.any(Function),300000);
 const signal=f.fetch.mock.calls[0][1].signal as AbortSignal;expect(signal.aborted).toBe(false);await host(false);expect(signal.aborted).toBe(true);expect(f.clear).toHaveBeenCalledWith(11);expect(tree!.toJSON()).toBeNull();expect(f.fetch).toHaveBeenCalledTimes(1);
 await host(true);expect(f.fetch).toHaveBeenCalledTimes(2);expect(text()).toContain('SYNTHETIC SAVED READ');
});
it('does not let late results from a removed panel populate a newly reopened panel',async()=>{
 let finish!:(response:Response)=>void;f.next=new Promise(resolve=>{finish=resolve});f.host=true;await render();const signal=f.fetch.mock.calls[0][1].signal as AbortSignal;
 await host(false);f.next=null;await host(true);await act(async()=>finish(Response.json({...model(),source:{mutationBoundary:'OLD PRIVATE RESPONSE'}})));expect(signal.aborted).toBe(true);expect(text()).not.toContain('OLD PRIVATE RESPONSE');expect(text()).toContain('SYNTHETIC SAVED READ');
});
it.each(['permission','property','verification'] as const)('does not retrieve or retain financial data after %s becomes unauthorized',async boundary=>{
 f.host=true;await render();expect(text()).toContain('SYNTHETIC SAVED READ');if(boundary==='permission')f.permission=false;if(boundary==='property')f.property='other';if(boundary==='verification')f.verification='CONFIRMED_UNAUTHENTICATED';await render();expect(tree!.toJSON()).toBeNull();expect(f.fetch).toHaveBeenCalledTimes(1);expect((f.fetch.mock.calls[0][1].signal as AbortSignal).aborted).toBe(true);
});
it('resets the financial workspace on a different authorized user instead of sharing prior data/drafts',async()=>{
 f.host=true;await render();f.next=new Promise(()=>{});f.identity='synthetic-other-owner';await render();expect(f.fetch).toHaveBeenCalledTimes(2);expect(text()).not.toContain('SYNTHETIC SAVED READ');expect(text()).toContain('CONNECTING');
});
it('shows an actual source rejection explicitly and does not manufacture a successful result',async()=>{f.next=Promise.resolve(Response.json({ok:false,error:'Synthetic source unavailable'},{status:502}));f.host=true;await render();expect(text()).toContain('Synthetic source unavailable');expect(text()).toContain('UNAVAILABLE');expect(text()).not.toContain('CONNECTING');expect(text()).not.toContain('SYNTHETIC SAVED READ');expect(text()).not.toContain('TARGETS ACTIVE')});
it('keeps the existing five-minute refresh only for the mounted panel and aborts the superseded read',async()=>{
 f.host=true;await render();const first=f.fetch.mock.calls[0][1].signal as AbortSignal;const tick=f.interval.mock.calls[0][0];await act(async()=>tick());expect(first.aborted).toBe(true);expect(f.fetch).toHaveBeenCalledTimes(2);expect(text()).toContain('SYNTHETIC SAVED READ');
});

it('retains an unsaved financial-target draft when the same authorized Owner leaves and reopens Revenue',async()=>{
 f.host=true;await render();await editFloor();expect(floor()).toBe(987654);
 await host(false);expect(tree!.toJSON()).toBeNull();expect(f.fetch).toHaveBeenCalledTimes(1);expect(f.clear).toHaveBeenCalledWith(11);
 await host(true);expect(floor()).toBe(987654);expect(f.fetch).toHaveBeenCalledTimes(2);
});
it('retains the same Owner draft through transient verification failure without protected UI, reads or timers while paused',async()=>{
 f.host=true;await render();await editFloor();const signal=f.fetch.mock.calls[0][1].signal as AbortSignal;
 f.verification='VERIFICATION_UNAVAILABLE';await render();expect(tree!.toJSON()).toBeNull();expect(signal.aborted).toBe(true);expect(f.clear).toHaveBeenCalledWith(11);expect(f.fetch).toHaveBeenCalledTimes(1);expect(f.interval).toHaveBeenCalledTimes(1);
 f.verification='AUTHENTICATED';await render();expect(floor()).toBe(987654);expect(f.fetch).toHaveBeenCalledTimes(2);
});
it('preserves dirty text and its original CAS revision across fresh canonical reads, then surfaces an actual conflict',async()=>{
 f.host=true;await render();await editFloor();
 const newer=model();newer.policy.financial.monthlyBedRevenueFloor=222222;newer.policyRevision=7;
 f.next=Promise.resolve(Response.json(newer));await act(async()=>f.interval.mock.calls[0][0]());expect(floor()).toBe(987654);
 f.write=Promise.resolve(Response.json({ok:false,error:'Wave 1 policy changed while you were editing. Refresh and try again.',current:newer},{status:409}));await saveDraft();
 const sent=JSON.parse(f.fetch.mock.calls.find(([,init])=>init?.method==='PUT')![1].body);
 expect(sent.expectedRevision).toBe(3);expect(sent.policy.financial.monthlyBedRevenueFloor).toBe(987654);expect(sent.publish).toBe(false);
 expect(text()).toContain('changed while you were editing');expect(floor()).toBe(987654);expect(f.fetch).toHaveBeenCalledTimes(3);
});
it('updates a clean editor to the canonical policy and revision after a fresh read',async()=>{
 f.host=true;await render();const newer=model();newer.policy.financial.monthlyBedRevenueFloor=222222;newer.policyRevision=7;
 f.next=Promise.resolve(Response.json(newer));await act(async()=>f.interval.mock.calls[0][0]());await editFloor();
 f.write=Promise.resolve(Response.json({ok:false,error:'Synthetic conflict'},{status:409}));await saveDraft();
 expect(JSON.parse(f.fetch.mock.calls.find(([,init])=>init?.method==='PUT')![1].body).expectedRevision).toBe(7);
});
it('retains the draft and explicit error after an isolated save failure without inventing confirmation',async()=>{
 f.host=true;await render();await editFloor();f.write=Promise.resolve(Response.json({ok:false,error:'Synthetic durable write unavailable'},{status:503}));await saveDraft();
 expect(text()).toContain('Synthetic durable write unavailable');expect(floor()).toBe(987654);expect(f.fetch).toHaveBeenCalledTimes(2);
 await host(false);await host(true);expect(floor()).toBe(987654);
});
it('reads back a successful isolated save and reopens the confirmed policy instead of the old draft',async()=>{
 f.host=true;await render();await editFloor();const saved=model();saved.policy.financial.monthlyBedRevenueFloor=987654;saved.policyRevision=4;
 f.write=Promise.resolve(Response.json({ok:true,policy:saved.policy,revision:4}));f.next=Promise.resolve(Response.json(saved));await saveDraft();
 expect(f.fetch.mock.calls.map(([,init])=>init?.method??'GET')).toEqual(['GET','PUT','GET']);expect(tree!.root.findAllByType('input')).toHaveLength(0);
 await act(async()=>tree!.root.findByType('button').props.onClick());expect(floor()).toBe(987654);
 await host(false);await host(true);expect(floor()).toBe(987654);
});
it.each(['identity','role','permission','property','sign-out'] as const)('clears an unsaved draft on definitive %s scope change',async boundary=>{
 f.host=true;await render();await editFloor();
 if(boundary==='identity')f.identity='synthetic-other-owner';if(boundary==='role')f.role='General Manager';if(boundary==='permission')f.permission=false;if(boundary==='property')f.property='other';if(boundary==='sign-out')f.verification='CONFIRMED_UNAUTHENTICATED';
 await render();expect(floor()).toBeUndefined();expect(text()).not.toContain('987654');
 if(boundary==='permission')f.permission=true;if(boundary==='property')f.property='8335835769864192';if(boundary==='sign-out')f.verification='AUTHENTICATED';
 await render();expect(floor()).toBeUndefined();await editFloor('123456');expect(floor()).toBe(123456);
});

it.each(['hidden','paused','unmounted'] as const)('finishes an already submitted write without a hidden post-save GET when %s',async boundary=>{
 f.host=true;await render();await editFloor();let finish!:(response:Response)=>void;
 f.write=new Promise(resolve=>{finish=resolve});let pending!:Promise<void>;
 await act(async()=>{pending=tree!.root.findAllByType('button').find(button=>button.children.includes('Save draft'))!.props.onClick()});
 const put=f.fetch.mock.calls.find(([,init])=>init?.method==='PUT')!;expect(put[1].signal).toBeUndefined();
 if(boundary==='hidden')await host(false);if(boundary==='paused'){f.verification='VERIFICATION_UNAVAILABLE';await render()}if(boundary==='unmounted'){await act(async()=>tree!.unmount());tree=undefined}
 const saved=model();saved.policy.financial.monthlyBedRevenueFloor=987654;saved.policyRevision=4;
 await act(async()=>{finish(Response.json({ok:true,policy:saved.policy,revision:4}));await pending});
 expect(f.fetch.mock.calls.map(([,init])=>init?.method??'GET')).toEqual(['GET','PUT']);
 if(boundary!=='unmounted'){
  let readback!:(response:Response)=>void;f.next=new Promise(resolve=>{readback=resolve});
  if(boundary==='hidden')await host(true);else{f.verification='AUTHENTICATED';await render()}
  expect(text()).toContain('Save accepted');expect(text()).toContain('Canonical readback pending');expect(text()).toContain('LAST CONFIRMED');expect(floor()).toBe(987654);
  await act(async()=>readback(Response.json(saved)));expect(text()).not.toContain('Canonical readback pending');expect(f.fetch.mock.calls.filter(([,init])=>init?.method==='PUT')).toHaveLength(1);expect(floor()).toBe(987654);
 }
});
it.each(['hidden','paused'] as const)('aborts an in-flight post-save readback when %s without replaying the durable write',async boundary=>{
 f.host=true;await render();await editFloor();let readback!:(response:Response)=>void;
 f.next=new Promise(resolve=>{readback=resolve});const saved=model();saved.policy.financial.monthlyBedRevenueFloor=987654;saved.policyRevision=4;
 f.write=Promise.resolve(Response.json({ok:true,policy:saved.policy,revision:4}));let pending!:Promise<void>;
 await act(async()=>{pending=tree!.root.findAllByType('button').find(button=>button.children.includes('Save draft'))!.props.onClick()});
 expect(f.fetch).toHaveBeenCalledTimes(3);const signal=f.fetch.mock.calls[2][1].signal as AbortSignal;
 if(boundary==='hidden')await host(false);else{f.verification='VERIFICATION_UNAVAILABLE';await render()}
 expect(signal.aborted).toBe(true);await act(async()=>{readback(Response.json({...saved,source:{mutationBoundary:'LATE CANCELLED READBACK'}}));await pending});
 f.next=Promise.resolve(Response.json(saved));if(boundary==='hidden')await host(true);else{f.verification='AUTHENTICATED';await render()}
 expect(text()).not.toContain('LATE CANCELLED READBACK');expect(text()).not.toContain('Canonical readback pending');expect(f.fetch.mock.calls.filter(([,init])=>init?.method==='PUT')).toHaveLength(1);expect(floor()).toBe(987654);
});
it('qualifies retained financial data with its original timestamp after a long-hidden reopen until a fresh read succeeds',async()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-14T16:00:00Z'));
 f.host=true;await render();await editFloor();await host(false);vi.setSystemTime(new Date('2026-11-14T20:00:00Z'));
 let finish!:(response:Response)=>void;f.next=new Promise(resolve=>{finish=resolve});await host(true);
 expect(text()).toContain('LAST CONFIRMED');expect(text()).toContain('2026-11-14T16:00:00Z');expect(text()).toContain('Refreshing');expect(text()).not.toContain('2026-11-14T20:00:00Z');expect(floor()).toBe(987654);
 const fresh={...model(),asOf:'2026-11-14T20:00:00Z'};await act(async()=>finish(Response.json(fresh)));
 expect(text()).not.toContain('LAST CONFIRMED');expect(text()).not.toContain('Refreshing');expect(floor()).toBe(987654);
});
it('keeps the original retained timestamp and explicit unavailable qualification if reopening refresh fails',async()=>{
 f.host=true;await render();await host(false);f.next=Promise.resolve(Response.json({ok:false,error:'Synthetic read unavailable'},{status:503}));await host(true);
 expect(text()).toContain('LAST CONFIRMED');expect(text()).toContain('2026-11-14T16:00:00Z');expect(text()).toContain('Refresh unavailable');expect(text()).toContain('Synthetic read unavailable');
});

it('shows partial financial actuals and inventory warnings through reopening, failed read and recovery without writes',async()=>{
 const saved={...model(),freshness:{state:'LAST_CONFIRMED',confirmedAt:'2026-11-14T16:00:00Z',ageMs:360000},bedHealth:{
  period:'November 2026',currency:'MXN',actualMTD:3000,floor:null,priorYearFullMonth:null,growthPct:null,growthTarget:null,governingTarget:null,governingReason:'NOT_CONFIGURED',priorYearMTD:null,historicalProgressPct:null,paceModel:'EVEN',expectedByToday:null,paceVariance:null,paceVariancePct:null,paceState:'UNAVAILABLE',remainingToFloor:null,remainingToTarget:null,daysRemainingIncludingToday:17,requiredPerRemainingDay:null,referenceAdr:null,paceForecast:null,next14BookedRevenueEstimate:null,expectedFutureRevenueAtPace:null,actionableGapAtForecast:null,floorGapAtForecast:null,forecastState:'UNAVAILABLE',assessment:'UNAVAILABLE',assessmentLabel:'Partial saved actuals',recoveryDays:[],forecastMethod:'Unavailable',historicalMethod:'Unavailable',diamoStatus:'NOT_CONNECTED',
 },demand:{...model().demand,warnings:['Synthetic inventory unavailable; no recommendations are confirmed.']}};
 const verify=()=>{expect(text()).toContain('3,000');expect(text()).toContain('SOURCE / POLICY NOTES');expect(text()).toContain(saved.demand.warnings[0]);expect(text()).toContain(saved.asOf);expect(text()).not.toContain('REVENUE ACTIONS');};
 f.host=true;f.next=Promise.resolve(Response.json(saved));await render();verify();
 await host(false);f.next=Promise.resolve(Response.json(saved));await host(true);verify();
 await host(false);f.next=Promise.resolve(Response.json({ok:false,error:'Synthetic saved read unavailable'},{status:503}));await host(true);verify();expect(text()).toContain('Refresh unavailable');
 await host(false);f.next=Promise.resolve(Response.json(saved));await host(true);verify();expect(text()).not.toContain('Synthetic saved read unavailable');
 expect(f.fetch).toHaveBeenCalledTimes(4);expect(f.fetch.mock.calls.every(([,init])=>!init?.method)).toBe(true);
});
it('distinguishes a successful write from a failed canonical readback and keeps the editor open',async()=>{
 f.host=true;await render();await editFloor();const saved=model();saved.policy.financial.monthlyBedRevenueFloor=987654;saved.policyRevision=4;
 f.write=Promise.resolve(Response.json({ok:true,policy:saved.policy,revision:4}));f.next=Promise.resolve(Response.json({ok:false,error:'Synthetic readback unavailable'},{status:503}));await saveDraft();
 expect(text()).toContain('Save accepted');expect(text()).toContain('Canonical readback pending');expect(text()).toContain('Synthetic readback unavailable');expect(floor()).toBe(987654);
});
