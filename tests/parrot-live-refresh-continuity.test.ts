import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({asOf:'2026-09-10T12:52:00.000Z',reads:0}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async()=>{f.reads++;return{state:{asOf:f.asOf,liveSales:{ok:true,source:'parrot',date:'2026-09-10',asOf:f.asOf,freshness:'LIVE',summary:{itemsSold:7},coverage:{truncated:false}}}}}}));
import {getFastParrotTodaySnapshot} from '@/server/parrot-today-fast';
beforeEach(()=>{f.asOf='2026-09-10T12:52:00.000Z';f.reads=0;vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-09-10T12:53:00.000Z'));vi.stubGlobal('fetch',vi.fn(()=>{throw Error('Ordinary reads must not call providers')}));});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()});
it('serves the confirmed atomic population immediately while a separate refresh may be running',async()=>{
 const result=await getFastParrotTodaySnapshot();expect(result).toMatchObject({asOf:f.asOf,freshness:'LIVE',summary:{itemsSold:7}});expect(f.reads).toBe(1);expect(fetch).not.toHaveBeenCalled();
});
it('returns genuine LAST CONFIRMED evidence without waiting or renewing its source clock',async()=>{
 f.asOf='2026-09-10T12:47:00.000Z';const result=await getFastParrotTodaySnapshot();expect(result.asOf).toBe(f.asOf);expect(result.freshness).toBe('STALE');expect(result.warning).toContain('LAST CONFIRMED');expect(fetch).not.toHaveBeenCalled();
});
it('reports expired evidence as unknown instead of replaying old counts as live',async()=>{
 f.asOf='2026-09-10T12:37:00.000Z';await expect(getFastParrotTodaySnapshot()).rejects.toThrow('unknown');expect(fetch).not.toHaveBeenCalled();
});
