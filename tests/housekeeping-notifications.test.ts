import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({doc:{revision:1,state:{A:{status:'IN_PROGRESS',evidence:[],updatedBy:'Synthetic Cleaner'},B:{status:'OPEN',evidence:[]}}} as any,reads:0,metadata:0,subscriber:null as any}));
vi.mock('@/server/backend-revision-bus',()=>({subscribeBackendRevisions:(subscriber:any)=>{f.subscriber=subscriber;queueMicrotask(()=>subscriber.status(true));return()=>{}}}));
vi.mock('@/server/house-store',()=>({getSharedDocumentMetadata:vi.fn(async()=>{f.metadata++;return{revision:f.doc.revision}}),getSharedDocument:vi.fn(async()=>{f.reads++;return structuredClone(f.doc)})}));
import {watchHousekeeping} from '@/server/housekeeping-changes';
import {applyHousekeepingWorkAction} from '@/domain/housekeeping-workflow';
import {TURNOVER_ACCEPTANCE_CRITERIA} from '@/domain/turnover-acceptance';
const stops:Array<()=>void>=[];
beforeEach(()=>{vi.useFakeTimers();f.reads=0;f.metadata=0;f.doc={revision:1,state:{A:{status:'IN_PROGRESS',evidence:[],updatedBy:'Synthetic Cleaner'},B:{status:'OPEN',evidence:[]}}}});
afterEach(()=>{stops.splice(0).forEach(stop=>stop());vi.useRealTimers()});
describe('canonical change notices',()=>{
 it('fans private push to two devices without periodic metadata or full-document reads',async()=>{
  const a=vi.fn(),b=vi.fn();stops.push(watchHousekeeping('2026-11-03',{change:a,error:vi.fn()}),watchHousekeeping('2026-11-03',{change:b,error:vi.fn()}));await vi.advanceTimersByTimeAsync(1);
  const initialReads=f.reads;f.doc.state.A=applyHousekeepingWorkAction(f.doc.state.A,'SUBMIT','Synthetic Cleaner');f.doc.revision++;
  f.subscriber.change({scope:'housekeeping-2026-11-03',fromRevision:1,revision:2,keys:['A']});await vi.advanceTimersByTimeAsync(300000);
  expect(a.mock.lastCall?.[0]).toEqual({scope:'housekeeping-2026-11-03',fromRevision:1,revision:2,keys:['A']});expect(b.mock.lastCall).toEqual(a.mock.lastCall);
  expect(JSON.stringify(a.mock.calls)).not.toContain('Synthetic Cleaner');expect(JSON.stringify(a.mock.calls)).not.toContain('SUBMITTED');expect(f.reads-initialReads).toBe(0);expect(f.metadata).toBe(1);
 });
 it('reconnects with a reset notice so lost revisions cannot be mistaken for a complete delta',async()=>{
  const a=vi.fn();const stop=watchHousekeeping('2026-11-03',{change:a,error:vi.fn()});await vi.advanceTimersByTimeAsync(1);stop();f.doc.revision=9;f.doc.state.B.status='IN_PROGRESS';
  const b=vi.fn();stops.push(watchHousekeeping('2026-11-03',{change:b,error:vi.fn()}));await vi.advanceTimersByTimeAsync(1);expect(b.mock.lastCall?.[0]).toMatchObject({fromRevision:null,revision:9,keys:null});
 });
 it('represents removals and bounds larger deltas to canonical reset',async()=>{
  const change=vi.fn();stops.push(watchHousekeeping('2026-11-03',{change,error:vi.fn()}));await vi.advanceTimersByTimeAsync(1);delete f.doc.state.B;f.doc.revision++;f.subscriber.change({scope:'housekeeping-2026-11-03',fromRevision:1,revision:2,keys:['B']});expect(change.mock.lastCall?.[0].keys).toEqual(['B']);
  for(let n=0;n<40;n++)f.doc.state['X'+n]={status:'OPEN'};f.doc.revision++;f.subscriber.change({scope:'housekeeping-2026-11-03',fromRevision:2,revision:3,keys:null});expect(change.mock.lastCall?.[0].keys).toBeNull();
 });
 it('limits outage recovery to three metadata reads, then canonical recovery on rejoin',async()=>{
  const change=vi.fn(),status=vi.fn();stops.push(watchHousekeeping('2026-11-03',{change,status,error:vi.fn()}));await vi.advanceTimersByTimeAsync(1);expect(f.metadata).toBe(1);
  f.subscriber.status(false);await vi.advanceTimersByTimeAsync(300000);expect(f.metadata).toBe(4);
  f.subscriber.status(false);await vi.advanceTimersByTimeAsync(300000);expect(f.metadata).toBe(4);
  f.doc.revision=8;f.subscriber.status(true);await vi.advanceTimersByTimeAsync(1);expect(f.metadata).toBe(5);expect(change.mock.lastCall?.[0]).toMatchObject({revision:8,fromRevision:null,keys:null});expect(status).toHaveBeenCalledWith(false);
 });
 it('ignores duplicate and older notices, preserving canonical revision high-water',async()=>{
  const change=vi.fn();stops.push(watchHousekeeping('2026-11-03',{change,error:vi.fn()}));await vi.advanceTimersByTimeAsync(1);
  f.subscriber.change({scope:'housekeeping-2026-11-03',fromRevision:1,revision:3,keys:['A']});f.subscriber.change({scope:'housekeeping-2026-11-03',fromRevision:1,revision:2,keys:['B']});expect(change).toHaveBeenCalledTimes(2);expect(change.mock.lastCall?.[0].revision).toBe(3);
 });
 it('confirms an unchanged revision on reconnect and ignores metadata overtaken by a push',async()=>{
  const change=vi.fn(),error=vi.fn();stops.push(watchHousekeeping('2026-11-03',{change,error}));await vi.advanceTimersByTimeAsync(1);
  f.subscriber.status(true);await vi.advanceTimersByTimeAsync(1);expect(change).toHaveBeenCalledTimes(2);expect(change.mock.lastCall?.[0]).toMatchObject({revision:1,fromRevision:null});
  f.subscriber.status(true);f.subscriber.change({scope:'housekeeping-2026-11-03',fromRevision:1,revision:2,keys:['A']});await vi.advanceTimersByTimeAsync(1);
  expect(change.mock.lastCall?.[0].revision).toBe(2);expect(error).not.toHaveBeenCalled();
 });
 it('submission stays SUBMITTED; same-actor verification is denied and independent physical acceptance is required',()=>{
  const submitted=applyHousekeepingWorkAction(f.doc.state.A,'SUBMIT','Synthetic Cleaner');expect(submitted.status).toBe('SUBMITTED');
  const criteria=TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id);
  expect(()=>applyHousekeepingWorkAction(submitted,'VERIFY','Synthetic Cleaner',undefined,undefined,criteria)).toThrow();
  expect(()=>applyHousekeepingWorkAction(submitted,'VERIFY','Synthetic Inspector')).toThrow();
  expect(applyHousekeepingWorkAction(submitted,'VERIFY','Synthetic Inspector',undefined,undefined,criteria).status).toBe('VERIFIED');
 });
});
