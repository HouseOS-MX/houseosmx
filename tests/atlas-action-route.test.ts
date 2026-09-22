import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({user:vi.fn(),list:vi.fn(),propose:vi.fn(),decide:vi.fn()}));
vi.mock('@/server/atlas-auth',()=>({currentAtlasUser:mocks.user,atlasUnauthorized:()=>Response.json({ok:false,error:'Atlas is private.'},{status:403})}));
vi.mock('@/server/atlas-action-service',()=>({listAtlasActions:mocks.list,proposeAtlasAction:mocks.propose,decideAtlasAction:mocks.decide}));
import {GET,PATCH,POST} from '@/app/api/atlas/actions/route';

describe('Phase 10 HTTP authorization-before-action boundary',()=>{
 beforeEach(()=>{mocks.user.mockReset();mocks.list.mockReset();mocks.propose.mockReset();mocks.decide.mockReset()});
 it('denies anonymous queue reads before accessing action state',async()=>{mocks.user.mockResolvedValue(null);expect((await GET()).status).toBe(403);expect(mocks.list).not.toHaveBeenCalled()});
 it('denies anonymous proposal requests before parsing model or evidence data',async()=>{mocks.user.mockResolvedValue(null);const response=await POST(new Request('http://house.test/api/atlas/actions',{method:'POST',body:'not-json'}));expect(response.status).toBe(403);expect(mocks.propose).not.toHaveBeenCalled()});
 it('denies anonymous approval or execution before parsing the command',async()=>{mocks.user.mockResolvedValue(null);const response=await PATCH(new Request('http://house.test/api/atlas/actions',{method:'PATCH',body:'not-json'}));expect(response.status).toBe(403);expect(mocks.decide).not.toHaveBeenCalled()});
 it('rejects a non-synthetic target before the proposal service',async()=>{mocks.user.mockResolvedValue({id:'owner'});const response=await POST(new Request('http://house.test/api/atlas/actions',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({targetId:'real-event:1',response:{}})}));expect(response.status).toBe(400);expect(mocks.propose).not.toHaveBeenCalled()});
});
