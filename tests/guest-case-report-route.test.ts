import {beforeEach,describe,expect,it,vi} from 'vitest';
const deps=vi.hoisted(()=>({user:vi.fn(),profile:vi.fn(),read:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:deps.user,readSharedDocumentFields:deps.read}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:deps.profile,permissionDenied:()=>Response.json({ok:false},{status:403})}));
import * as route from '@/app/api/reports/guest-cases/route';

const all=['TOOLS_REPORTS','REPORT_GUEST_VIEW','GUEST_CASE_VIEW','REPORT_EXPORT'];
const property='8335835769864192',query='startDate=2025-11-30&endDate=2025-12-01';
const request=(q=query)=>new Request('http://localhost/api/reports/guest-cases?'+q);
beforeEach(()=>{
 vi.resetAllMocks();deps.user.mockResolvedValue({id:'local'});deps.profile.mockResolvedValue({permissions:all,properties:[property]});
 deps.read.mockResolvedValue({revision:17,state:{guestCases:[],payments:['private']}});
});
describe('Saved guest case report authorization, dates and source failure',()=>{
 it('exposes one read-only route with a narrow source and no provider refresh or writes',async()=>{
  const result=await route.GET(request());
  expect(result.status).toBe(200);expect(result.headers.get('cache-control')).toContain('no-store');
  expect(deps.read).toHaveBeenCalledExactlyOnceWith('house',['guestCases']);
  expect(await result.json()).toEqual({ok:true,report:{selection:{startDate:'2025-11-30',endDate:'2025-12-01',status:'ALL'},rows:[],undatedClosures:0,unplaced:0},canExport:true});
  for(const name of ['POST','PUT','PATCH','DELETE'])expect(route).not.toHaveProperty(name);
 });
 it('requires an authenticated session and the case property before reading',async()=>{
  deps.user.mockResolvedValueOnce(null);expect((await route.GET(request())).status).toBe(401);
  deps.profile.mockResolvedValue({permissions:'ALL',properties:['elsewhere']});expect((await route.GET(request())).status).toBe(403);
  expect(deps.read).not.toHaveBeenCalled();
 });
 it.each(all.slice(0,3))('requires the specific %s grant even with aggregate guest access',async missing=>{
  deps.profile.mockResolvedValue({permissions:[...all.filter(p=>p!==missing),'GUEST_VIEW'],properties:[property]});
  expect((await route.GET(request())).status).toBe(403);expect(deps.read).not.toHaveBeenCalled();
 });
 it('keeps report viewing separate from the CSV export permission',async()=>{
  deps.profile.mockResolvedValue({permissions:all.filter(p=>p!=='REPORT_EXPORT'),properties:[property]});
  expect((await (await route.GET(request())).json()).canExport).toBe(false);
 });
 it.each(['startDate=2025-10-31','startDate=2025-02-31&endDate=2025-03-01',query+'&propertyId=other',query+'&startDate=2025-12-01',query+'&status=ALL&status=OPEN'])('rejects invalid or ambiguous scope before reading %s',async q=>{
  expect((await route.GET(request(q))).status).toBe(400);expect(deps.read).not.toHaveBeenCalled();
 });
 it.each([null,{state:{}},{state:{guestCases:null}}])('keeps missing source distinguishable from a confirmed empty array',async source=>{
  deps.read.mockResolvedValue(source);const result=await route.GET(request());
  expect(result.status).toBe(503);expect(await result.json()).not.toHaveProperty('report');
 });
 it('never sends private provider errors to the client',async()=>{
  deps.read.mockRejectedValue(Error('private fixture error'));const result=await route.GET(request());
  expect(result.status).toBe(503);expect(await result.text()).not.toContain('private fixture');
 });
});
