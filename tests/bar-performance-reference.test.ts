import {it,expect,vi} from 'vitest';
const f=vi.hoisted(()=>({read:vi.fn()}));
vi.mock('@/server/house-store',()=>({readSharedDocumentFields:f.read}));
import {parseBarReference,readBarReference,BAR_REFERENCE_SCOPE} from '@/server/bar-performance-reference';
import {syntheticBarReference} from './helpers/bar-performance-fixture';
it('validates a reconciled reference and strips unknown/private extra fields at every boundary',()=>{
 const fixture=syntheticBarReference(),raw={...fixture,secret:'PRIVATE_ROOT',days:fixture.days.map(d=>({...d,guestEmail:'PRIVATE_DAY',hours:d.hours.map(h=>({...h,privateReceipt:'PRIVATE_HOUR'}))}))};
 const parsed=parseBarReference(raw);expect(parsed?.days).toHaveLength(31);expect(JSON.stringify(parsed)).not.toContain('PRIVATE_');expect(parsed?.days[27].net).toBe(400);
});
it('rejects mixed property/dates, missing hours, inconsistent totals, unsafe links and future source clocks',()=>{
 for(const change of[(r:any)=>r.propertyId='foreign',(r:any)=>r.days[0].date='2026-10-31',(r:any)=>r.days[0].hours.pop(),(r:any)=>r.days[0].hours[0].net=999,(r:any)=>r.sourceSheet='javascript:alert(1)',(r:any)=>r.capturedAt='2099-01-01T00:00:00Z']){const fixture=syntheticBarReference();change(fixture);expect(parseBarReference(fixture)).toBeNull();}
});
it('reads only a private saved reference, never installs it or treats a failed read as zero data',async()=>{
 f.read.mockRejectedValue(Error('synthetic unavailable'));const absent=await readBarReference();expect(absent.days).toEqual([]);expect(absent.sourceHash).toBe('');expect(f.read).toHaveBeenLastCalledWith(BAR_REFERENCE_SCOPE,expect.any(Array));
 f.read.mockResolvedValue({state:syntheticBarReference()});expect((await readBarReference()).days).toHaveLength(31);
});
