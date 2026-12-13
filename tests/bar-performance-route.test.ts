import {beforeEach,describe,it,expect,vi} from 'vitest';
import {BAR_REPORT_PERMISSIONS,BAR_REPORT_PROPERTY} from '@/domain/bar-performance-report';
const f=vi.hoisted(()=>({user:{id:'synthetic-reader'},profile:{permissions:[] as string[],properties:[] as string[],id:'synthetic',mode:'USER',label:'Synthetic reader'},read:vi.fn(),reference:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:async()=>f.user}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>f.profile}));
vi.mock('@/server/bar-performance-report',()=>({getBarPerformanceReport:f.read}));
vi.mock('@/server/bar-performance-reference',()=>({readBarReference:f.reference}));
import {GET} from '@/app/api/reports/bar-performance/route';
const url=(suffix='')=>'https://houseos.invalid/api/reports/bar-performance?'+new URLSearchParams({propertyId:BAR_REPORT_PROPERTY,startDate:'2026-11-28',endDate:'2026-11-28'})+suffix;
beforeEach(()=>{f.user={id:'synthetic-reader'};f.profile.permissions=[...BAR_REPORT_PERMISSIONS];f.profile.properties=[BAR_REPORT_PROPERTY];f.read.mockReset();f.read.mockResolvedValue({propertyId:BAR_REPORT_PROPERTY,days:[]});f.reference.mockReset();f.reference.mockResolvedValue({synthetic:true})});
describe('saved-only Bar Performance route',()=>{
 it('requires authentication before any source read',async()=>{f.user=null as unknown as typeof f.user;expect((await GET(new Request(url()))).status).toBe(401);expect(f.read).not.toHaveBeenCalled()});
 it.each(BAR_REPORT_PERMISSIONS)('denies a reader without %s without loading records',async permission=>{f.profile.permissions=f.profile.permissions.filter(p=>p!==permission);const r=await GET(new Request(url()));expect(r.status).toBe(403);expect(r.headers.get('cache-control')).toBe('no-store');expect(f.read).not.toHaveBeenCalled()});
 it('denies foreign property access and query substitution',async()=>{
  f.profile.properties=['foreign'];expect((await GET(new Request(url()))).status).toBe(403);f.profile.properties=[BAR_REPORT_PROPERTY];expect((await GET(new Request(url().replace(BAR_REPORT_PROPERTY,'foreign')))).status).toBe(400);expect(f.read).not.toHaveBeenCalled();
 });
 it.each(['&refresh=1','&startDate=2026-11-21','&provider=true'])('rejects unsupported or duplicate parameters %s',async suffix=>{expect((await GET(new Request(url(suffix)))).status).toBe(400);expect(f.read).not.toHaveBeenCalled()});
 it('returns the scoped report without any initialization/write call',async()=>{const r=await GET(new Request(url()));expect(r.status).toBe(200);expect(r.headers.get('cache-control')).toBe('no-store');expect(f.read).toHaveBeenCalledTimes(2);expect(f.read).toHaveBeenCalledWith('2026-11-28','2026-11-28',expect.any(String),expect.anything());expect(f.read).toHaveBeenCalledWith('2026-11-21','2026-11-21',expect.any(String),f.read.mock.calls[0][3]);expect((await r.json()).ok).toBe(true)});
 it('returns an honest unavailable state without leaking server errors',async()=>{f.read.mockRejectedValue(Error('synthetic private source internals'));const r=await GET(new Request(url()));expect(r.status).toBe(502);expect(await r.text()).not.toContain('private source internals')});
 it('reads independently chosen ranges with one shared private reference and preserves their labels',async()=>{f.read.mockImplementation(async(startDate:string,endDate:string)=>({propertyId:BAR_REPORT_PROPERTY,startDate,endDate,days:[]}));const r=await GET(new Request(url('&compareStartDate=2026-11-20&compareEndDate=2026-11-21')));expect(r.status).toBe(200);const body=await r.json();expect(body.report.startDate).toBe('2026-11-28');expect(body.report.comparison).toMatchObject({startDate:'2026-11-20',endDate:'2026-11-21'});expect(f.read).toHaveBeenCalledTimes(2);expect(f.reference).toHaveBeenCalledOnce();expect(f.read.mock.calls[0][3]).toBe(f.read.mock.calls[1][3])});
 it('does not duplicate the source read for identical periods',async()=>{await GET(new Request(url('&compareStartDate=2026-11-28&compareEndDate=2026-11-28')));expect(f.read).toHaveBeenCalledOnce()});
 it.each(['&compareStartDate=2026-11-21','&compareStartDate=2026-11-01&compareEndDate=2026-12-03','&compareStartDate=2026-11-28&compareEndDate=2026-11-21'])('rejects incomplete or invalid comparison range %s before source reads',async suffix=>{expect((await GET(new Request(url(suffix)))).status).toBe(400);expect(f.read).not.toHaveBeenCalled();expect(f.reference).not.toHaveBeenCalled()});
});

it('automatically compares a range with the nearest matching weekdays outside the selection',async()=>{
 f.read.mockImplementation(async(startDate:string,endDate:string)=>({propertyId:BAR_REPORT_PROPERTY,startDate,endDate,days:[]}));
 const r=await GET(new Request(url().replace('endDate=2026-11-28','endDate=2026-12-05')));
 const {report}=await r.json();
 expect(report.weekdayBaseline).toMatchObject({startDate:'2026-11-14',endDate:'2026-11-21'});
 expect(report.comparison).toBeUndefined();
});
it('keeps selected sales when the weekday lookup fails and never exposes the error',async()=>{
 f.read.mockResolvedValueOnce({days:[{net:777}]}).mockRejectedValueOnce(Error('private'));
 const r=await GET(new Request(url()));
 expect((await r.json()).report).toEqual({days:[{net:777}],weekdayBaseline:null});
});
