import {afterEach,expect,it,vi} from 'vitest';
import {staffSourceFixture} from './helpers/staff-overview-fixture';

const f=vi.hoisted(()=>{
  // Legacy readers capture the API key on import. Keep that path exercisable;
  // the fetch stub below still prevents every real external request.
  vi.stubEnv('CLOUDBEDS_API_KEY','synthetic-never-sent');vi.stubEnv('CLOUDBEDS_ACCOUNTING_TOKEN','synthetic-never-sent');
  return{network:vi.fn(),write:vi.fn(),pms:null as any};
});
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'isolated-owner-session'})})}));
vi.mock('@/server/house-store',async original=>({...await original<typeof import('@/server/house-store')>(),
  sessionUser:async()=>({id:'isolated-owner',active:true}),getSharedDocument:async(scope:string)=>scope.endsWith(':pms-today')?f.pms:null,
  saveSharedDocument:f.write,
}));
vi.mock('@/server/access-control',()=>({userHasPermissionResolved:async()=>true,permissionDenied:()=>Response.json({ok:false},{status:403})}));
import {GET} from '@/app/api/integrations/cloudbeds/finance/route';

afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs()});
it('a cold Overview open and retry fail unavailable without attempting any Cloudbeds request or canonical write',async()=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-14T18:00:00Z'));
  for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','HOUSEOS_PREVIEW_ISOLATED','VERCEL'])vi.stubEnv(key,'');
  vi.stubEnv('CLOUDBEDS_API_KEY','synthetic-never-sent');vi.stubEnv('CLOUDBEDS_ACCOUNTING_TOKEN','synthetic-never-sent');
  const scope='canonical:8335835769864192:pms-today';
  f.pms={scope,revision:1,state:{schemaVersion:1,domain:'pms-today',propertyId:'8335835769864192',source:'SYNTHETIC_SAVED',syncedAt:'2026-11-14T18:00:00Z',serviceDate:'2026-11-14',attempts:1,data:{...staffSourceFixture().today,date:'2026-11-14',asOf:'2026-11-14T18:00:00Z'}}};
  f.network.mockReset().mockImplementation(()=>{throw Error('Synthetic provider boundary: no actual egress')});f.write.mockReset().mockImplementation(()=>{throw Error('Synthetic boundary: no write')});
  vi.stubGlobal('fetch',f.network);
  for(let attempt=0;attempt<2;attempt++)expect((await GET()).status).toBe(502);
  expect(f.network.mock.calls.length).toBe(0);expect(f.write).not.toHaveBeenCalled();
});
