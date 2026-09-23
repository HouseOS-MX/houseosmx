import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({user:vi.fn(),list:vi.fn(),create:vi.fn(),review:vi.fn()}));
vi.mock('@/server/atlas-auth',()=>({currentAtlasUser:mocks.user,atlasUnauthorized:()=>Response.json({ok:false,error:'Atlas is private.'},{status:403})}));
vi.mock('@/server/atlas-physics-learning-service',()=>({ATLAS_PHYSICS_LEARNING_FIXTURES:['RELEVANT_COMPLETE','RELEVANT_PARTIAL','DEPENDENT_MISSING','UNRELATED','STALE','CONFLICTING','LOW_QUALITY'],listAtlasPhysicsLearning:mocks.list,createAtlasPhysicsLearning:mocks.create,reviewAtlasPhysicsCandidate:mocks.review}));
import {GET,PATCH,POST} from '@/app/api/atlas/physics-learning/route';

describe('Phase 12 HTTP authorization and bounded input',()=>{
 beforeEach(()=>{for(const mock of Object.values(mocks))mock.mockReset()});
 it('denies anonymous reads before state access',async()=>{mocks.user.mockResolvedValue(null);expect((await GET()).status).toBe(403);expect(mocks.list).not.toHaveBeenCalled()});
 it('denies anonymous learning before parsing input',async()=>{mocks.user.mockResolvedValue(null);expect((await POST(new Request('http://house.test',{method:'POST',body:'bad'}))).status).toBe(403);expect(mocks.create).not.toHaveBeenCalled()});
 it('rejects unbounded learning fixtures',async()=>{mocks.user.mockResolvedValue({id:'owner'});const response=await POST(new Request('http://house.test',{method:'POST',body:JSON.stringify({verificationId:'v',propositionId:'p',fixture:'GUESS'})}));expect(response.status).toBe(400);expect(mocks.create).not.toHaveBeenCalled()});
 it('routes bounded learning identifiers',async()=>{mocks.user.mockResolvedValue({id:'owner'});mocks.create.mockResolvedValue({result:{ok:true,record:{id:'l'},created:true,duplicateSuppressed:false},revision:1});const response=await POST(new Request('http://house.test',{method:'POST',body:JSON.stringify({verificationId:'v',propositionId:'p',fixture:'RELEVANT_COMPLETE'})}));expect(response.status).toBe(200);expect(mocks.create).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({verificationId:'v',propositionId:'p'}))});
 it('requires a human note for governance',async()=>{mocks.user.mockResolvedValue({id:'owner'});const response=await PATCH(new Request('http://house.test',{method:'PATCH',body:JSON.stringify({candidateId:'c',action:'REJECT'})}));expect(response.status).toBe(400);expect(mocks.review).not.toHaveBeenCalled()});
});
