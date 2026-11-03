import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({reads:0,writes:0,docs:new Map<string,any>(),pms:vi.fn(),guests:vi.fn(),nationality:vi.fn(),queue:vi.fn(),turnover:vi.fn(),dob:vi.fn(),party:vi.fn(),birthday:vi.fn(),capacity:vi.fn(),items:vi.fn(),sales:vi.fn(),drinks:vi.fn(),inventory:vi.fn(),week:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async(scope:string)=>{f.reads++;return structuredClone(f.docs.get(scope)??null);},saveSharedDocument:async(scope:string,state:unknown,revision:number)=>{f.writes++;if((f.docs.get(scope)?.revision??0)!==revision)return{ok:false,current:f.docs.get(scope)};const document={scope,state:structuredClone(state),revision:revision+1};f.docs.set(scope,document);return{ok:true,document}}}));
vi.mock('@/server/backend-revision-bus',()=>({privateRevisionReadiness:async()=>true}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsToday:f.pms,getCanonicalCloudbedsGuests:f.guests,getCanonicalCloudbedsNationalities:f.nationality}));
vi.mock('@/server/cloudbeds-operations',()=>({getCloudbedsOperationsQueue:f.queue}));
vi.mock('@/server/turnover-source-refresh',()=>({refreshTurnoverSource:f.turnover}));
vi.mock('@/server/cloudbeds-dob-snapshot',()=>({getCloudbedsDobSnapshot:f.dob}));
vi.mock('@/server/cloudbeds-travel-party',()=>({getCloudbedsTravelPartySummary:f.party,getBirthdayPartyContexts:f.birthday}));
vi.mock('@/server/cloudbeds-capacity',()=>({getCloudbedsCapacitySnapshot:f.capacity}));
vi.mock('@/server/parrot-report-items',async original=>({...await original<typeof import('@/server/parrot-report-items')>(),getParrotSoldItemsReport:f.items}));
vi.mock('@/server/parrot',async original=>({...await original<typeof import('@/server/parrot')>(),getParrotInventorySnapshot:f.inventory}));
vi.mock('@/server/parrot-today-fast',()=>({getFastParrotTodaySnapshot:f.sales}));
vi.mock('@/server/parrot-drink-game',async original=>({...await original<typeof import('@/server/parrot-drink-game')>(),getParrotDrinkGameTodaySnapshot:f.drinks}));
vi.mock('@/server/parrot-week-fast',()=>({getFastParrotWeekSnapshot:f.week}));
vi.mock('@/server/canonical-refresh-diagnostics',()=>({withCanonicalSourceRequest:(run:()=>unknown)=>run()}));
import {refreshLiveSource,LIVE_PROPERTY} from '@/server/live-source-refresh';
import {liveSourceRefreshAllowed} from '@/server/live-source-policy';
import {GET} from '@/app/api/system/live-source-refresh/route';
import {liveRefreshStatus} from '@/server/live-refresh-cadence';
import {normalizeParrotSoldItems} from '@/server/parrot-report-items';
import {normalizeParrotSnapshot} from '@/server/parrot';
import {normalizeParrotDrinkGame} from '@/server/parrot-drink-game';
const emptyParrot=()=>({date:new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),asOf:new Date().toISOString(),orders:[],items:[],truncated:false,rateLimitRemaining:null});
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-04T05:59:00Z'));f.docs.clear();f.reads=0;f.writes=0;vi.clearAllMocks();
f.pms.mockResolvedValue({sync:{freshness:'LIVE'},data:{date:'2026-11-03',counts:{inHouseGuests:1}}});f.guests.mockResolvedValue({sync:{freshness:'LIVE'},data:{date:'2026-11-03',birthdayHorizonEnd:'2026-11-06',guests:[]}});f.queue.mockResolvedValue({date:'2026-11-03'});f.turnover.mockResolvedValue({});f.party.mockResolvedValue({});f.birthday.mockResolvedValue({});f.nationality.mockResolvedValue({sync:{freshness:'LIVE'}});f.capacity.mockResolvedValue({freshness:'LIVE'});f.dob.mockResolvedValue({status:'COMPLETE',birthdays:{upcomingBirthdays:[]}});f.items.mockImplementation(async()=>normalizeParrotSoldItems(emptyParrot()));f.sales.mockImplementation(async()=>normalizeParrotSnapshot(emptyParrot()));f.drinks.mockImplementation(async()=>normalizeParrotDrinkGame(emptyParrot()));f.inventory.mockResolvedValue({freshness:'LIVE'});f.week.mockResolvedValue({freshness:'LIVE'});});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs()});
it('coalesces repeated jobs separately by property/source and releases capability after completion',async()=>{
 const run=vi.fn(async()=>{expect(liveSourceRefreshAllowed('CLOUDBEDS')).toBe(true);return[{name:'synthetic',ok:true}]});
 const results=await Promise.all(Array.from({length:12},()=>refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS',run)));expect(run).toHaveBeenCalledOnce();expect(results.filter(r=>r.status==='NOT_DUE'||r.status==='RUNNING')).toHaveLength(11);expect(liveSourceRefreshAllowed('CLOUDBEDS')).toBe(false);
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

it('runs both completed scheduled intervals at 08:00:02 and 08:05:00, not five minutes after a jittered start',async()=>{
 const run=vi.fn(async()=>[{name:'synthetic',ok:true}]);
 for(const at of ['08:00:02','08:05:00','08:10:04','08:15:00']){vi.setSystemTime(new Date('2026-11-04T'+at+'Z'));expect((await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS',run)).status).toBe('CONFIRMED');expect((await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS',run)).status).toBe('NOT_DUE');}
 expect(run).toHaveBeenCalledTimes(4);
});
it('does not overlap a running job across an interval, or consume the blocked next slot',async()=>{
 let finish!:(value:Array<{name:string;ok:boolean}>)=>void;const run=vi.fn(()=>new Promise<Array<{name:string;ok:boolean}>>(resolve=>{finish=resolve;}));
 vi.setSystemTime(new Date('2026-11-04T08:04:58Z'));const first=refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS',run);await vi.waitFor(()=>expect(run).toHaveBeenCalledOnce());
 vi.setSystemTime(new Date('2026-11-04T08:05:00Z'));expect((await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS',run)).status).toBe('RUNNING');
 finish([{name:'synthetic',ok:true}]);await first;
 expect((await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS',async()=>[{name:'next',ok:true}])).status).toBe('CONFIRMED');
});
it('bounds a failed job to its slot and permits the next tick immediately after completion',async()=>{
 vi.setSystemTime(new Date('2026-11-04T08:00:02Z'));const fail=vi.fn(async()=>{throw Error('synthetic');});
 expect((await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS',fail)).status).toBe('FAILED');expect((await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS',fail)).status).toBe('NOT_DUE');
 vi.setSystemTime(new Date('2026-11-04T08:05:00Z'));expect((await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS',async()=>[{name:'recovered',ok:true}])).status).toBe('CONFIRMED');
 expect((await liveRefreshStatus(LIVE_PROPERTY,'CLOUDBEDS')).attempts.map(a=>a.status)).toEqual(['CONFIRMED','FAILED']);expect(fail).toHaveBeenCalledOnce();
});
it('measures all cadence database requests, including lease release and duplicate suppression',async()=>{
 await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS',async()=>[{name:'synthetic',ok:true}]);expect({reads:f.reads,writes:f.writes}).toEqual({reads:4,writes:4});
 await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS',async()=>{throw Error('duplicate producer forbidden');});expect({reads:f.reads,writes:f.writes}).toEqual({reads:5,writes:4});
});
it('requires two adjacent confirmed intervals, fresh saved evidence and a private bridge before activation',async()=>{
 vi.stubEnv('VERCEL_ENV','production');vi.stubEnv('CRON_SECRET','synthetic-only');const request=()=>new Request('https://synthetic.invalid/api/system/live-source-refresh?status=1',{headers:{authorization:'Bearer synthetic-only'}});
 expect((await GET(request())).status).toBe(503);
 f.pms.mockResolvedValue({sync:{freshness:'LIVE',ageMs:0},data:{date:'2026-11-03',counts:{inHouseGuests:1}}});f.guests.mockResolvedValue({sync:{freshness:'LIVE',ageMs:0},data:{date:'2026-11-03',birthdayHorizonEnd:'2026-11-06',guests:[]}});
 await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS');await refreshLiveSource(LIVE_PROPERTY,'PARROT');vi.setSystemTime(new Date(Date.now()+300000));await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS');await refreshLiveSource(LIVE_PROPERTY,'PARROT');
 expect((await GET(request())).status).toBe(503); // Date rolled at CDMX midnight: do not certify an old population.
});
it('admits activation only after successful adjacent intervals and rejects stale saved clocks',async()=>{
 vi.setSystemTime(new Date('2026-11-03T14:00:02Z'));vi.stubEnv('VERCEL_ENV','production');vi.stubEnv('CRON_SECRET','synthetic-only');
 f.pms.mockResolvedValue({sync:{freshness:'LIVE',ageMs:0},data:{date:'2026-11-03',counts:{inHouseGuests:1}}});f.guests.mockResolvedValue({sync:{freshness:'LIVE',ageMs:0},data:{date:'2026-11-03',birthdayHorizonEnd:'2026-11-06',guests:[]}});
 for(const at of ['14:00:02','14:05:00']){vi.setSystemTime(new Date('2026-11-03T'+at+'Z'));await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS');await refreshLiveSource(LIVE_PROPERTY,'PARROT');}
 const request=()=>new Request('https://synthetic.invalid/api/system/live-source-refresh?status=1',{headers:{authorization:'Bearer synthetic-only'}});
 const status=await GET(request());expect(status.status).toBe(200);expect(await status.json()).toMatchObject({ok:true,cadenceReady:true,savedEvidenceReady:true,privateNotificationsReady:true});
 f.pms.mockResolvedValue({sync:{freshness:'LIVE',ageMs:300001},data:{date:'2026-11-03'}});expect((await GET(request())).status).toBe(503);
});

