import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {overviewAccommodationPayload,overviewPropertyId} from './helpers/overview-accommodation-fixture';
const f=vi.hoisted(()=>({finance:vi.fn(),business:vi.fn(),collect:vi.fn(),bed:vi.fn()}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsFinance:f.finance,getCanonicalCloudbedsBusiness:f.business,getCanonicalCloudbedsReporting:vi.fn()}));
vi.mock('@/server/accommodation-performance',()=>({refreshOverviewAccommodationPerformance:f.collect}));
vi.mock('@/server/overview-financial-pulse',()=>({refreshOverviewBedFinancialFacts:f.bed}));
import {refreshSharedFinancialSources} from '@/server/revenue-saved-inputs';
import {withLiveSourceRefresh} from '@/server/live-source-policy';
beforeEach(()=>{vi.clearAllMocks();f.finance.mockRejectedValue(Error('Synthetic finance unavailable'));f.business.mockRejectedValue(Error('Synthetic business unavailable'));f.collect.mockResolvedValue(overviewAccommodationPayload());f.bed.mockResolvedValue({required:0,confirmed:0});});
afterEach(()=>vi.restoreAllMocks());
const run=(read?:Parameters<typeof refreshSharedFinancialSources>[0])=>withLiveSourceRefresh(overviewPropertyId,'CLOUDBEDS',()=>refreshSharedFinancialSources(read));
it('reuses the exact early result without collecting either date again or calling unavailable Finance successful',async()=>{
 const result=await run(Promise.resolve({...overviewAccommodationPayload(),ok:true as const}));expect(f.collect).not.toHaveBeenCalled();expect(result.accommodation).toBe(true);expect(result.finance).toBe(false);expect(result.business).toBe(false);expect(result.management).toBe(false);
});
it('does not retry a failed early collection through the legacy late path',async()=>{
 const result=await run(Promise.resolve(null));expect(f.collect).not.toHaveBeenCalled();expect(result.accommodation).toBe(false);
});
it('preserves normal standalone financial collection when no early result was supplied',async()=>{
 const result=await run();expect(f.collect).toHaveBeenCalledOnce();expect(result.accommodation).toBe(true);
});
it('requires existing producer authority before invoking any saved financial collectors',async()=>{
 await expect(refreshSharedFinancialSources()).rejects.toThrow('shared refresh');expect(f.finance).not.toHaveBeenCalled();expect(f.business).not.toHaveBeenCalled();expect(f.collect).not.toHaveBeenCalled();expect(f.bed).not.toHaveBeenCalled();
});
