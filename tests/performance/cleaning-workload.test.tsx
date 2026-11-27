import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {dailyReadFixture} from '../helpers/daily-read-fixture';
import {staffDate,staffInstant} from '../helpers/staff-overview-fixture';
import {housekeepingQueueView} from '@/domain/housekeeping-queue-view';
import type {CloudbedsWorkState} from '@/domain/cloudbeds-work';
import {WorkloadConnection,constrainedConnections,enforceBudget,summarizeWorkload,type Measurement} from '../helpers/performance-workload';
const source=vi.hoisted(()=>({date:'',revision:17,work:{} as Record<string,CloudbedsWorkState>,audit:vi.fn()}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:{operatingDate:source.date,guestCases:[],scheduleAssignments:[]},addAudit:source.audit})}));
vi.mock('@/lib/use-cloudbeds-work-state',()=>({useCloudbedsWorkState:()=>({work:source.work,sync:{status:'SYNCED',revision:source.revision}})}));
import HousekeepingPage from '@/app/operations/housekeeping/page';
let view:ReactTestRenderer|undefined;
const text=(node:any):string=>typeof node==='string'?node:(node?.children??[]).map(text).join('');
const card=(id:string)=>view!.root.findByProps({'data-work-id':id});
const button=(id:string,label:string)=>card(id).findAllByType('button').find(node=>text(node)===label)!;
const flush=()=>act(async()=>{});
const mount=()=>act(async()=>{view=create(<HousekeepingPage/>)});
const unmount=async()=>{if(view)await act(async()=>view!.unmount());view=undefined};
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(staffInstant));source.date=staffDate;source.revision=17;source.work={};source.audit.mockClear();
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{setInterval:vi.fn(()=>1),clearInterval:vi.fn()});
});
afterEach(async()=>{await unmount();vi.unstubAllGlobals();vi.useRealTimers()});
const openBudget={requests:1,reads:1,writes:0,responseBytes:100*1024,pending:0};
// The real API adds the saved-source freshness envelope after queue projection.
const sourceQueue=()=>({...dailyReadFixture().queue,sourceFreshness:'LIVE' as const});

it.each(constrainedConnections)('gates real Cleaning queue and physical-action receipt under $name connection',async connection=>{
 const samples:Measurement[][]=[];
 for(let repeat=0;repeat<3;repeat++){
  source.work={};source.revision=17;const queue=sourceQueue(),projected=housekeepingQueueView(queue);
  const item=queue.turnover.find(row=>row.kind==='TURNOVER'&&row.ownerFunction==='Cleaning'&&row.workReleased!==false&&row.roomOccupied!==true)!;
  expect(item).toBeDefined();
  const network=new WorkloadConnection(connection,(path,init)=>{
   if(path==='/api/integrations/cloudbeds/operations?view=housekeeping')return{response:Response.json(process.env.HOUSEOS_PERF_NEGATIVE_CONTROL==='cleaning-full-payload'?queue:projected)};
   expect(path).toBe('/api/housekeeping/work');expect(init?.method).toBe('POST');const input=JSON.parse(String(init!.body));expect(input).toEqual({date:staffDate,workId:item.id,action:'START'});
   const workState:CloudbedsWorkState={status:'IN_PROGRESS',evidence:[],updatedAt:staffInstant,updatedBy:'Synthetic cleaner'};source.work={[item.id]:workState};source.revision++;
   return{response:Response.json({ok:true,workRevision:source.revision,workState})};
  });vi.stubGlobal('fetch',vi.fn(network.fetch));
  const phases:Measurement[]=[],open=network.mark();await mount();
  await network.drive(()=>expect(button(item.id,'Start')).toBeDefined(),flush);
  phases.push(network.measure('OPEN',open));enforceBudget(phases.at(-1)!,openBudget);
  expect(view!.root.findAllByProps({'data-work-id':item.id})).toHaveLength(1);expect(projected.turnover).toEqual(queue.turnover);
  const start=button(item.id,'Start').props.onClick,save=network.mark();await act(async()=>{start();start()});
  expect(card(item.id).props['aria-busy']).toBe(true);expect(text(card(item.id))).not.toContain('SAVED');
  await network.drive(()=>expect(text(card(item.id))).toContain('cleaning started'),flush);
  phases.push(network.measure('SAVE',save));enforceBudget(phases.at(-1)!,{requests:1,reads:0,writes:1,requestBytes:512,responseBytes:512,pending:0});
  expect(text(card(item.id))).toContain('SAVED');expect(source.audit).toHaveBeenCalledTimes(repeat+1);
  await unmount();const reopen=network.mark();await mount();await network.drive(()=>expect(card(item.id).props.className).toContain('in_progress'),flush);
  phases.push(network.measure('REOPEN',reopen));enforceBudget(phases.at(-1)!,openBudget);expect(button(item.id,'Submit for verification')).toBeDefined();expect(network.rows.filter(row=>row.method==='POST')).toHaveLength(1);
  await unmount();samples.push(phases);
 }
 summarizeWorkload('CLEANING',connection,samples);
});

it('bounds a lost Cleaning response to metadata plus one selected-record check, never replaying Start',async()=>{
 const queue=sourceQueue(),item=queue.turnover.find(row=>row.kind==='TURNOVER'&&row.workReleased!==false&&row.roomOccupied!==true)!;
 const state:CloudbedsWorkState={status:'IN_PROGRESS',evidence:[],updatedAt:staffInstant,updatedBy:'Synthetic cleaner'};
 const network=new WorkloadConnection(constrainedConnections[1],(path,init)=>{
  if(path.includes('/operations?'))return{response:Response.json(housekeepingQueueView(queue))};
  if(init?.method==='POST'){source.work={[item.id]:state};return{response:Response.json({ok:true,workRevision:18,workState:state}),loseReply:true}}
  if(path.startsWith('/api/shared/'))return{response:Response.json({scope:'housekeeping-'+staffDate,revision:18})};
  const query=new URL(path,'https://isolated.invalid').searchParams;expect(query.get('id')).toBe(item.id);expect(query.get('revision')).toBe('18');
  return{response:Response.json({scope:'housekeeping-'+staffDate,revision:18,state:{[item.id]:state},removedIds:[]})};
 });vi.stubGlobal('fetch',vi.fn(network.fetch));await mount();await network.drive(()=>expect(button(item.id,'Start')).toBeDefined(),flush);
 const stale=button(item.id,'Start').props.onClick;await act(async()=>stale());
 await network.drive(()=>expect(text(card(item.id))).toContain('No confirmation was received'),flush);
 const check=network.mark();await act(async()=>button(item.id,'Check saved work').props.onClick());
 await network.drive(()=>expect(text(card(item.id))).toContain('no receipt identifies this attempt'),flush);
 enforceBudget(network.measure('CHECK',check),{requests:2,reads:2,writes:0,requestBytes:0,responseBytes:1024,pending:0});
 await act(async()=>stale());expect(network.rows.filter(row=>row.method==='POST')).toHaveLength(1);expect(text(card(item.id))).not.toContain('Saved cleaning state confirmed');
});
