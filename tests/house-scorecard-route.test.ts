import {beforeEach,describe,it,expect,vi} from 'vitest';
import {BAR_REPORT_PERMISSIONS,BAR_REPORT_PROPERTY} from '@/domain/bar-performance-access';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
const f=vi.hoisted(()=>({user:true,profile:{permissions:[] as string[],properties:[] as string[]},read:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:async()=>f.user?{id:'sample'}:null}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>f.profile}));
vi.mock('@/server/house-scorecard',()=>({readScorecard:f.read}));
import {GET} from '@/app/api/reports/house-scorecard/route';
const path='/tools/reports/house-scorecard';
const url=(q='from=2026-01-01&to=2026-01-04')=>new Request('https://houseos.invalid/api/reports/house-scorecard?'+q);
const permissions=[...BAR_REPORT_PERMISSIONS,'HOUSE_OVERVIEW_VIEW','GUEST_CASE_VIEW','OWNER_FINANCIAL_PULSE'];
beforeEach(()=>{
  f.user=true;f.profile.permissions=[...permissions];f.profile.properties=[BAR_REPORT_PROPERTY];
  f.read.mockReset().mockResolvedValue({days:[]});
});
describe('scorecard access',()=>{
  it('requires every source grant and the right property before any read',async()=>{
    f.user=false;expect((await GET(url())).status).toBe(401);f.user=true;
    for(const missing of permissions){
      f.profile.permissions=permissions.filter(p=>p!==missing);
      expect(canAccessProductionPath(f.profile as never,path)).toBe(false);
      expect((await GET(url())).status).toBe(403);
    }
    f.profile.permissions=permissions;f.profile.properties=['other'];
    expect((await GET(url())).status).toBe(403);
    expect(f.read).not.toHaveBeenCalled();
  });
  it('rejects invalid and ambiguous ranges before loading',async()=>{
    for(const q of ['from=2026-01-01','from=2026-02-29&to=2026-03-01','from=2026-01-01&to=2026-01-02&to=2026-01-03','from=2026-01-01&to=2026-02-01','from=2099-01-01&to=2099-01-05','property=other'])
      expect((await GET(url(q))).status).toBe(400);
    expect(f.read).not.toHaveBeenCalled();
  });
  it('keeps the manager and export permissions separate and never caches the report',async()=>{
    expect(canAccessProductionPath(f.profile as never,path)).toBe(true);
    const r=await GET(url());expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toContain('no-store');
    expect((await r.json()).canExport).toBe(false);
    expect(f.read).toHaveBeenCalledWith('2026-01-01','2026-01-04',{moments:false,manager:false,notes:false,schedule:false,inspections:false,briefs:false},expect.any(Date));
    f.profile.permissions.push('REPORT_EXPORT','HOUSE_MANAGER_DAILY');
    expect((await (await GET(url(''))).json()).canExport).toBe(true);
    const [from,to,allowed]=f.read.mock.calls[1];
    expect(new Date(from).getUTCDay()).toBe(5);expect(new Date(to).getUTCDay()).toBe(4);expect(allowed).toEqual({moments:false,manager:true,notes:false,schedule:false,inspections:false,briefs:false});
    f.profile.permissions.push('GUEST_MOMENTS_VIEW','GUEST_SENSITIVE_DATA','SCHEDULE_PROPERTY_VIEW','REPORT_HOUSEKEEPING_VIEW','DAILY_BRIEFING');
    await GET(url());
    expect(f.read.mock.calls[2][2]).toEqual({moments:true,manager:true,notes:true,schedule:true,inspections:true,briefs:true});
  });
  it('suppresses private source failure text',async()=>{
    f.read.mockRejectedValue(Error('internal detail'));const r=await GET(url());
    expect(r.status).toBe(503);expect(await r.text()).not.toContain('internal detail');
  });
});
