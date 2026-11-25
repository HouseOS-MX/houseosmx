import {beforeEach,describe,expect,it,vi} from 'vitest';
const source=vi.hoisted(()=>({archive:vi.fn()}));
vi.mock('@/server/parrot-history-read',()=>({getArchivedParrotDays:source.archive}));
import {getEventNightBarRevenue} from '@/server/event-night-bar-revenue';
import type {CalendarEvent} from '@/domain/tools';
const event={id:'e',type:'ACTIVITY',date:'2026-10-01',start:'19:30',end:'23:00'} as CalendarEvent;
const now=new Date('2026-10-02T18:00:00Z');
beforeEach(()=>vi.resetAllMocks());
describe('Field B canonical source boundary',()=>{
 it('reads exactly the existing coverage-checked report and chooses net instead of gross',async()=>{source.archive.mockResolvedValue(new Map([['2026-10-01',{date:'2026-10-01',revenue:1200,grossSales:1500,discounts:300,lastSyncAt:'2026-10-02T13:00:00Z'}]]));const result=await getEventNightBarRevenue(event,now);expect(source.archive).toHaveBeenCalledWith('2026-10-01','2026-10-01');expect(result.fact).toMatchObject({value:1200,verification:'VERIFIED_SOURCE',revenueSalesBasis:'NET_FINISHED_ORDER_SALES',recordedAt:'2026-10-02T13:00:00Z'});expect(result.fact?.source).toContain('2026-10-01');expect(result.explanation).toContain('not just the Activity/Event hours')});
 it('treats a complete canonical zero as verified',async()=>{source.archive.mockResolvedValue(new Map([['2026-10-01',{revenue:0,lastSyncAt:'2026-10-02T13:00:00Z'}]]));expect(await getEventNightBarRevenue(event,now)).toMatchObject({state:'VERIFIED_SOURCE',fact:{value:0}})});
 it('keeps the explicit calendar sales day independent of unspecified, overnight or multi-day Activity hours',async()=>{source.archive.mockResolvedValue(new Map([['2026-10-01',{revenue:1200,lastSyncAt:'2026-10-02T13:00:00Z'}]]));for(const patch of [{start:'TBD',end:'00:00'},{end:'02:00',endDate:'2026-10-02'},{endDate:'2026-10-03'}]){const result=await getEventNightBarRevenue({...event,...patch},now);expect(result).toMatchObject({state:'VERIFIED_SOURCE',serviceDate:'2026-10-01'});expect(result.explanation).toContain('sales after midnight on the following date are not included');}expect(source.archive.mock.calls).toEqual(Array(3).fill(['2026-10-01','2026-10-01']))});
 it('does not call an incomplete running or future day full-night revenue',async()=>{for(const date of ['2026-10-02','2026-10-03'])expect(await getEventNightBarRevenue({...event,date},now)).toMatchObject({state:'UNKNOWN'});expect(source.archive).not.toHaveBeenCalled()});
 it('leaves missing, invalid and incomplete archived facts unknown',async()=>{for(const day of [undefined,{revenue:1200,lastSyncAt:null},{revenue:NaN,lastSyncAt:'2026-10-02T13:00:00Z'}]){source.archive.mockResolvedValue(new Map(day?[['2026-10-01',day]]:[]));expect(await getEventNightBarRevenue(event,now)).toMatchObject({state:'UNKNOWN'})}});
 it('reports a failed source visibly while preserving independent Results availability',async()=>{source.archive.mockRejectedValue(new Error('Archive offline'));expect(await getEventNightBarRevenue(event,now)).toMatchObject({state:'UNKNOWN',explanation:expect.stringContaining('unavailable')})});
});
