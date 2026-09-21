import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({session:vi.fn(),run:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:mocks.session}));
vi.mock('@/server/atlas-shadow-service',()=>({AtlasShadowError:class AtlasShadowError extends Error{},runAtlasShadow:mocks.run}));
import {POST} from '@/app/api/atlas/shadow/route';
describe('Live Shadow HTTP authorization boundary',()=>{
 beforeEach(()=>{mocks.session.mockReset();mocks.run.mockReset()});
 it('denies anonymous access before reading the request body',async()=>{mocks.session.mockResolvedValue(null);const response=await POST(new Request('http://house.test/api/atlas/shadow',{method:'POST',body:'not-json'}));expect(response.status).toBe(401);expect(mocks.run).not.toHaveBeenCalled()});
 it('passes only the authenticated server actor to the shadow service',async()=>{const user={id:'GM',role:'General Manager'};mocks.session.mockResolvedValue(user);mocks.run.mockResolvedValue({mode:'LIVE_SHADOW',actionTaken:false});const response=await POST(new Request('http://house.test/api/atlas/shadow',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({question:'What matters?',occurrenceId:'EVENT-1'})}));expect(response.status).toBe(200);expect(mocks.run).toHaveBeenCalledWith(user,{question:'What matters?',occurrenceId:'EVENT-1'})});
});
