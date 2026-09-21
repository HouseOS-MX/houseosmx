import {describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({session:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:mocks.session}));
vi.mock('@/server/atlas-tool-layer',()=>({atlasToolRegistryFor:vi.fn(),executeAtlasTool:vi.fn()}));
import {GET,POST} from '@/app/api/atlas/tools/route';
describe('Atlas tool HTTP boundary',()=>{
 it('denies anonymous registry discovery',async()=>{mocks.session.mockResolvedValueOnce(null);const response=await GET();expect(response.status).toBe(401);expect(await response.json()).toMatchObject({error:{code:'UNAUTHORIZED'}});});
 it('denies anonymous execution without parsing or executing the request',async()=>{mocks.session.mockResolvedValueOnce(null);const response=await POST(new Request('http://house.test/api/atlas/tools',{method:'POST',body:'not-json'}));expect(response.status).toBe(401);expect(await response.json()).toMatchObject({error:{code:'UNAUTHORIZED'}});});
});
