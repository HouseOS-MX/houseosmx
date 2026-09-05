import {beforeEach,describe,expect,it,vi} from 'vitest';
import {masterAccessProfile} from '@/config/access/permissions';
const mocks=vi.hoisted(()=>({session:vi.fn(),profile:vi.fn(),source:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'test-session'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:mocks.session}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:mocks.profile}));
vi.mock('@/server/revenue-strategy',()=>({getRevenueStrategyReadModel:mocks.source}));
import {GET} from '@/app/api/revenue/opportunities/route';
import {authorizeApi} from '@/server/api-authorization';
const user={id:'actor-1',userCode:'01',displayName:'Actor',active:true,role:'Owner',createdAt:'2026-09-05T00:00:00Z'};
beforeEach(()=>{vi.clearAllMocks();mocks.session.mockResolvedValue(user);mocks.profile.mockResolvedValue({...masterAccessProfile});mocks.source.mockResolvedValue({ok:true});});
describe('AV-001 actual route authorization before upstream reads',()=>{
 it('anonymous revenue access is rejected without calling Cloudbeds',async()=>{mocks.session.mockResolvedValue(null);expect((await GET()).status).toBe(401);expect(mocks.source).not.toHaveBeenCalled();});
 it('directory read permission does not reveal revenue',async()=>{mocks.profile.mockResolvedValue({...masterAccessProfile,permissions:['USER_VIEW']});expect((await GET()).status).toBe(403);expect(mocks.source).not.toHaveBeenCalled();});
 it('a revenue grant for another property is insufficient',async()=>{mocks.profile.mockResolvedValue({...masterAccessProfile,permissions:['ROOM_REVENUE_VIEW'],properties:['other-house']});expect((await GET()).status).toBe(403);expect(mocks.source).not.toHaveBeenCalled();});
 it('authorized revenue access reaches its source exactly once',async()=>{expect((await GET()).status).toBe(200);expect(mocks.source).toHaveBeenCalledTimes(1);});
 it('missing effective access fails closed',async()=>{mocks.profile.mockResolvedValue(null);expect((await authorizeApi(['ROOM_REVENUE_VIEW'])).response?.status).toBe(403);});
});
