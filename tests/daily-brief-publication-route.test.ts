import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({user:vi.fn(),permission:vi.fn(),republish:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'existing-synthetic-session'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:mocks.user}));
vi.mock('@/server/access-control',()=>({userHasPermissionResolved:mocks.permission,permissionDenied:()=>Response.json({ok:false},{status:403})}));
vi.mock('@/server/published-daily-house-brief',()=>({republishDailyBrief:mocks.republish,readPublishedDailyBrief:async()=>null,publishDailyBrief:async()=>null,withCurrentDailyBriefExceptions:async(b:any)=>b}));
import {POST} from '@/app/api/operations/daily-brief/published/route';
const request=(body:unknown={date:'2026-10-03',expectedGeneratedAt:'2026-10-03T13:05:00Z'},origin='https://house.example')=>new Request('https://house.example/api/operations/daily-brief/published',{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify(body)});
beforeEach(()=>{vi.clearAllMocks();vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-03T14:00:00Z'));mocks.user.mockResolvedValue({role:'Owner',displayName:'Existing Owner'});mocks.permission.mockResolvedValue(true);mocks.republish.mockResolvedValue({generatedAt:'2026-10-03T14:00:00Z'});});
describe('Daily Brief publication authority',()=>{
 it('publishes today only for an authorized Owner and supplies the canonical actor',async()=>{const response=await POST(request());expect(response.status).toBe(200);expect(mocks.republish).toHaveBeenCalledWith('2026-10-03','Existing Owner','2026-10-03T13:05:00Z');expect((await response.json()).message).toContain('previous edition');});
 it.each([null,{role:'Reception'},{role:'General Manager'}])('does not grant publication to a read-only role %j',async(user)=>{mocks.user.mockResolvedValue(user);expect((await POST(request())).status).toBe(user?403:401);expect(mocks.republish).not.toHaveBeenCalled();});
 it('respects resolved permissions even for an Owner',async()=>{mocks.permission.mockResolvedValue(false);expect((await POST(request())).status).toBe(403);expect(mocks.republish).not.toHaveBeenCalled();});
 it('rejects a cross-origin publication',async()=>{expect((await POST(request(undefined,'https://outside.example'))).status).toBe(403);expect(mocks.republish).not.toHaveBeenCalled();});
 it.each(['2026-10-02','2026-10-04'])('rejects publication for another day %s',async(date)=>{expect((await POST(request({date,expectedGeneratedAt:'2026-10-03T13:05:00Z'}))).status).toBe(409);expect(mocks.republish).not.toHaveBeenCalled();});
 it('enforces the real Mexico City 07:00 boundary',async()=>{vi.setSystemTime(new Date('2026-10-03T12:59:59Z'));expect((await POST(request())).status).toBe(409);vi.setSystemTime(new Date('2026-10-03T13:00:00Z'));expect((await POST(request())).status).toBe(200);});
 it('shows regeneration failure and never reports an old Brief as success',async()=>{mocks.republish.mockResolvedValue(null);const response=await POST(request());expect(response.status).toBe(409);expect((await response.json()).error).toContain('not republished');});
});
