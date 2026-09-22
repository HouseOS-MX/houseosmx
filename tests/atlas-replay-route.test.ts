import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({user:vi.fn(),configured:vi.fn(),run:vi.fn()}));
vi.mock('@/server/atlas-auth',()=>({currentAtlasUser:mocks.user,atlasUnauthorized:()=>Response.json({ok:false,error:'Atlas is private.'},{status:403})}));
vi.mock('@/server/atlas-openai',()=>({atlasProviderConfigured:mocks.configured}));
vi.mock('@/server/atlas-replay-service',()=>({runAtlasReplayEvaluation:mocks.run}));
vi.mock('@/server/atlas-model-provider',()=>({AtlasModelProviderError:class AtlasModelProviderError extends Error{code='MODEL_API_FAILURE';status=503}}));
import {GET,POST} from '@/app/api/atlas/replay/route';

const request=(body:unknown)=>new Request('http://house.test/api/atlas/replay',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
const isolate=()=>{process.env.VERCEL='1';process.env.VERCEL_ENV='preview';process.env.VERCEL_TARGET_ENV='houseos-isolated-preview';process.env.NEXT_PUBLIC_SUPABASE_URL='https://ibpervapzxpkpxhuownv.supabase.co'};

describe('Phase 8 hosted replay boundary',()=>{
 beforeEach(()=>{mocks.user.mockReset();mocks.configured.mockReset();mocks.run.mockReset();delete process.env.VERCEL;delete process.env.VERCEL_ENV;delete process.env.VERCEL_TARGET_ENV;delete process.env.NEXT_PUBLIC_SUPABASE_URL;delete process.env.SUPABASE_URL});

 it('denies anonymous and non-management users before running a replay',async()=>{
  isolate();mocks.user.mockResolvedValueOnce(null);
  expect((await POST(request({caseId:'P8-01'}))).status).toBe(403);
  mocks.user.mockResolvedValueOnce({id:'reception',role:'Reception'});
  expect((await POST(request({caseId:'P8-01'}))).status).toBe(403);
  expect(mocks.run).not.toHaveBeenCalled();
 });

 it('fails closed outside the isolated Vercel target and isolated Supabase project',async()=>{
  mocks.user.mockResolvedValue({id:'owner',role:'Owner'});
  process.env.VERCEL='1';process.env.VERCEL_TARGET_ENV='production';process.env.VERCEL_ENV='production';
  expect((await GET()).status).toBe(403);
  process.env.VERCEL_ENV='preview';process.env.VERCEL_TARGET_ENV='houseos-isolated-preview';process.env.NEXT_PUBLIC_SUPABASE_URL='https://wrongproject.supabase.co';
  expect((await GET()).status).toBe(403);
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  expect((await GET()).status).toBe(403);
  expect(mocks.run).not.toHaveBeenCalled();
 });

 it('reports a read-only fixture catalog without making a model call',async()=>{
  isolate();mocks.user.mockResolvedValue({id:'gm',role:'General Manager'});mocks.configured.mockResolvedValue(true);
  const response=await GET(),body=await response.json();
  expect(response.status).toBe(200);expect(body).toMatchObject({ok:true,readOnly:true,providerConfigured:true,environment:'houseos-isolated-preview',supabaseProject:'ibpervapzxpkpxhuownv'});expect(body.cases).toHaveLength(20);expect(body.cases.every((row:{sourceKind:string})=>row.sourceKind==='SYNTHETIC')).toBe(true);expect(mocks.run).not.toHaveBeenCalled();
 });

 it('runs only a known synthetic fixture and permits only a bounded question override',async()=>{
  isolate();mocks.user.mockResolvedValue({id:'owner',role:'Owner'});mocks.configured.mockResolvedValue(true);mocks.run.mockResolvedValue({caseId:'P8-01',readOnly:true,operationalMutationCount:0});
  const response=await POST(request({caseId:'P8-01',question:'Which issue deserves management attention?',sources:{injected:true}}));
  expect(response.status).toBe(200);expect(await response.json()).toMatchObject({ok:true,record:{caseId:'P8-01',readOnly:true,operationalMutationCount:0}});
  const supplied=mocks.run.mock.calls[0][0];expect(supplied.replay.operatorQuestion).toBe('Which issue deserves management attention?');expect(JSON.stringify(supplied)).not.toContain('injected');
 });

 it('rejects unknown replay cases and a missing provider without a model call',async()=>{
  isolate();mocks.user.mockResolvedValue({id:'gm',role:'General Manager'});mocks.configured.mockResolvedValue(true);
  expect((await POST(request({caseId:'P8-99'}))).status).toBe(400);
  mocks.configured.mockResolvedValue(false);
  expect((await POST(request({caseId:'P8-01'}))).status).toBe(503);
  expect(mocks.run).not.toHaveBeenCalled();
 });
});
