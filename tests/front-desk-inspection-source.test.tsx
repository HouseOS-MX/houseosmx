import React from 'react';
import {act, create, type ReactTestRenderer} from 'react-test-renderer';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {currentInspectionQueue, useFrontDeskInspectionSource} from '@/lib/use-front-desk-inspection-source';
import type {CloudbedsWorkQueue} from '@/domain/cloudbeds-work';

const security=vi.hoisted(()=>({generation:1,deny:vi.fn()}));
vi.mock('@/lib/client-security-context',async importOriginal=>({...await importOriginal<typeof import('@/lib/client-security-context')>(),getClientSecuritySnapshot:()=>({generation:security.generation}),isClientSecurityCurrent:(s:{generation:number})=>s.generation===security.generation,rejectCurrentAuthorization:security.deny}));
const date='2026-12-01', now=Date.parse(date+'T19:31:00Z');
const queue=(patch:Partial<CloudbedsWorkQueue>={}):CloudbedsWorkQueue=>({ok:true,date,asOf:new Date(now).toISOString(),property:{id:'8335835769864192',name:'Synthetic'},sourceFreshness:'LIVE',housekeepingAvailable:true,turnover:Array.from({length:30},(_,i)=>({id:'synthetic-'+i} as CloudbedsWorkQueue['turnover'][number])),arrivalReadiness:[],counts:{turnoverItems:30,arrivalReadinessItems:0,sameDayTurnarounds:0,unassignedDepartures:0,unassignedArrivals:0},...patch});
let result:ReturnType<typeof useFrontDeskInspectionSource>,root:ReactTestRenderer;
function Probe({scope='A'}:{scope?:string}){result=useFrontDeskInspectionSource(date,scope);return null;}
beforeEach(async()=>{vi.useFakeTimers();vi.setSystemTime(now);security.generation=1;security.deny.mockClear();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',vi.fn(async()=>Response.json(queue())));await act(async()=>{root=create(<Probe/>)});});
afterEach(async()=>{await act(async()=>root.unmount());vi.useRealTimers();vi.unstubAllGlobals();});

it('retains the thirty-bed snapshot and original clock after a failed refresh, without current authority',async()=>{
 await act(async()=>{await result.refresh();});const original=result.queue;
 vi.mocked(fetch).mockResolvedValueOnce(Response.json({error:'Unavailable'},{status:503}));
 await act(async()=>{await result.refresh();});
 expect(result.queue).toBe(original);expect(result.queue?.turnover).toHaveLength(30);expect(result.error).toContain('unavailable');
 expect(result.queue?.asOf).toBe(new Date(now).toISOString());
});
it('coalesces a held read instead of aborting it or starting duplicate polls',async()=>{
 let finish!:(r:Response)=>void;vi.mocked(fetch).mockImplementationOnce(()=>new Promise(r=>{finish=r;}));
 let a!:Promise<void>,b!:Promise<void>;await act(async()=>{a=result.refresh();b=result.refresh();});
 expect(a).toBe(b);expect(fetch).toHaveBeenCalledTimes(1);await act(async()=>{finish(Response.json(queue()));await a;});expect(result.queue?.turnover).toHaveLength(30);
});
it('an explicit control reread supersedes a held old response without adopting it afterward',async()=>{
 let finish!:(r:Response)=>void;vi.mocked(fetch).mockImplementationOnce(()=>new Promise(r=>{finish=r;}));let old!:Promise<void>;await act(async()=>{old=result.refresh();});
 const policy={propertyId:'8335835769864192',enabled:false,available:true,revision:1};vi.mocked(fetch).mockResolvedValueOnce(Response.json(queue({turnoverTraining:policy})));await act(async()=>{await result.refresh(true);});
 await act(async()=>{finish(Response.json(queue()));await old;});expect(result.queue?.turnoverTraining).toEqual(policy);expect(fetch).toHaveBeenCalledTimes(2);
});
it('cannot lose or downgrade a previously confirmed control revision',async()=>{
 const policy={propertyId:'8335835769864192',enabled:false,available:true,revision:2};vi.mocked(fetch).mockResolvedValueOnce(Response.json(queue({turnoverTraining:policy})));await act(async()=>{await result.refresh();});
 vi.mocked(fetch).mockResolvedValueOnce(Response.json(queue({turnoverTraining:{...policy,enabled:true,revision:1}})));await act(async()=>{await result.refresh();});expect(result.error).toContain('control');expect(result.queue?.turnoverTraining?.revision).toBe(2);
 vi.mocked(fetch).mockResolvedValueOnce(Response.json(queue()));await act(async()=>{await result.refresh();});expect(result.error).toContain('control');expect(result.queue?.turnoverTraining?.revision).toBe(2);
});
it('retains the last safe layout without current authority when physical hold controls become unavailable',async()=>{
 expect(currentInspectionQueue(queue({physicalBlocks:{status:'UNAVAILABLE',unitIds:null}}),date,now)).toBe(false);
 vi.mocked(fetch).mockResolvedValueOnce(Response.json(queue({physicalBlocks:{status:'CURRENT',unitIds:[]}})));await act(async()=>{await result.refresh();});const original=result.queue;
 vi.mocked(fetch).mockResolvedValueOnce(Response.json(queue({physicalBlocks:{status:'UNAVAILABLE',unitIds:null}})));await act(async()=>{await result.refresh();});expect(result.queue).toBe(original);expect(result.error).not.toBe('');
});
it('cannot lose established physical-control coverage while presenting a successful current queue',async()=>{
 vi.mocked(fetch).mockResolvedValueOnce(Response.json(queue({physicalBlocks:{status:'CURRENT',unitIds:[]}})));await act(async()=>{await result.refresh();});const original=result.queue;
 vi.mocked(fetch).mockResolvedValueOnce(Response.json(queue()));await act(async()=>{await result.refresh();});expect(result.queue).toBe(original);expect(result.error).not.toBe('');
});
it('retains an older successful snapshot as unconfirmed rather than accepting a source downgrade',async()=>{
 await act(async()=>{await result.refresh();});vi.mocked(fetch).mockResolvedValueOnce(Response.json(queue({asOf:new Date(now-60000).toISOString()})));
 await act(async()=>{await result.refresh();});expect(result.queue?.asOf).toBe(new Date(now).toISOString());expect(result.error).toContain('older');
});
it.each([{}, {sourceFreshness:'STALE'}, {housekeepingAvailable:false}, {property:{id:'other',name:'Other'}}, {date:'2026-11-30'}, {asOf:'bad'}, {asOf:new Date(now+1).toISOString()}, {asOf:new Date(now-300001).toISOString()}])('rejects missing or invalid current source evidence %j',async patch=>{
 vi.mocked(fetch).mockResolvedValueOnce(Response.json(Object.keys(patch).length?queue(patch as Partial<CloudbedsWorkQueue>):{}));await act(async()=>{await result.refresh();});expect(result.queue).toBeNull();expect(result.error).not.toBe('');
});
it('expires based on original source time without a provider request or clock restamp',async()=>{
 await act(async()=>{await result.refresh();});expect(currentInspectionQueue(result.queue,date,now+300000)).toBe(true);expect(currentInspectionQueue(result.queue,date,now+300001)).toBe(false);expect(currentInspectionQueue(result.queue,'2026-12-02',now)).toBe(false);expect(fetch).toHaveBeenCalledTimes(1);
});
it('preserves canonical pre07 Front Desk continuity without carrying the training calendar cohort',()=>{
 const next=Date.parse('2026-12-02T07:00:00Z');
 expect(currentInspectionQueue(queue({date:'2026-12-02',asOf:new Date(next).toISOString()}),'2026-12-01',next)).toBe(true);
 expect(currentInspectionQueue(queue({date:'2026-12-01',asOf:new Date(next).toISOString()}),'2026-12-01',next)).toBe(true);
 expect(currentInspectionQueue(queue({date:'2026-12-01',asOf:'2026-12-02T19:31:00Z'}),'2026-12-02',Date.parse('2026-12-02T19:31:00Z'))).toBe(false);
});
it('clears private rows and invokes normal access-loss handling on definite denial',async()=>{
 await act(async()=>{await result.refresh();});vi.mocked(fetch).mockResolvedValueOnce(Response.json({error:'Denied'},{status:403}));await act(async()=>{await result.refresh();});expect(result.queue).toBeNull();expect(result.restricted).toBe(true);expect(security.deny).toHaveBeenCalledOnce();
});
it('does not adopt a late response from the previous account/property scope',async()=>{
 let finish!:(r:Response)=>void;vi.mocked(fetch).mockImplementationOnce(()=>new Promise(r=>{finish=r;}));let pending!:Promise<void>;await act(async()=>{pending=result.refresh();});await act(async()=>root.update(<Probe scope="B"/>));await act(async()=>{finish(Response.json(queue()));await pending;});expect(result.queue).toBeNull();expect(result.error).toBe('');
});
it('distinguishes a genuine current empty queue from unavailable data',async()=>{
 vi.mocked(fetch).mockResolvedValueOnce(Response.json(queue({turnover:[],counts:{turnoverItems:0,arrivalReadinessItems:0,sameDayTurnarounds:0,unassignedDepartures:0,unassignedArrivals:0}})));await act(async()=>{await result.refresh();});expect(result.queue?.turnover).toEqual([]);expect(result.error).toBe('');expect(currentInspectionQueue(result.queue,date,now)).toBe(true);
});
