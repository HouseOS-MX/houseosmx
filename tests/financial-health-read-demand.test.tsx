import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {defaultCommercialWave1Policy} from '@/domain/commercial-wave1';

const f=vi.hoisted(()=>({path:'/operations/money',host:false,identity:'synthetic-owner',permission:true,property:'8335835769864192',verification:'AUTHENTICATED',observe:null as null|(()=>void),fetch:vi.fn(),interval:vi.fn(),clear:vi.fn(),next:null as Promise<Response>|null}));
vi.mock('next/navigation',()=>({usePathname:()=>f.path}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({verification:f.verification,user:{id:f.identity,role:'Owner'},profile:{id:f.identity,properties:[f.property],permissions:f.permission?['OWNER_FINANCIAL_HEALTH']:[]}})}));
vi.mock('react-dom',()=>({createPortal:(node:React.ReactNode)=>node}));
import {FinancialHealthBridge} from '@/components/FinancialHealthBridge';
let tree:ReactTestRenderer|undefined;
const text=()=>JSON.stringify(tree?.toJSON());
const model=()=>({ok:true,asOf:'2026-11-14T16:00:00Z',date:'2026-11-14',policy:defaultCommercialWave1Policy('2026-11-14T16:00:00Z'),policyRevision:3,policyActive:false,policyErrors:[],bedHealth:null,financial:{growth:[],targets:[],investment:{}},demand:{privateRoomDays:[],pickupAlerts:[],upgradeOpportunities:[],eventCheckpoints:[],warnings:[],seasonSignal:'SYNTHETIC_SAVED_SOURCE',averageOccupancyNext14:null},source:{mutationBoundary:'SYNTHETIC SAVED READ · no operational writes'}});
const render=async()=>act(async()=>{if(tree)tree.update(<FinancialHealthBridge/>);else tree=create(<FinancialHealthBridge/>)});
const host=async(on:boolean)=>{f.host=on;await act(async()=>f.observe?.())};
beforeEach(()=>{
 f.path='/operations/money';f.host=false;f.identity='synthetic-owner';f.permission=true;f.property='8335835769864192';f.verification='AUTHENTICATED';f.observe=null;f.next=null;f.fetch.mockReset();f.interval.mockReset().mockReturnValue(11);f.clear.mockReset();
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);const slot={};
 vi.stubGlobal('document',{body:{},querySelector:(selector:string)=>{expect(selector).toBe('[data-financial-health-v2-host]');return f.host?slot:null}});
 vi.stubGlobal('requestAnimationFrame',(fn:()=>void)=>{fn();return 1});vi.stubGlobal('cancelAnimationFrame',()=>{});vi.stubGlobal('MutationObserver',class{constructor(fn:()=>void){f.observe=fn}observe(){}disconnect(){f.observe=null}});
 vi.stubGlobal('window',{setInterval:f.interval,clearInterval:f.clear});
 vi.stubGlobal('fetch',f.fetch.mockImplementation(async(url:string,init?:RequestInit)=>{expect(url).toBe('/api/commercial/financial-health');expect(init?.method).toBeUndefined();expect(init?.cache).toBe('no-store');return f.next??Response.json(model())}));
});
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;expect(f.fetch.mock.calls.every(([,init])=>!init?.method||init.method==='GET')).toBe(true);vi.unstubAllGlobals()});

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
 f.host=true;await render();expect(text()).toContain('SYNTHETIC SAVED READ');if(boundary==='permission')f.permission=false;if(boundary==='property')f.property='other';if(boundary==='verification')f.verification='VERIFICATION_UNAVAILABLE';await render();expect(tree!.toJSON()).toBeNull();expect(f.fetch).toHaveBeenCalledTimes(1);expect((f.fetch.mock.calls[0][1].signal as AbortSignal).aborted).toBe(true);
});
it('resets the financial workspace on a different authorized user instead of sharing prior data/drafts',async()=>{
 f.host=true;await render();f.next=new Promise(()=>{});f.identity='synthetic-other-owner';await render();expect(f.fetch).toHaveBeenCalledTimes(2);expect(text()).not.toContain('SYNTHETIC SAVED READ');expect(text()).toContain('CONNECTING');
});
it('shows an actual source rejection explicitly and does not manufacture a successful result',async()=>{f.next=Promise.resolve(Response.json({ok:false,error:'Synthetic source unavailable'},{status:502}));f.host=true;await render();expect(text()).toContain('Synthetic source unavailable');expect(text()).not.toContain('SYNTHETIC SAVED READ');expect(text()).not.toContain('TARGETS ACTIVE')});
it('keeps the existing five-minute refresh only for the mounted panel and aborts the superseded read',async()=>{
 f.host=true;await render();const first=f.fetch.mock.calls[0][1].signal as AbortSignal;const tick=f.interval.mock.calls[0][0];await act(async()=>tick());expect(first.aborted).toBe(true);expect(f.fetch).toHaveBeenCalledTimes(2);expect(text()).toContain('SYNTHETIC SAVED READ');
});
