import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';

const mocks=vi.hoisted(()=>({documents:new Map<string,unknown>(),permission:true,actor:{id:'synthetic-owner',displayName:'Synthetic Owner'},writes:[] as Array<{scope:string;state:any}>}));
vi.mock('@/server/binding-store',()=>({upsertRequirement:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session'})})}));
vi.mock('@/server/access-control',()=>({permissionDenied:()=>Response.json({error:'Permission required'},{status:403}),userHasPermissionResolved:async()=>mocks.permission}));
vi.mock('@/server/house-store',()=>({sessionUser:async()=>mocks.actor,getSharedDocument:async(scope:string)=>mocks.documents.get(scope)??null,saveSharedDocument:async(scope:string,state:unknown,revision:number)=>{mocks.writes.push({scope,state});mocks.documents.set(scope,{state,revision:revision+1});return {ok:true};}}));
vi.mock('@/server/cloudbeds-capacity',()=>({capacitySnapshotScope:()=> 'synthetic-capacity'}));
vi.mock('@/server/capacity-control',()=>({capacityControlLedgerScope:()=> 'synthetic-ledger',submitCapacityResolution:vi.fn(),getCapacityControlView:async()=>({controls:((mocks.documents.get('synthetic-capacity') as any)?.state.snapshot.signals??[]).map((signal:any)=>({record:{id:'synthetic-control',signalId:signal.id}}))})}));
import {POST} from '@/app/api/system/e2e/capacity/route';

beforeEach(()=>{vi.stubEnv('HOUSEOS_E2E','1');vi.useFakeTimers();mocks.documents.clear();mocks.writes=[];mocks.permission=true;});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();});
const request=()=>POST(new Request('http://127.0.0.1/api/system/e2e/capacity',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'SEED_CONFLICT',seed:'synthetic-clock'})}));

describe('disposable capacity fixture follows the existing operating date',()=>{
 it.each([
  ['2026-11-26T12:59:59Z','2026-11-25','2026-11-26'],
  ['2026-11-26T13:00:00Z','2026-11-26','2026-11-27'],
  ['2026-11-27T01:20:00Z','2026-11-26','2026-11-27'],
 ])('keeps source and stay dates coherent at %s',async(at,date,nextDate)=>{
  vi.setSystemTime(new Date(at));const response=await request();expect(response.status).toBe(200);
  const snapshot=mocks.writes.find(row=>row.scope==='synthetic-capacity')!.state.snapshot;
  expect(snapshot.date).toBe(date);expect(snapshot.asOf).toBe(new Date(at).toISOString());expect(snapshot.horizonEnd>date).toBe(true);
  expect(snapshot.signals).toHaveLength(1);expect(snapshot.signals[0]).toMatchObject({date,capacity:1,demandUnits:2,excessUnits:1});
  expect(snapshot.signals[0].reservations.map((row:any)=>[row.checkIn,row.checkOut])).toEqual([[date,nextDate],[date,nextDate]]);
 });
 it('remains absent outside the explicit E2E server',async()=>{vi.stubEnv('HOUSEOS_E2E','');expect((await request()).status).toBe(404);expect(mocks.writes).toEqual([]);});
 it('preserves the system-configuration authority boundary',async()=>{mocks.permission=false;expect((await request()).status).toBe(403);expect(mocks.writes).toEqual([]);});
});
