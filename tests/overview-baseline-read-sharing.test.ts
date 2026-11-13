import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {row} from './helpers/current-demand-fixture';
const property='8335835769864192',stamp='2026-11-13T18:40:00.123000Z';
const requirement=()=>row('synthetic-baseline',{updatedAt:stamp});
let attempts:number,statuses:number[],serial:Promise<unknown>,proof:{schemaVersion:number;propertyId:string;proofs:Array<{id:string;updatedAt:string;controlUpdatedAt:string|null}>};
beforeEach(async()=>{
 vi.resetModules();vi.useFakeTimers();vi.spyOn(Math,'random').mockReturnValue(0);
 for(const k of ['VERCEL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'])vi.stubEnv(k,'');
 vi.stubEnv('SUPABASE_URL','https://proof.synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic_fixture');
 attempts=0;statuses=[];serial=Promise.resolve();proof={schemaVersion:1,propertyId:property,proofs:[{id:requirement().id,updatedAt:stamp,controlUpdatedAt:null}]};
 vi.stubGlobal('fetch',vi.fn(async(raw:string,init:RequestInit={})=>{
  const u=new URL(raw);if(u.origin!=='https://proof.synthetic.invalid'||(init.method||'GET')!=='GET')throw Error('Non-fixture request/write blocked');
  if(u.pathname==='/rest/v1/houseos_shared_documents')return Response.json([{scope:'commissioning-reset-v1:'+property,revision:1,state_json:{baseline:{schemaVersion:1}},updated_at:stamp,updated_by:'synthetic'}]);
  expect(u.pathname).toBe('/rest/v1/rpc/houseos_current_commissioning_baseline');expect([...u.searchParams]).toEqual([['p_property',property]]);
  attempts++;const status=statuses.shift()||200;
  // Controlled serialized heavy-read fixture, not a Production latency prediction.
  const result=serial.then(()=>new Promise<Response>(resolve=>setTimeout(()=>resolve(Response.json(status===200?proof:{message:'Synthetic storage rejection'},{status})),250)));
  serial=result.catch(()=>{});return result;
 }));
 await import('@/server/current-requirement-demand');
});
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllEnvs();vi.unstubAllGlobals()});
async function population(){const {getCurrentRequirementPopulation}=await import('@/server/current-requirement-demand');return getCurrentRequirementPopulation({requirements:[requirement()],runtime:{operatingDate:'2026-11-13',tasks:[],guestCases:[],rooms:{}},tools:{standards:[]},controls:{},queue:null,today:null,workDocument:null})}
async function finish<T>(pending:Promise<T>){const observed=pending.then(v=>({value:v}),error=>({error}));await Promise.resolve();await vi.runAllTimersAsync();return observed}

describe('complete canonical baseline read sharing',()=>{
 it('keeps a single complete population check and its source latency unchanged',async()=>{
  const start=Date.now(),outcome=await finish(population());if('error' in outcome)throw outcome.error;
  console.info(JSON.stringify({evidence:'ISOLATED_SINGLE_RPC_WORKLOAD',consumers:1,proofRequests:attempts,elapsedMs:Date.now()-start}));
  expect(attempts).toBe(1);expect(outcome.value.historical[0].reasonCode).toBe('COMMISSIONING_BASELINE');
 });
 it('coalesces concurrent complete population checks without changing classification or proof validation',async()=>{
  const module=await import('@/server/current-requirement-demand'),start=Date.now();
  const requests=Array.from({length:5},()=>module.getCurrentRequirementPopulation({requirements:[requirement()],runtime:{operatingDate:'2026-11-13',tasks:[],guestCases:[],rooms:{}},tools:{standards:[]},controls:{},queue:null,today:null,workDocument:null}));
  const outcomes=await finish(Promise.all(requests));if('error' in outcomes)throw outcomes.error;
  const results=outcomes.value;console.info(JSON.stringify({evidence:'ISOLATED_SERIAL_RPC_WORKLOAD',consumers:5,proofRequests:attempts,elapsedMs:Date.now()-start,automaticWrites:vi.mocked(fetch).mock.calls.filter(([,i])=>i?.method&&i.method!=='GET').length}));
  expect(attempts).toBe(1);for(const result of results){expect(result.current).toHaveLength(0);expect(result.historical[0].reasonCode).toBe('COMMISSIONING_BASELINE');expect(result.context.commissioningBaselineRetiredIds).toEqual(new Set([requirement().id]));expect(result.sourceEstablished).toBe(false)}
 });
 it('never caches completed proof or hides newer human work/control timestamps',async()=>{
  const first=await finish(population());expect('value' in first).toBe(true);
  proof.proofs[0].updatedAt='2026-11-13T18:40:01.123000Z';const stale=await finish(population());expect('error' in stale&&String(stale.error)).toContain('changed during read');expect(attempts).toBe(2);
  proof.proofs[0].updatedAt=stamp;proof.proofs[0].controlUpdatedAt=stamp;const changed=await finish(population());expect('error' in changed&&String(changed.error)).toContain('changed during read');expect(attempts).toBe(3);
 });
 it('does not share mutable proof objects between consumers',async()=>{
  const {readCommissioningBaselineProof}=await import('@/server/binding-store');const pending=finish(Promise.all([readCommissioningBaselineProof(),readCommissioningBaselineProof()]));await vi.runAllTimersAsync();const result=await pending;if('error' in result)throw result.error;const [a,b]=result.value;a.proofs[0].id='changed-by-fixture';expect(b.proofs[0].id).toBe('synthetic-baseline');expect(attempts).toBe(1);
 });
 it('shares the existing retry sequence and recovers without adding attempts',async()=>{
  const {readCommissioningBaselineProof}=await import('@/server/binding-store');statuses=[500,200];const result=await finish(Promise.all([readCommissioningBaselineProof(),readCommissioningBaselineProof()]));expect('value' in result).toBe(true);expect(attempts).toBe(2);
 });
 it('propagates exhausted failures to every waiter, clears the rejected read, and allows a fresh check',async()=>{
  const {readCommissioningBaselineProof}=await import('@/server/binding-store');statuses=[500,500,500];const result=await finish(Promise.allSettled([readCommissioningBaselineProof(),readCommissioningBaselineProof()]));if('error' in result)throw result.error;expect(result.value.map(r=>r.status)).toEqual(['rejected','rejected']);expect(attempts).toBe(3);
  const recovered=await finish(readCommissioningBaselineProof());expect('value' in recovered).toBe(true);expect(attempts).toBe(4);
 });
 it.each([{schemaVersion:2,propertyId:property,proofs:[]},{schemaVersion:1,propertyId:'wrong-property',proofs:[]}])('still rejects invalid/property-mismatched proof',async invalid=>{
  proof=invalid;const result=await finish(population());expect('error' in result&&String(result.error)).toContain('Canonical baseline proof is unavailable');
 });
 it('keeps distinct callers own Requirement/control consistency checks when a read is shared',async()=>{
  const {commissioningBaselineRetiredIds}=await import('@/server/commissioning-baseline');const result=await finish(Promise.allSettled([commissioningBaselineRetiredIds([requirement()],{}),commissioningBaselineRetiredIds([{...requirement(),updatedAt:'2026-11-13T18:40:01.123001Z'}],{})]));if('error' in result)throw result.error;expect(result.value[0].status).toBe('fulfilled');expect(result.value[1].status).toBe('rejected');expect(attempts).toBe(1);
 });
});
