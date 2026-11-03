import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({leases:new Map<string,number>(),pms:vi.fn(),guests:vi.fn(),nationality:vi.fn(),queue:vi.fn(),turnover:vi.fn(),dob:vi.fn(),party:vi.fn(),birthday:vi.fn(),capacity:vi.fn(),items:vi.fn(),inventory:vi.fn(),week:vi.fn()}));
vi.mock('@/server/shared-refresh-lease',()=>({tryAcquireSharedRefreshLease:async(scope:string,ms:number)=>{if((f.leases.get(scope)||0)>Date.now())return{acquired:false,expiresAt:new Date(f.leases.get(scope)!).toISOString()};const expires=Date.now()+ms;f.leases.set(scope,expires);return{acquired:true,expiresAt:new Date(expires).toISOString()}}}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsToday:f.pms,getCanonicalCloudbedsGuests:f.guests,getCanonicalCloudbedsNationalities:f.nationality}));
vi.mock('@/server/cloudbeds-operations',()=>({getCloudbedsOperationsQueue:f.queue}));
vi.mock('@/server/turnover-source-refresh',()=>({refreshTurnoverSource:f.turnover}));
vi.mock('@/server/cloudbeds-dob-snapshot',()=>({getCloudbedsDobSnapshot:f.dob}));
vi.mock('@/server/cloudbeds-travel-party',()=>({getCloudbedsTravelPartySummary:f.party,getBirthdayPartyContexts:f.birthday}));
vi.mock('@/server/cloudbeds-capacity',()=>({getCloudbedsCapacitySnapshot:f.capacity}));
vi.mock('@/server/parrot-report-items',()=>({getParrotSoldItemsReport:f.items}));
vi.mock('@/server/parrot',()=>({getParrotInventorySnapshot:f.inventory}));
vi.mock('@/server/parrot-week-fast',()=>({getFastParrotWeekSnapshot:f.week}));
vi.mock('@/server/canonical-refresh-diagnostics',()=>({withCanonicalSourceRequest:(run:()=>unknown)=>run()}));
import {refreshLiveSource,LIVE_PROPERTY} from '@/server/live-source-refresh';
import {liveSourceRefreshAllowed} from '@/server/live-source-policy';
import {GET} from '@/app/api/system/live-source-refresh/route';
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-04T05:59:00Z'));f.leases.clear();vi.clearAllMocks();
f.pms.mockResolvedValue({sync:{freshness:'LIVE'},data:{date:'2026-11-03',counts:{inHouseGuests:1}}});f.guests.mockResolvedValue({sync:{freshness:'LIVE'},data:{date:'2026-11-03',birthdayHorizonEnd:'2026-11-06',guests:[]}});f.queue.mockResolvedValue({date:'2026-11-03'});f.turnover.mockResolvedValue({});f.party.mockResolvedValue({});f.birthday.mockResolvedValue({});f.nationality.mockResolvedValue({sync:{freshness:'LIVE'}});f.capacity.mockResolvedValue({freshness:'LIVE'});f.dob.mockResolvedValue({status:'COMPLETE',birthdays:{upcomingBirthdays:[]}});f.items.mockResolvedValue({freshness:'LIVE',coverage:{itemsComplete:true,hourlyComplete:true}});f.inventory.mockResolvedValue({freshness:'LIVE'});f.week.mockResolvedValue({freshness:'LIVE'});});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs()});
it('coalesces repeated jobs separately by property/source and releases capability after completion',async()=>{
 const run=vi.fn(async()=>{expect(liveSourceRefreshAllowed('CLOUDBEDS')).toBe(true);return[{name:'synthetic',ok:true}]});
 const results=await Promise.all(Array.from({length:12},()=>refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS',run)));expect(run).toHaveBeenCalledOnce();expect(results.filter(r=>r.status==='NOT_DUE')).toHaveLength(11);expect(liveSourceRefreshAllowed('CLOUDBEDS')).toBe(false);
 expect((await refreshLiveSource(LIVE_PROPERTY,'PARROT',async()=>[{name:'independent',ok:true}])).status).toBe('CONFIRMED');await expect(refreshLiveSource('another-property','CLOUDBEDS',run)).rejects.toThrow('Unsupported');
 vi.setSystemTime(new Date(Date.now()+300000));expect((await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS',run)).status).toBe('CONFIRMED');expect(run).toHaveBeenCalledTimes(2);
});
it('uses one saved PMS queue/date before turnover backing and retains the DOB producer',async()=>{
 const r=await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS');expect(r.status).toBe('CONFIRMED');expect(f.pms).toHaveBeenCalledWith(true);expect(f.turnover).toHaveBeenCalledWith({date:'2026-11-03'});expect(f.dob).toHaveBeenCalledWith(expect.objectContaining({date:'2026-11-03',expectedGuests:1}));
});
it('rolls current-day Parrot forward at CDMX midnight and never requests historical provider days',async()=>{
 await refreshLiveSource(LIVE_PROPERTY,'PARROT');expect(f.items).toHaveBeenLastCalledWith('2026-11-03',{refresh:true});vi.setSystemTime(new Date('2026-11-04T06:04:00Z'));await refreshLiveSource(LIVE_PROPERTY,'PARROT');expect(f.items).toHaveBeenLastCalledWith('2026-11-04',{refresh:true});
});
it('keeps failure cadence bounded and reports partial coverage without false success or secret leakage',async()=>{
 f.pms.mockRejectedValue(Error('secret internal error'));expect((await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS')).status).toBe('FAILED');expect((await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS')).status).toBe('NOT_DUE');expect(f.pms).toHaveBeenCalledOnce();f.items.mockResolvedValue({freshness:'LIVE',coverage:{itemsComplete:false,hourlyComplete:false}});expect((await refreshLiveSource(LIVE_PROPERTY,'PARROT')).status).toBe('PARTIAL');
});
it.each(['preview','development'])('rejects %s scheduler requests before all sources',async value=>{
 vi.stubEnv('VERCEL_ENV',value);vi.stubEnv('CRON_SECRET','synthetic-only');expect((await GET(new Request('https://synthetic.invalid/api/system/live-source-refresh',{headers:{authorization:'Bearer synthetic-only'}}))).status).toBe(404);expect(f.pms).not.toHaveBeenCalled();expect(f.items).not.toHaveBeenCalled();
});
it('requires the exact scheduler credential, never a schedule header or query force',async()=>{
 vi.stubEnv('VERCEL_ENV','production');vi.stubEnv('CRON_SECRET','synthetic-only');for(const headers of [{} as Record<string,string>,{'x-vercel-cron':'1'},{authorization:'Bearer incorrect'}])expect((await GET(new Request('https://synthetic.invalid/api/system/live-source-refresh?force=1',{headers}))).status).toBe(404);expect(f.pms).not.toHaveBeenCalled();const result=await GET(new Request('https://synthetic.invalid/api/system/live-source-refresh',{headers:{authorization:'Bearer synthetic-only'}}));expect(result.status).toBe(200);expect(JSON.stringify(await result.json())).not.toContain('synthetic-only');
});

it.each(['pms','guests'] as const)('does not synchronize downstream governed state from stale %s evidence',async source=>{
 if(source==='pms')f.pms.mockResolvedValue({sync:{freshness:'STALE'}});else f.guests.mockResolvedValue({sync:{freshness:'STALE'}});
 expect((await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS')).status).toBe('PARTIAL');if(source==='pms')expect(f.turnover).not.toHaveBeenCalled();expect(f.dob).not.toHaveBeenCalled();
});
it('does not combine guest/DOB populations across a midnight source-date mismatch',async()=>{f.guests.mockResolvedValue({sync:{freshness:'LIVE'},data:{date:'2026-11-04'}});expect((await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS')).status).toBe('PARTIAL');expect(f.dob).not.toHaveBeenCalled();expect(f.nationality).not.toHaveBeenCalled()});

