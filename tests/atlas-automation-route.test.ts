import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({user:vi.fn(),list:vi.fn(),create:vi.fn(),command:vi.fn(),run:vi.fn()}));
vi.mock('@/server/atlas-auth',()=>({currentAtlasUser:mocks.user,atlasUnauthorized:()=>Response.json({ok:false,error:'Atlas is private.'},{status:403})}));
vi.mock('@/server/atlas-automation-service',()=>({listAtlasAutomation:mocks.list,createDefaultAtlasAutomationPolicy:mocks.create,commandAtlasAutomationPolicy:mocks.command,runAtlasAutomation:mocks.run}));
import {GET,PATCH,POST} from '@/app/api/atlas/automation/route';

describe('Phase 14 HTTP authorization-before-automation boundary',()=>{
 beforeEach(()=>{for(const mock of Object.values(mocks))mock.mockReset()});
 it('denies anonymous policy reads before accessing policy state',async()=>{mocks.user.mockResolvedValue(null);expect((await GET()).status).toBe(403);expect(mocks.list).not.toHaveBeenCalled()});
 it('denies anonymous policy creation',async()=>{mocks.user.mockResolvedValue(null);expect((await POST()).status).toBe(403);expect(mocks.create).not.toHaveBeenCalled()});
 it('denies anonymous automation before parsing a command',async()=>{mocks.user.mockResolvedValue(null);const response=await PATCH(new Request('http://house.test/api/atlas/automation',{method:'PATCH',body:'not-json'}));expect(response.status).toBe(403);expect(mocks.run).not.toHaveBeenCalled()});
 it('routes lifecycle commands through the human-governance service',async()=>{mocks.user.mockResolvedValue({id:'owner'});mocks.command.mockResolvedValue({result:{ok:true,policy:{id:'policy-1'}},revision:2,globalEnabled:true});const response=await PATCH(new Request('http://house.test/api/atlas/automation',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({id:'policy-1',action:'ENABLE'})}));expect(response.status).toBe(200);expect(mocks.command).toHaveBeenCalledWith(expect.anything(),{id:'policy-1',action:'ENABLE'})});
 it('returns the complete denied eligibility decision without executing',async()=>{mocks.user.mockResolvedValue({id:'owner'});mocks.run.mockResolvedValue({result:{ok:false,code:'AUTOMATION_INELIGIBLE',message:'denied',state:{},decision:{eligible:false,checks:Array.from({length:16},(_,index)=>({name:`CHECK_${index}`,passed:false}))}}});const response=await PATCH(new Request('http://house.test/api/atlas/automation',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({id:'proposal-1',policyId:'policy-1',action:'AUTOMATE'})}));expect(response.status).toBe(409);expect((await response.json()).decision.checks).toHaveLength(16)});
});
