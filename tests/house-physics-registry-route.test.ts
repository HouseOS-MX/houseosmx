import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({session:vi.fn(),permission:vi.fn(),read:vi.fn(),model:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'session'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:mocks.session}));
vi.mock('@/server/access-control',()=>({userHasPermissionResolved:mocks.permission,permissionDenied:(permission:string)=>Response.json({ok:false,error:`Permission required: ${permission}.`},{status:403})}));
vi.mock('@/server/house-physics-registry-store',()=>({readPhysicsRegistry:mocks.read,registryReadModel:mocks.model,attachPhysicsEvidence:vi.fn(),createPhysicsRevisionCandidate:vi.fn(),governPhysicsRevision:vi.fn()}));
import {GET} from '@/app/api/physics/registry/route';

describe('House Physics Registry HTTP read boundary',()=>{
 beforeEach(()=>{for(const mock of Object.values(mocks))mock.mockReset();mocks.permission.mockResolvedValue(true)});
 it('denies anonymous reads before accessing evidence',async()=>{mocks.session.mockResolvedValue(null);expect((await GET()).status).toBe(401);expect(mocks.read).not.toHaveBeenCalled()});
 it('returns explicit JSON when the Registry is unavailable',async()=>{mocks.session.mockResolvedValue({id:'owner'});mocks.read.mockRejectedValue(new Error('sensitive upstream detail'));const response=await GET();expect(response.status).toBe(503);expect(response.headers.get('content-type')).toMatch(/application\/json/);expect(await response.json()).toEqual({ok:false,error:'House Physics temporarily unavailable.'})});
});
