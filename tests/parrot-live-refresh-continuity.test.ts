import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({asOf:'2026-09-10T12:52:00.000Z',reads:0,build:null as null|(()=>unknown)}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async()=>{f.reads++;return{state:f.build!()}}}));
import {getFastParrotTodaySnapshot} from '@/server/parrot-today-fast';
import {normalizeParrotSnapshot} from '@/server/parrot';
import {normalizeParrotSoldItems} from '@/server/parrot-report-items';
import {normalizeParrotDrinkGame} from '@/server/parrot-drink-game';
beforeEach(()=>{f.asOf='2026-09-10T12:52:00.000Z';f.reads=0;vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-09-10T12:53:00.000Z'));vi.stubGlobal('fetch',vi.fn(()=>{throw Error('Ordinary reads must not call providers')}));
 f.build=()=>{const input={date:'2026-09-10',asOf:f.asOf,orders:[{uuid:'SYNTH-O',status:'FINISHED',total:70}],items:[{uuid:'SYNTH-I',orderUuid:'SYNTH-O',itemStatus:'ACTIVE',itemName:'Lager',categoryName:'Beer',quantity:7,createdAt:'2026-09-10T06:00:00-06:00'}],truncated:false,rateLimitRemaining:null};return{...normalizeParrotSoldItems(input),coordinatedVersion:1,propertyId:'8335835769864192',liveSales:normalizeParrotSnapshot(input),liveDrinkGame:normalizeParrotDrinkGame(input)};};
});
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
