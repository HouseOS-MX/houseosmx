vi.mock('@/server/revenue-saved-inputs',()=>({refreshSharedFinancialSources:f.financial}));
vi.mock('@/server/overview-money',()=>({refreshOverviewMoney:f.money}));
vi.mock('@/server/accommodation-performance',()=>({refreshOverviewAccommodationPerformance:f.accommodation}));
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
vi.mock('@/server/front-desk-automation',()=>({runFrontDeskAutomation:f.frontDesk}));
vi.mock('@/server/capacity-control',()=>({getCapacityControlView:f.capacityControl}));
vi.mock('@/server/scheduled-guest-controls',()=>({refreshScheduledGuestControls:f.guestControls}));
const f=vi.hoisted(()=>({money:vi.fn(),automaticDraft:vi.fn(),financial:vi.fn(),accommodation:vi.fn(),reads:0,writes:0,docs:new Map<string,any>(),denyCompletion:false,frontDesk:vi.fn(),capacityControl:vi.fn(),guestControls:vi.fn(),bridge:vi.fn(),pms:vi.fn(),guests:vi.fn(),nationality:vi.fn(),queue:vi.fn(),turnover:vi.fn(),alarm:vi.fn(),dob:vi.fn(),party:vi.fn(),birthday:vi.fn(),capacity:vi.fn(),items:vi.fn(),sales:vi.fn(),drinks:vi.fn(),inventory:vi.fn(),week:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async(scope:string)=>{f.reads++;return structuredClone(f.docs.get(scope)??null);},saveSharedDocument:async(scope:string,state:unknown,revision:number)=>{f.writes++;if(f.denyCompletion&&(state as any)?.attempts?.[0]?.status==='CONFIRMED')return{ok:false};if((f.docs.get(scope)?.revision??0)!==revision)return{ok:false,current:f.docs.get(scope)};const document={scope,state:structuredClone(state),revision:revision+1};f.docs.set(scope,document);return{ok:true,document}}}));
vi.mock('@/server/backend-revision-bus',()=>({privateRevisionReadiness:f.bridge}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsToday:f.pms,getCanonicalCloudbedsGuests:f.guests,getCanonicalCloudbedsNationalities:f.nationality}));
vi.mock('@/server/cloudbeds-operations',()=>({getCloudbedsOperationsQueue:f.queue}));
vi.mock('@/server/turnover-source-refresh',()=>({refreshTurnoverSource:f.turnover}));
vi.mock('@/server/bar-automatic-draft',()=>({prepareAutomaticBarDraft:f.automaticDraft}));
vi.mock('@/server/bar-replenishment',()=>({refreshBarStockAlarms:f.alarm}));
vi.mock('@/server/cloudbeds-dob-snapshot',async original=>({...await original<typeof import('@/server/cloudbeds-dob-snapshot')>(),getCloudbedsDobSnapshot:f.dob,DOB_REFRESH_MS:600000}));
vi.mock('@/server/cloudbeds-travel-party',()=>({getCloudbedsTravelPartySummary:async()=>((await f.party()).data),getCloudbedsTravelPartySource:f.party,getBirthdayPartyContexts:f.birthday}));
vi.mock('@/server/cloudbeds-capacity',()=>({getCloudbedsCapacitySnapshot:f.capacity}));
vi.mock('@/server/parrot-report-items',async original=>({...await original<typeof import('@/server/parrot-report-items')>(),getParrotSoldItemsReport:f.items}));
vi.mock('@/server/parrot',async original=>({...await original<typeof import('@/server/parrot')>(),getParrotInventorySnapshot:f.inventory}));
vi.mock('@/server/parrot-today-fast',()=>({getFastParrotTodaySnapshot:f.sales}));
vi.mock('@/server/parrot-drink-game',async original=>({...await original<typeof import('@/server/parrot-drink-game')>(),getParrotDrinkGameTodaySnapshot:f.drinks}));
vi.mock('@/server/parrot-week-fast',()=>({getFastParrotWeekSnapshot:f.week}));
vi.mock('@/server/canonical-refresh-diagnostics',async original=>({...await original<typeof import('@/server/canonical-refresh-diagnostics')>(),withCanonicalSourceRequest:(run:()=>unknown)=>run()}));
import {refreshLiveSource,LIVE_PROPERTY} from '@/server/live-source-refresh';
import {liveSourceRefreshAllowed} from '@/server/live-source-policy';
import {GET} from '@/app/api/system/live-source-refresh/route';
import {liveRefreshStatus} from '@/server/live-refresh-cadence';
import {readScheduledOperationalReceipt} from '@/server/scheduled-operational-status';
import {liveCadenceReady} from '@/server/live-refresh-cadence';
import {isAllowedSharedScope} from '@/server/shared-state-policy';
import {writeFileSync} from 'node:fs';
import {normalizeParrotSoldItems} from '@/server/parrot-report-items';
import {normalizeParrotSnapshot} from '@/server/parrot';
import {normalizeParrotDrinkGame} from '@/server/parrot-drink-game';
const sync=(domain:string,date:string)=>({domain,source:'CLOUDBEDS_PMS',scope:`canonical:8335835769864192:${domain}`,freshness:'LIVE',serviceDate:domain==='travel-party-current'?null:date,syncedAt:new Date().toISOString(),ageMs:0,revision:1,attempts:1});
const emptyParrot=()=>({date:new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),asOf:new Date().toISOString(),orders:[],items:[],truncated:false,rateLimitRemaining:null});
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-04T05:59:00Z'));f.docs.clear();f.reads=0;f.writes=0;f.denyCompletion=false;vi.clearAllMocks();f.automaticDraft.mockResolvedValue({status:'NOT_DUE'});f.bridge.mockResolvedValue(true);f.alarm.mockResolvedValue({ok:true});
f.money.mockResolvedValue({ok:true,todaySaved:true,yesterdaySaved:true});f.accommodation.mockResolvedValue({ok:true,today:{freshness:'CURRENT'},yesterday:{freshness:'CURRENT'}});f.financial.mockResolvedValue({finance:true,business:true,management:true,revenue:true,futureOccupancy:true,accommodation:true,completedBed:{required:0,confirmed:0}});f.frontDesk.mockResolvedValue({ok:true,readiness:'INCOMPLETE',issues:[],message:'Synthetic current controls'});f.capacityControl.mockResolvedValue({ok:true});f.guestControls.mockResolvedValue({guestDataControl:null,dobThreeS:null,nationalityThreeS:null});
f.pms.mockImplementation(async()=>({sync:sync('pms-today',emptyParrot().date),data:{property:{id:LIVE_PROPERTY},date:emptyParrot().date,counts:{inHouseGuests:1}}}));f.guests.mockImplementation(async()=>({sync:sync('guests-current-v5',emptyParrot().date),data:{date:emptyParrot().date,birthdayHorizonEnd:'2026-11-06',guests:[]}}));f.queue.mockResolvedValue({date:'2026-11-03'});f.turnover.mockResolvedValue({});f.party.mockImplementation(async()=>({data:{},sync:sync('travel-party-current',emptyParrot().date)}));f.birthday.mockResolvedValue({});f.nationality.mockImplementation(async()=>({data:{date:emptyParrot().date},sync:sync('guest-nationalities-current-v6',emptyParrot().date)}));f.capacity.mockImplementation(async()=>({freshness:'LIVE',property:{id:LIVE_PROPERTY},date:emptyParrot().date,asOf:new Date().toISOString()}));f.dob.mockImplementation(async(input:any)=>({status:'COMPLETE',refreshSucceeded:true,date:input.date,horizonEnd:input.horizonEnd,lastAttemptAt:new Date().toISOString(),todayCheck:{date:input.date,status:'COMPLETE',scope:'VERIFIED_CURRENT_GUESTS',confirmedAt:new Date().toISOString()},birthdays:{upcomingBirthdays:[]}}));f.items.mockImplementation(async()=>normalizeParrotSoldItems(emptyParrot()));f.sales.mockImplementation(async()=>normalizeParrotSnapshot(emptyParrot()));f.drinks.mockImplementation(async()=>normalizeParrotDrinkGame(emptyParrot()));f.inventory.mockResolvedValue({freshness:'LIVE'});f.week.mockImplementation(async()=>({freshness:'LIVE',refreshSucceeded:true,asOf:new Date().toISOString(),days:[{date:emptyParrot().date,status:'LIVE'}]}));});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs()});
it('starts critical Money after committed native sources before derived controls, holds the same lease through its save, and preserves separate bulk-finance failure',async()=>{
 let release!:(value:unknown)=>void;f.money.mockImplementation(async()=>{
  expect(f.dob).toHaveBeenCalledOnce();expect(f.guestControls).not.toHaveBeenCalled();expect(f.capacityControl).toHaveBeenCalledOnce();expect(f.birthday).not.toHaveBeenCalled();expect((await liveRefreshStatus(LIVE_PROPERTY,'CLOUDBEDS')).attempts[0]).toMatchObject({status:'RUNNING',completedAt:null});
  return new Promise(resolve=>{release=resolve;});
 });f.financial.mockResolvedValue({finance:false,business:false,management:false,revenue:false,futureOccupancy:false,accommodation:true});
 let done=false;const job=refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS').then(value=>{done=true;return value});for(let i=0;i<250;i++)await Promise.resolve();
 expect(f.money).toHaveBeenCalledOnce();expect(f.financial).not.toHaveBeenCalled();expect(done).toBe(false);const lease=`refresh-lease-live-active:${LIVE_PROPERTY}:CLOUDBEDS`;expect(Date.parse(f.docs.get(lease).state.expiresAt)).toBeGreaterThan(Date.now());
 release({ok:true,todaySaved:true,yesterdaySaved:true});const result=await job;expect(result.status).toBe('CONFIRMED');expect(result.phases).toContainEqual({name:'saved-financial-sources',ok:false,requiredForCore:false});expect(Date.parse(f.docs.get(lease).state.expiresAt)).toBe(0);
});
it('captures independent Money while failed required DOB still fails core',async()=>{f.dob.mockResolvedValue({status:'FAILED',refreshSucceeded:false});const result=await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS');expect(result.status).toBe('FAILED');expect(f.money).toHaveBeenCalledOnce();expect(result.phases).toContainEqual(expect.objectContaining({name:'dob-birthday',ok:false}));});
it('settles a critical Money save failure without revoking confirmed required core or claiming the bulk phase recovered',async()=>{f.money.mockRejectedValue(Error('Synthetic Money persistence failure'));f.financial.mockResolvedValue({finance:false});const result=await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS');expect(result.status).toBe('CONFIRMED');expect(f.money).toHaveBeenCalledOnce();expect(result.phases).toContainEqual({name:'saved-financial-sources',ok:false,requiredForCore:false});expect(liveSourceRefreshAllowed('CLOUDBEDS')).toBe(false);});
it('queues one optional accommodation group after current PMS and reuses that same promise in the later financial phase',async()=>{
 const order:string[]=[],pms=f.pms.getMockImplementation()!,guests=f.guests.getMockImplementation()!,financial=f.financial.getMockImplementation()!;
 f.pms.mockImplementation(async()=>{const result=await pms();order.push('pms-committed');return result;});
 const report={ok:true,today:{freshness:'CURRENT'},yesterday:{freshness:'CURRENT'}};
 f.accommodation.mockImplementation(async()=>{expect(liveSourceRefreshAllowed('CLOUDBEDS')).toBe(true);order.push('accommodation');return report;});
 f.guests.mockImplementation(async()=>{order.push('guests');return guests();});
 f.financial.mockImplementation(async(read:Promise<unknown>)=>{expect(await read).toBe(report);return financial();});
 const result=await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS');expect(result.status).toBe('CONFIRMED');expect(order.slice(0,3)).toEqual(['pms-committed','accommodation','guests']);expect(f.accommodation).toHaveBeenCalledOnce();expect(f.financial).toHaveBeenCalledOnce();
});
it('does not suppress accommodation for unrelated Front Desk failure or call that failed aggregate phase successful',async()=>{
 f.frontDesk.mockResolvedValue({ok:false});const result=await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS');expect(f.accommodation).toHaveBeenCalledOnce();expect(f.money).toHaveBeenCalledOnce();expect(f.financial).not.toHaveBeenCalled();expect(result.status).toBe('FAILED');expect(result.phases).toContainEqual({name:'front-desk-controls',ok:false});expect(result.phases).toContainEqual({name:'saved-financial-sources',ok:false,requiredForCore:false});
});
it.each(['pms-property','pms-scope','pms-clock','guest-scope','guest-clock','nationality-date','nationality-scope','nationality-stale','travel-scope','travel-clock','travel-stale','capacity-date','capacity-property','capacity-clock','dob-date','dob-horizon','dob-scope','dob-clock','dob-future','dob-incomplete'])('requires valid PMS but keeps unrelated native quality separate from Money: %s',async kind=>{
 const source=kind.startsWith('pms')?f.pms:kind.startsWith('guest')?f.guests:kind.startsWith('nationality')?f.nationality:kind.startsWith('travel')?f.party:kind.startsWith('capacity')?f.capacity:f.dob,original=source.getMockImplementation()!;
 source.mockImplementation(async(...args:unknown[])=>{const value=structuredClone(await original(...args));
  if(kind==='pms-property')value.data.property.id='other';if(kind.endsWith('-scope')&&!kind.startsWith('dob'))value.sync.scope='canonical:other:wrong';
  if(kind==='pms-clock'||kind==='guest-clock')value.sync.syncedAt='2026-11-04T05:00:00Z';if(kind==='nationality-date')value.data.date='2026-11-02';if(kind==='nationality-stale'||kind==='travel-stale')value.sync.freshness='STALE';if(kind==='travel-clock')value.sync.syncedAt='2026-11-03T05:00:00Z';
  if(kind==='capacity-date')value.date='2026-11-02';if(kind==='capacity-property')value.property.id='other';if(kind==='capacity-clock')value.asOf='2026-11-04T05:00:00Z';
  if(kind==='dob-date')value.date='2026-11-02';if(kind==='dob-horizon')value.horizonEnd='2026-11-05';if(kind==='dob-scope')value.todayCheck.scope='UNVERIFIED';if(kind==='dob-clock')value.todayCheck.confirmedAt=null;if(kind==='dob-future')value.todayCheck.confirmedAt='2026-11-05T06:00:00Z';if(kind==='dob-incomplete')value.todayCheck.status='INCOMPLETE';return value;
 });await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS');expect(f.money).toHaveBeenCalledTimes(kind.startsWith('pms-')?0:1);
});
it.each(['front-desk','capacity-control','companion','guest-controls','completion-conflict'])('settles the single Money promise before lease exit after %s failure, preserving the failed phase',async failure=>{
 let release!:(value:unknown)=>void;f.money.mockImplementation(()=>new Promise(resolve=>{release=resolve}));
 if(failure==='front-desk')f.frontDesk.mockRejectedValue(Error('Synthetic unchanged Front Desk failure'));
 if(failure==='capacity-control')f.capacityControl.mockRejectedValue(Error('Synthetic capacity control failure'));
 if(failure==='companion')f.birthday.mockRejectedValue(Error('Synthetic companion failure'));
 if(failure==='guest-controls')f.guestControls.mockRejectedValue(Error('Synthetic guest controls failure'));
 if(failure==='completion-conflict')f.denyCompletion=true;
 let done=false;const job=refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS').then(value=>{done=true;return{value}},error=>{done=true;return{error}});for(let n=0;n<300;n++)await Promise.resolve();
 expect(f.money).toHaveBeenCalledOnce();expect(done).toBe(false);const scope=`refresh-lease-live-active:${LIVE_PROPERTY}:CLOUDBEDS`;expect(Date.parse(f.docs.get(scope).state.expiresAt)).toBeGreaterThan(Date.now());release({ok:true,todaySaved:true,yesterdaySaved:true});const result=await job;
 if(failure==='completion-conflict')expect(result).toHaveProperty('error');else{expect(result).toHaveProperty('value.status','FAILED');expect((result as any).value.phases.some((phase:any)=>!phase.ok)).toBe(true);}expect(Date.parse(f.docs.get(scope).state.expiresAt)).toBe(0);
});
it('emits only bounded timing/durability flags for the Money source boundary',async()=>{const info=vi.spyOn(console,'info').mockImplementation(()=>{});await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS');const lines=info.mock.calls.flatMap(([value])=>{try{const row=JSON.parse(String(value));return row.event==='overview_money_collection'?[row]:[]}catch{return[]}});expect(lines).toHaveLength(1);expect(Object.keys(lines[0]).sort()).toEqual(['event','startedAfterMs','settledAfterMs','ok','todaySaved','yesterdaySaved'].sort());expect(lines[0]).toMatchObject({ok:true,todaySaved:true,yesterdaySaved:true});info.mockRestore();});
it.each(['valid','wrong-scope','wrong-source','wrong-domain','wrong-date','stale','old-clock','invalid-clock','missing-clock','future-clock','exact-five-minutes','rejected-read','capacity-clock','dob-exact-ten-minutes','dob-missing-clock','missing-native-data'])('separates required financial admission from observed native primitives: %s',async kind=>{
 const date=emptyParrot().date,pms=await f.pms.getMockImplementation()!(),guests=await f.guests.getMockImplementation()!(),nationality=await f.nationality.getMockImplementation()!(),travel=await f.party.getMockImplementation()!(),capacity=await f.capacity.getMockImplementation()!(),dob=await f.dob.getMockImplementation()!({date,horizonEnd:guests.data.birthdayHorizonEnd});
 const privateCanary='PRIVATE_IDENTIFIER_OR_ERROR_MUST_NOT_BE_LOGGED';
 if(kind==='wrong-scope')travel.sync.scope=privateCanary;if(kind==='wrong-source')travel.sync.source=privateCanary;if(kind==='wrong-domain')travel.sync.domain=privateCanary;if(kind==='wrong-date')nationality.data.date='2026-11-02';if(kind==='stale')travel.sync.freshness='STALE';if(kind==='missing-native-data'){pms.sync.scope=privateCanary;nationality.data=undefined;}
 if(kind==='old-clock')travel.sync.syncedAt=new Date(Date.now()-300001).toISOString();if(kind==='invalid-clock')travel.sync.syncedAt=privateCanary;if(kind==='missing-clock')travel.sync.syncedAt=undefined;if(kind==='future-clock')travel.sync.syncedAt=new Date(Date.now()+1).toISOString();if(kind==='exact-five-minutes')travel.sync.syncedAt=new Date(Date.now()-300000).toISOString();
 if(kind==='capacity-clock')capacity.asOf=new Date(Date.now()-300001).toISOString();if(kind==='dob-exact-ten-minutes')dob.lastAttemptAt=new Date(Date.now()-600000).toISOString();if(kind==='dob-missing-clock')dob.todayCheck.confirmedAt=null;
 // Retain the released admission expression to demonstrate its unrelated
 // denials; required financial eligibility still uses the original PMS proof.
 const age=(value:string)=>{const at=Date.parse(value);return Number.isFinite(at)&&at<=Date.now()?Date.now()-at:Infinity;};
 const originalSource=(s:any,domain:string,dated=true)=>s?.freshness==='LIVE'&&s.domain===domain&&s.source==='CLOUDBEDS_PMS'&&s.scope===`canonical:${LIVE_PROPERTY}:${domain}`&&(!dated||s.serviceDate===date)&&age(s.syncedAt)<=300000&&emptyDate(s.syncedAt)===date;
 const emptyDate=(value:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value));
 const original=kind!=='rejected-read'&&date===emptyParrot().date&&pms.data.property.id===LIVE_PROPERTY&&originalSource(pms.sync,'pms-today')&&originalSource(guests.sync,'guests-current-v5')&&nationality.data.date===date&&originalSource(nationality.sync,'guest-nationalities-current-v6')&&originalSource(travel.sync,'travel-party-current',false)&&capacity.freshness==='LIVE'&&capacity.property.id===LIVE_PROPERTY&&capacity.date===date&&age(capacity.asOf)<=300000&&dob.refreshSucceeded===true&&dob.status!=='FAILED'&&dob.date===date&&dob.horizonEnd===guests.data.birthdayHorizonEnd&&age(dob.lastAttemptAt)<600000&&dob.todayCheck.date===date&&dob.todayCheck.status==='COMPLETE'&&dob.todayCheck.scope==='VERIFIED_CURRENT_GUESTS'&&age(dob.todayCheck.confirmedAt??'')<=600000;
 f.pms.mockResolvedValue(pms);f.guests.mockResolvedValue(guests);f.nationality.mockResolvedValue(nationality);f.party.mockResolvedValue(travel);f.capacity.mockResolvedValue(capacity);f.dob.mockResolvedValue(dob);if(kind==='rejected-read')f.party.mockRejectedValue(Error(privateCanary));
 const info=vi.spyOn(console,'info').mockImplementation(()=>{});
 try{
  await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS');
  const lines=info.mock.calls.flatMap(([value])=>{try{const row=JSON.parse(String(value));return row.event==='overview_money_barrier'?[row]:[]}catch{return[]}});
  expect(lines).toHaveLength(1);const row=lines[0],eligible=originalSource(pms.sync,'pms-today');expect(original).toBe(['valid','exact-five-minutes'].includes(kind));expect(row.admitted).toBe(eligible);expect(f.money).toHaveBeenCalledTimes(eligible?1:0);
  expect(Object.keys(row).sort()).toEqual(['event','schemaVersion','elapsedMs','admitted','checks','agesMs','observedNative'].sort());expect(row.schemaVersion).toBe(2);expect(Number.isFinite(row.elapsedMs)&&row.elapsedMs>=0).toBe(true);
  expect(Object.keys(row.checks)).toEqual(['context','pms']);expect(Object.keys(row.checks.context)).toEqual(['currentDate','property','producer','budget']);
  const sourceKeys=['freshness','domain','source','scope','serviceDate','clockValid','clockNotFuture','clockFresh','clockDate'],clockKeys=['clockValid','clockNotFuture','clockFresh'];
  expect(Object.keys(row.checks.pms)).toEqual(sourceKeys);expect(Object.keys(row.observedNative.checks)).toEqual(['context','guests','nationality','travel','capacityClock','dobAttempt','dobToday']);
  expect(Object.keys(row.observedNative.checks.context)).toEqual(['nationalityRead','nationalityDate','travelRead','capacityRead','capacityLive','capacityProperty','capacityDate','dobRead','dobRefresh','dobStatus','dobDate','dobHorizon','dobTodayDate','dobTodayComplete','dobTodayScope']);
  for(const key of ['guests','nationality','travel'])expect(Object.keys(row.observedNative.checks[key])).toEqual(sourceKeys);for(const key of ['capacityClock','dobAttempt','dobToday'])expect(Object.keys(row.observedNative.checks[key])).toEqual(clockKeys);
  expect([...Object.values(row.checks),...Object.values(row.observedNative.checks)].flatMap(group=>Object.values(group as object)).every(value=>typeof value==='boolean')).toBe(true);
  expect(Object.keys(row.agesMs)).toEqual(['pms']);expect(Object.keys(row.observedNative.agesMs)).toEqual(['guests','nationality','travel','capacity','dobAttempt','dobToday']);expect([...Object.values(row.agesMs),...Object.values(row.observedNative.agesMs)].every(value=>value===null||typeof value==='number'&&Number.isFinite(value)&&value>=0)).toBe(true);
  if(['invalid-clock','missing-clock'].includes(kind))expect(row.observedNative.checks.travel.clockValid).toBe(false);if(kind==='future-clock'){expect(row.observedNative.checks.travel.clockValid).toBe(true);expect(row.observedNative.checks.travel.clockNotFuture).toBe(false);expect(row.observedNative.agesMs.travel).toBe(null);}if(kind==='old-clock'){expect(row.observedNative.agesMs.travel).toBe(300001);expect(row.observedNative.checks.travel.clockFresh).toBe(false);}if(kind==='rejected-read')expect(row.observedNative.checks.context.travelRead).toBe(false);
  expect(JSON.stringify(row)).not.toContain(privateCanary);expect(JSON.stringify(row)).not.toContain(LIVE_PROPERTY);expect(JSON.stringify(row)).not.toContain(date);
 }finally{info.mockRestore();}
});
it('a diagnostic sink failure cannot change Money admission or core completion',async()=>{const info=vi.spyOn(console,'info').mockImplementation(()=>{throw Error('Synthetic logging failure');});try{const result=await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS');expect(result.status).toBe('CONFIRMED');expect(f.money).toHaveBeenCalledOnce();}finally{info.mockRestore();}});
it('captures Money for the exact released 307610ms Travel cache edge without refreshing or rewriting Travel',async()=>{
 vi.setSystemTime('2026-11-24T18:00:00Z');const source=f.party.getMockImplementation()!,capacity=f.capacity.getMockImplementation()!;let originalClock='';
 f.party.mockImplementation(async()=>{originalClock=new Date(Date.now()-299000).toISOString();const value=await source();value.sync.syncedAt=originalClock;return value;});
 f.capacity.mockImplementation(async()=>{vi.setSystemTime(Date.now()+8610);return capacity();});
 const info=vi.spyOn(console,'info').mockImplementation(()=>{});try{
  const result=await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS'),event=info.mock.calls.map(([v])=>JSON.parse(String(v))).find(v=>v.event==='overview_money_barrier');
  expect(event).toMatchObject({admitted:true,observedNative:{agesMs:{travel:307610},checks:{travel:{freshness:true,clockFresh:false}}}});expect(Object.values(event.checks.context).every(Boolean)).toBe(true);expect(Object.values(event.checks.pms).every(Boolean)).toBe(true);
  expect(result.status).toBe('CONFIRMED');expect(result.phases).toContainEqual({name:'travel-party',ok:true});expect(f.party).toHaveBeenCalledOnce();expect(f.money).toHaveBeenCalledOnce();expect((await f.party.mock.results[0].value).sync.syncedAt).toBe(originalClock);
 }finally{info.mockRestore();}
});
it.each(['guest-throw','guest-stale','guest-date','queue-throw','turnover-throw','native-rejection'])('settles one eligible Money promise after required work ends on %s without making core ready',async path=>{
 let release!:(value:unknown)=>void;f.money.mockImplementation(()=>new Promise(resolve=>{release=resolve}));
 if(path==='guest-throw')f.guests.mockRejectedValue(Error('Synthetic required guest failure'));
 if(path==='guest-stale'||path==='guest-date'){const original=f.guests.getMockImplementation()!;f.guests.mockImplementation(async()=>{const value=await original();if(path==='guest-stale')value.sync.freshness='STALE';else value.data.date='2026-11-02';return value;});}
 if(path==='queue-throw')f.queue.mockRejectedValue(Error('Synthetic queue failure'));if(path==='turnover-throw')f.turnover.mockRejectedValue(Error('Synthetic turnover failure'));if(path==='native-rejection')f.capacity.mockRejectedValue(Error('Synthetic native capacity failure'));
 let settled=false;const job=refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS').then(value=>{settled=true;return value});for(let i=0;i<300;i++)await Promise.resolve();
 expect(f.money).toHaveBeenCalledOnce();expect(settled).toBe(false);expect(Date.parse(f.docs.get(`refresh-lease-live-active:${LIVE_PROPERTY}:CLOUDBEDS`).state.expiresAt)).toBeGreaterThan(Date.now());
 if(path!=='native-rejection')expect(f.capacity).not.toHaveBeenCalled();release({ok:true,todaySaved:true,yesterdaySaved:true});const result=await job;expect(result.status).toBe('FAILED');expect(f.financial).not.toHaveBeenCalled();expect(liveSourceRefreshAllowed('CLOUDBEDS')).toBe(false);
});
it('does not revive an exhausted producer budget even when original current PMS proof remains valid',async()=>{
 vi.setSystemTime('2026-11-24T18:00:00Z');const began=Date.now(),capacity=f.capacity.getMockImplementation()!;f.capacity.mockImplementation(async()=>{vi.setSystemTime(began+210001);return capacity();});
 const info=vi.spyOn(console,'info').mockImplementation(()=>{});try{await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS');const row=info.mock.calls.map(([v])=>JSON.parse(String(v))).find(v=>v.event==='overview_money_barrier');expect(row.checks).toMatchObject({context:{currentDate:true,property:true,producer:true,budget:false}});expect(Object.values(row.checks.pms).every(Boolean)).toBe(true);expect(row.admitted).toBe(false);expect(f.money).not.toHaveBeenCalled();}finally{info.mockRestore();}
});
it.each(['source','domain','service-date','invalid-clock','missing-clock','future-clock','date','stale'])('never collects Money without original current PMS %s proof',async kind=>{
 const original=f.pms.getMockImplementation()!;f.pms.mockImplementation(async()=>{const value=await original();if(kind==='source')value.sync.source='OTHER';if(kind==='domain')value.sync.domain='other';if(kind==='service-date')value.sync.serviceDate='2026-11-02';if(kind==='invalid-clock')value.sync.syncedAt='invalid';if(kind==='missing-clock')value.sync.syncedAt=null;if(kind==='future-clock')value.sync.syncedAt=new Date(Date.now()+1000).toISOString();if(kind==='date')value.data.date='2026-11-02';if(kind==='stale')value.sync.freshness='STALE';return value;});
 await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS');expect(f.money).not.toHaveBeenCalled();
});
it.each(['fresh','cached-edge'])('actual producer captures Money with %s Travel using real accommodation and current-DOB collectors, while FrontDesk stays FAILED',async travelPath=>{
 vi.useRealTimers();vi.useFakeTimers({toFake:['Date','setTimeout','clearTimeout']});vi.setSystemTime('2026-11-03T18:00:00Z');const began=Date.now(),date=emptyParrot().date,starts:number[]=[];let active=0,maxActive=0;
 vi.stubEnv('CLOUDBEDS_API_KEY','synthetic-only');vi.stubEnv('CLOUDBEDS_ACCOUNTING_TOKEN','synthetic-only');
 vi.stubGlobal('fetch',vi.fn(async(input:any,init:any)=>{
  const url=new URL(input),endpoint=url.pathname.split('/').at(-1)!;expect(url.origin).toBe('https://api.cloudbeds.com');starts.push(Date.now());active++;maxActive=Math.max(maxActive,active);
  try{await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>{init.signal?.removeEventListener('abort',abort);resolve()},8000),abort=()=>{clearTimeout(timer);reject(new DOMException('Synthetic deadline','AbortError'))};if(init.signal?.aborted)abort();else init.signal?.addEventListener('abort',abort,{once:true});});
   if(url.pathname.includes('/accounting/'))return Response.json({transactions:[{internalTransactionCode:'9300',amount:-1,currency:'MXN'}]});
   if(url.pathname.includes('forecast'))return Response.json({results:[{date,room_revenue:0}]});
   if(endpoint==='summary')return Response.json({total:20,metrics:{room_revenue:{sum:1000},rooms_sold:{sum:5},adr:{aggregated:200},occupancy:{aggregated:25},capacity_count:{sum:20}}});
   if(endpoint==='updated_at')return Response.json({updated_at:new Date(began).toISOString()});
   if(endpoint==='getGuest')return Response.json({success:true,data:{guestID:'A',birthDate:'1990-11-03'}});
   if(endpoint==='getReservation')return Response.json({success:true,data:{propertyID:LIVE_PROPERTY,reservationID:'R',status:'checked_in',startDate:'2026-11-01',endDate:'2026-11-06',guestList:[{guestID:'A',guestName:'Synthetic A',guestStatus:'in_house'}]}});
   if(endpoint==='getReservations')return Response.json({success:true,data:url.searchParams.has('checkInFrom')?[]:[{propertyID:LIVE_PROPERTY,reservationID:'R',status:'checked_in',startDate:'2026-11-01',endDate:'2026-11-06',numberOfGuests:1,guestList:[{guestID:'A',guestName:'Synthetic A',guestStatus:'checked_in'}]}]});
   return Response.json({success:true,data:[]});
  }finally{active--;}
 }));
 const {cloudbedsOperationalRequest}=await import('@/server/cloudbeds-operational-request');
 const pms=f.pms.getMockImplementation()!,guests=f.guests.getMockImplementation()!,nationality=f.nationality.getMockImplementation()!,capacity=f.capacity.getMockImplementation()!;let pmsSaved:any,guestSaved:any;
 f.pms.mockImplementation(async()=>{if(pmsSaved)return pmsSaved;await cloudbedsOperationalRequest('getDashboard',{propertyID:LIVE_PROPERTY});pmsSaved=await pms();pmsSaved.data={...pmsSaved.data,asOf:new Date().toISOString(),inHouse:[{reservationID:'R',status:'checked_in',checkIn:'2026-11-01',checkOut:'2026-11-06',guestCount:1,guestCountEstimated:false}],arrivals:[],departures:[]};return pmsSaved;});
 f.guests.mockImplementation(async()=>{if(guestSaved)return guestSaved;await cloudbedsOperationalRequest('getReservations',{propertyID:LIVE_PROPERTY,status:'checked_in',includeGuestsDetails:true,includeAllRooms:true,pageNumber:1,pageSize:100});return guestSaved=await guests();});
 f.nationality.mockImplementation(async()=>{await cloudbedsOperationalRequest('getGuest',{propertyID:LIVE_PROPERTY,guestID:'A',includeGuestRequirements:false});return nationality();});
 f.capacity.mockImplementation(async()=>{await cloudbedsOperationalRequest('getRoomTypes',{propertyID:LIVE_PROPERTY});return capacity();});
 f.frontDesk.mockImplementation(async()=>{await new Promise(resolve=>setTimeout(resolve,100000));throw Error('Synthetic existing operational automation failure');});
 f.capacityControl.mockImplementation(async()=>{await new Promise(resolve=>setTimeout(resolve,70000));return{ok:true};});
 const actualTravel=(await vi.importActual<typeof import('@/server/cloudbeds-travel-party')>('@/server/cloudbeds-travel-party')).getCloudbedsTravelPartySource;let cachedTravelClock='';
 f.party.mockImplementation(async()=>{if(travelPath==='cached-edge'){cachedTravelClock=new Date(Date.now()-299000).toISOString();const scope=`canonical:${LIVE_PROPERTY}:travel-party-current`;f.docs.set(scope,{scope,revision:1,state:{schemaVersion:1,domain:'travel-party-current',source:'CLOUDBEDS_PMS',propertyId:LIVE_PROPERTY,syncedAt:cachedTravelClock,serviceDate:null,attempts:1,data:{basis:'CLOUDBEDS_RESERVATION_PARTY_SIZE',totalReservations:1,knownReservations:1,unknownReservations:0,knownGuests:1,coveragePct:100,solo:{reservations:1,guests:1},pair:{reservations:0,guests:0},group:{reservations:0,guests:0},formalGroupReservations:0}}});}return actualTravel();});
 f.dob.mockImplementation((await vi.importActual<typeof import('@/server/cloudbeds-dob-snapshot')>('@/server/cloudbeds-dob-snapshot')).getCloudbedsDobSnapshot);
 f.accommodation.mockImplementation((await vi.importActual<typeof import('@/server/accommodation-performance')>('@/server/accommodation-performance')).refreshOverviewAccommodationPerformance);
 f.money.mockImplementation((await vi.importActual<typeof import('@/server/overview-money')>('@/server/overview-money')).refreshOverviewMoney);
 let settled=false;const job=refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS').then(value=>{settled=true;return value;});for(let n=0;n<2600&&!settled;n++){await vi.advanceTimersByTimeAsync(100);await new Promise<void>(resolve=>setImmediate(resolve));}expect(settled).toBe(true);const result=await job;
 expect(result.status).toBe('FAILED');expect(result.phases).toContainEqual({name:'front-desk-controls',ok:false});expect(f.money).toHaveBeenCalledOnce();expect(maxActive).toBe(1);expect(starts.slice(1).every((time,index)=>time-starts[index]>=250)).toBe(true);expect(starts.every(at=>at-began<210000)).toBe(true);
 const current=f.docs.get(`canonical:${LIVE_PROPERTY}:overview-money-v1-${date}`)?.state,previous=new Date(Date.parse(date+'T00:00:00Z')-86400000).toISOString().slice(0,10),ledger=f.docs.get(`canonical:${LIVE_PROPERTY}:overview-money-v1-${previous}`)?.state;
 expect(current?.data.cash).toMatchObject({outcome:'CONFIRMED',value:{collected:1}});expect(current?.data.forecast).toMatchObject({outcome:'CONFIRMED',value:0});expect(ledger?.data.ledger).toMatchObject({outcome:'CONFIRMED',value:{collected:1}});
 expect(Date.parse(ledger.data.ledger.confirmedAt)-began).toBeLessThan(210000);expect(f.financial).not.toHaveBeenCalled();expect(liveSourceRefreshAllowed('CLOUDBEDS')).toBe(false);vi.unstubAllGlobals();
 if(travelPath==='cached-edge'){expect(Date.now()-Date.parse(cachedTravelClock)).toBeGreaterThan(300000);expect(f.docs.get(`canonical:${LIVE_PROPERTY}:travel-party-current`).state.syncedAt).toBe(cachedTravelClock);expect(f.party).toHaveBeenCalledOnce();}
});
it.each(['STALE','wrong-date'])('does not begin accommodation on an unconfirmed or wrong-date PMS snapshot: %s',async kind=>{
 f.pms.mockResolvedValue({sync:{freshness:kind==='STALE'?'STALE':'LIVE'},data:{date:kind==='wrong-date'?'2026-11-02':'2026-11-03',counts:{inHouseGuests:1}}});await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS');expect(f.accommodation).not.toHaveBeenCalled();
});
it.each(['early-return','throw'])('settles its optional collection before releasing the lease on %s',async path=>{
 let release!:(value:unknown)=>void;f.accommodation.mockImplementation(()=>new Promise(resolve=>{release=resolve}));
 if(path==='throw')f.queue.mockRejectedValueOnce(Error('Synthetic queue read failure'));else f.guests.mockRejectedValueOnce(Error('Synthetic guest read failure'));
 let finished=false;const job=refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS').then(value=>{finished=true;return value;});for(let i=0;i<100;i++)await Promise.resolve();
 const leaseScope=`refresh-lease-live-active:${LIVE_PROPERTY}:CLOUDBEDS`;expect(f.accommodation).toHaveBeenCalledOnce();expect(finished).toBe(false);expect(Date.parse(f.docs.get(leaseScope).state.expiresAt)).toBeGreaterThan(Date.now());
 release({ok:true,today:{freshness:'CURRENT'}});expect((await job).status).toBe('FAILED');expect(finished).toBe(true);expect(liveSourceRefreshAllowed('CLOUDBEDS')).toBe(false);expect(Date.parse(f.docs.get(leaseScope).state.expiresAt)).toBe(0);
});
it('settles a rejected accommodation collection without blocking healthy core completion or fabricating financial availability',async()=>{
 f.accommodation.mockRejectedValueOnce(Error('Synthetic category storage failure'));f.financial.mockImplementation(async(read:Promise<unknown>)=>{expect(await read).toBeNull();return{finance:true,business:true,management:true,revenue:true,futureOccupancy:true,accommodation:false};});
 const result=await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS');expect(result.status).toBe('CONFIRMED');expect(result.phases).toContainEqual({name:'saved-financial-sources',ok:false,requiredForCore:false});expect(f.dob).toHaveBeenCalledOnce();
});
it('prepares the saved-only Bar draft after the existing Parrot source work inside its producer capability',async()=>{
 const order:string[]=[];const originalInventory=f.inventory.getMockImplementation()!,originalItems=f.items.getMockImplementation()!;
 f.inventory.mockImplementation(async()=>{const value=await originalInventory();order.push('inventory');return value;});
 f.items.mockImplementation(async(date:string,options?:{savedOnly?:boolean})=>{const value=await originalItems(date,options);order.push(options?.savedOnly?'saved-items-read':'items');return value;});
 f.automaticDraft.mockImplementation(async()=>{expect(liveSourceRefreshAllowed('PARROT')).toBe(true);order.push('automatic-draft');return{status:'PREPARED'};});
 const result=await refreshLiveSource(LIVE_PROPERTY,'PARROT');expect(order).toEqual(['inventory','items','automatic-draft','saved-items-read']);expect(f.inventory).toHaveBeenCalledOnce();expect(f.items).toHaveBeenCalledTimes(2);expect(f.items.mock.calls[1][1]).toEqual({savedOnly:true});expect(f.automaticDraft).toHaveBeenCalledOnce();expect(result.phases).toContainEqual({name:'bar-weekly-draft',ok:true,requiredForCore:false});expect(liveSourceRefreshAllowed('PARROT')).toBe(false);
});
it('keeps a failed automatic draft explicit without undoing or rerunning the existing provider commits',async()=>{
 const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});f.automaticDraft.mockRejectedValueOnce(Error('Synthetic unavailable draft storage'));
 const result=await refreshLiveSource(LIVE_PROPERTY,'PARROT');expect(result.phases).toContainEqual({name:'inventory',ok:true});expect(result.phases).toContainEqual({name:'bar-weekly-draft',ok:false,requiredForCore:false});expect(f.inventory).toHaveBeenCalledOnce();expect(f.items).toHaveBeenCalledTimes(2);expect(f.items.mock.calls[1][1]).toEqual({savedOnly:true});expect(warn).toHaveBeenCalledWith(expect.stringContaining('DRAFT_STORAGE_UNAVAILABLE'));warn.mockRestore();
});
it('publishes core confirmation before optional guests finish, while 15 readers and duplicate jobs do not rerun reconciliation',async()=>{
 const complete=f.guests.getMockImplementation()!;let release!:(v:unknown)=>void;
 f.guests.mockImplementationOnce(()=>new Promise(r=>{release=r}));const job=refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS');
 for(let i=0;i<100;i++)await Promise.resolve();
 const receipts=await Promise.all(Array.from({length:15},()=>readScheduledOperationalReceipt('FRONT_DESK','2026-11-03')));
 expect(receipts.every(r=>r?.state==='CURRENT'&&r.value.readiness==='INCOMPLETE')).toBe(true);
 expect((await liveRefreshStatus(LIVE_PROPERTY,'CLOUDBEDS')).attempts[0].status).toBe('RUNNING');
 await Promise.all(Array.from({length:15},()=>refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS')));expect(f.frontDesk).toHaveBeenCalledOnce();
 release(await complete());await job;expect(f.frontDesk).toHaveBeenCalledOnce();expect(f.capacityControl).toHaveBeenCalledOnce();expect(f.guestControls).toHaveBeenCalledOnce();
});
it('keeps a confirmed Front Desk phase usable when optional Guest Intelligence fails',async()=>{
 f.guests.mockRejectedValueOnce(new Error('Synthetic optional failure'));const result=await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS');
 expect(result.status).toBe('FAILED');expect((await readScheduledOperationalReceipt('FRONT_DESK','2026-11-03'))?.state).toBe('CURRENT');expect(f.frontDesk).toHaveBeenCalledOnce();
});
it('coalesces repeated jobs separately by property/source and releases capability after completion',async()=>{
 const run=vi.fn(async()=>{expect(liveSourceRefreshAllowed('CLOUDBEDS')).toBe(true);return[{name:'synthetic',ok:true}]});
 const results=await Promise.all(Array.from({length:12},()=>refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS',run)));expect(run).toHaveBeenCalledOnce();expect(results.filter(r=>r.status==='NOT_DUE'||r.status==='RUNNING')).toHaveLength(11);expect(liveSourceRefreshAllowed('CLOUDBEDS')).toBe(false);
 expect((await refreshLiveSource(LIVE_PROPERTY,'PARROT',async()=>[{name:'independent',ok:true}])).status).toBe('CONFIRMED');await expect(refreshLiveSource('another-property','CLOUDBEDS',run)).rejects.toThrow('Unsupported');
 vi.setSystemTime(new Date(Date.now()+300000));expect((await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS',run)).status).toBe('CONFIRMED');expect(run).toHaveBeenCalledTimes(2);
});
it('uses one saved PMS queue/date before turnover backing and retains the DOB producer',async()=>{
 const r=await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS');expect(r.status).toBe('CONFIRMED');expect(f.pms).toHaveBeenCalledWith(true);expect(f.turnover).toHaveBeenCalledWith({date:'2026-11-03'});expect(f.dob).toHaveBeenCalledWith(expect.objectContaining({date:'2026-11-03',expectedGuests:1}),false,{requireRefreshOutcome:true,deferHorizon:expect.any(Object)});
});
it('rolls current-day Parrot forward at CDMX midnight and never requests historical provider days',async()=>{
 await refreshLiveSource(LIVE_PROPERTY,'PARROT');expect(f.items).toHaveBeenCalledWith('2026-11-03',{refresh:true});vi.setSystemTime(new Date('2026-11-04T06:04:00Z'));await refreshLiveSource(LIVE_PROPERTY,'PARROT');expect(f.items).toHaveBeenCalledWith('2026-11-04',{refresh:true});
});
it('keeps failure cadence bounded and reports partial coverage without false success or secret leakage',async()=>{
 f.pms.mockRejectedValue(Error('secret internal error'));expect((await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS')).status).toBe('FAILED');expect((await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS')).status).toBe('NOT_DUE');expect(f.pms).toHaveBeenCalledOnce();f.items.mockResolvedValue({freshness:'LIVE',coverage:{itemsComplete:false,hourlyComplete:false}});expect((await refreshLiveSource(LIVE_PROPERTY,'PARROT')).status).toBe('FAILED');
});
it.each(['preview','development'])('rejects %s scheduler requests before all sources',async value=>{
 vi.stubEnv('VERCEL_ENV',value);vi.stubEnv('CRON_SECRET','synthetic-only');expect((await GET(new Request('https://synthetic.invalid/api/system/live-source-refresh',{headers:{authorization:'Bearer synthetic-only'}}))).status).toBe(404);expect(f.pms).not.toHaveBeenCalled();expect(f.items).not.toHaveBeenCalled();
});
it('requires the exact scheduler credential, never a schedule header or query force',async()=>{
 vi.stubEnv('VERCEL_ENV','production');vi.stubEnv('CRON_SECRET','synthetic-only');for(const headers of [{} as Record<string,string>,{'x-vercel-cron':'1'},{authorization:'Bearer incorrect'}])expect((await GET(new Request('https://synthetic.invalid/api/system/live-source-refresh?force=1',{headers}))).status).toBe(404);expect(f.pms).not.toHaveBeenCalled();const result=await GET(new Request('https://synthetic.invalid/api/system/live-source-refresh',{headers:{authorization:'Bearer synthetic-only'}}));expect(result.status).toBe(200);expect(JSON.stringify(await result.json())).not.toContain('synthetic-only');
});

it.each(['pms','guests'] as const)('does not synchronize downstream governed state from stale %s evidence',async source=>{
 if(source==='pms')f.pms.mockResolvedValue({sync:{freshness:'STALE'}});else f.guests.mockResolvedValue({sync:{freshness:'STALE'}});
 expect((await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS')).status).toBe('FAILED');if(source==='pms')expect(f.turnover).not.toHaveBeenCalled();expect(f.dob).not.toHaveBeenCalled();
});
it('does not combine guest/DOB populations across a midnight source-date mismatch',async()=>{f.guests.mockResolvedValue({sync:{freshness:'LIVE'},data:{date:'2026-11-04'}});expect((await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS')).status).toBe('FAILED');expect(f.dob).not.toHaveBeenCalled();expect(f.nationality).not.toHaveBeenCalled()});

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

const statusRequest=()=>new Request('https://synthetic.invalid/api/system/live-source-refresh?status=1',{headers:{authorization:'Bearer synthetic-only'}});
async function twoNewIntervals(){for(const at of ['14:00:02','14:05:00']){vi.setSystemTime(new Date('2026-11-03T'+at+'Z'));for(const source of ['CLOUDBEDS','PARROT'] as const)expect((await refreshLiveSource(LIVE_PROPERTY,source)).status).toBe('CONFIRMED');}}
it('confirms execution with the observed 93/89 roster and provisional prior day, preserving their original truth',async()=>{
 vi.stubEnv('VERCEL_ENV','production');vi.stubEnv('CRON_SECRET','synthetic-only');
 const dob={status:'PARTIAL',refreshSucceeded:true,date:'2026-11-03',horizonEnd:'2026-11-06',lastAttemptAt:'2026-11-03T14:00:02Z',roster:{quality:{observedPopulation:93,expectedPopulation:89,populationComplete:false},confirmedAt:'2026-11-03T13:55:00Z'},birthdays:{upcomingBirthdays:[],confirmedAt:'2026-11-03T13:55:00Z'}};
 f.dob.mockResolvedValue(dob);const original=structuredClone(dob);
 f.week.mockImplementation(async()=>({freshness:'PARTIAL',refreshSucceeded:true,asOf:new Date().toISOString(),days:[{date:'2026-11-02',status:'INCOMPLETE',sourceState:'PROVISIONAL'},{date:'2026-11-03',status:'LIVE'}]}));
 await twoNewIntervals();const response=await GET(statusRequest());expect(response.status).toBe(200);const body=await response.json();expect(body).toMatchObject({cadenceReady:true,savedEvidenceReady:true,parrotReadersReady:true,privateNotificationsReady:true});
 if(process.env.ACTIVATION_CRITERIA_EVIDENCE)writeFileSync(process.env.ACTIVATION_CRITERIA_EVIDENCE,JSON.stringify({isolated:true,actualRouteResponse:body,retainedDob:dob,weeklyCoverage:'2026-11-02 PROVISIONAL; no archive supplied',privateDelivery:'Fixture join only; real cross-instance delivery NOT TESTED'},null,2));
 expect(dob).toEqual(original);expect(f.dob).toHaveBeenCalledTimes(2);expect(f.week).toHaveBeenCalledTimes(2);
 const history=await liveRefreshStatus(LIVE_PROPERTY,'CLOUDBEDS');expect(history.attempts.every(a=>a.criteriaVersion===2)).toBe(true);expect(history.attempts[0].phases).toContainEqual({name:'dob-birthday',ok:true,coverage:'PARTIAL'});
});
it.each(['pms','guests'] as const)('blocks missing, stale, expired and wrong-date mandatory %s evidence',async source=>{
 for(const value of [{sync:{freshness:'STALE',ageMs:0},data:{date:'2026-11-03'}},{sync:{freshness:'LIVE',ageMs:300001},data:{date:'2026-11-03'}},{sync:{freshness:'LIVE',ageMs:-1},data:{date:'2026-11-03'}},{sync:{freshness:'LIVE',ageMs:0},data:{date:'2026-11-02'}}]){
  f.docs.clear();vi.setSystemTime(new Date('2026-11-03T14:00:02Z'));f[source].mockResolvedValue(value);expect((await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS')).status).toBe('FAILED');
 }
});
it('blocks a provider return whose saved PMS readback is unavailable',async()=>{
 vi.setSystemTime(new Date('2026-11-03T14:00:02Z'));f.pms.mockResolvedValueOnce({sync:{freshness:'LIVE',ageMs:0},data:{date:'2026-11-03',counts:{inHouseGuests:89}}}).mockRejectedValue(Error('durable read unavailable'));
 const result=await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS');expect(result.status).toBe('FAILED');expect(result.phases).toContainEqual({name:'saved-core-evidence',ok:false,date:'2026-11-03'});
});
it.each(['dob','week'] as const)('does not turn a retained PARTIAL %s refresh failure into a coverage warning',async source=>{
 vi.setSystemTime(new Date('2026-11-03T14:00:02Z'));
 if(source==='dob')f.dob.mockResolvedValue({status:'PARTIAL',refreshSucceeded:false,date:'2026-11-03',horizonEnd:'2026-11-06',lastAttemptAt:new Date().toISOString(),birthdays:{upcomingBirthdays:[]}});
 else f.week.mockResolvedValue({freshness:'PARTIAL',refreshSucceeded:false,asOf:new Date().toISOString(),days:[{date:'2026-11-03',status:'LIVE'}]});
 const result=await refreshLiveSource(LIVE_PROPERTY,source==='dob'?'CLOUDBEDS':'PARROT');expect(result.status).toBe('FAILED');const phase=result.phases.find(p=>p.name===(source==='dob'?'dob-birthday':'archive-first-week'));expect(phase?.ok).toBe(false);expect(phase).not.toHaveProperty('coverage');
});
it.each(['dob','week'] as const)('keeps thrown supporting %s errors blocking and sanitized',async source=>{
 vi.setSystemTime(new Date('2026-11-03T14:00:02Z'));f[source].mockRejectedValue(Error('private authentication/storage failure'));
 const result=await refreshLiveSource(LIVE_PROPERTY,source==='dob'?'CLOUDBEDS':'PARROT');expect(result.status).toBe('FAILED');expect(JSON.stringify(result)).not.toContain('private authentication');
});
it('rejects unproven legacy supporting outcomes, expired DOB and stale weekly evidence',async()=>{
 vi.setSystemTime(new Date('2026-11-03T14:00:02Z'));
 for(const patch of [{refreshSucceeded:undefined},{lastAttemptAt:'2026-11-03T13:49:59Z'},{lastAttemptAt:'2026-11-03T13:50:02Z'},{lastAttemptAt:'2026-11-03T14:01:00Z'}]){f.docs.clear();f.dob.mockResolvedValue({status:'PARTIAL',refreshSucceeded:true,date:'2026-11-03',horizonEnd:'2026-11-06',lastAttemptAt:new Date().toISOString(),birthdays:{upcomingBirthdays:[]},...patch});expect((await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS')).status).toBe('FAILED');}
 f.docs.clear();f.week.mockResolvedValue({refreshSucceeded:true,freshness:'STALE',asOf:'2026-11-03T13:54:59Z',days:[{date:'2026-11-03',status:'LIVE'}]});expect((await refreshLiveSource(LIVE_PROPERTY,'PARROT')).status).toBe('FAILED');
});
it('rejects incoherent current-day Parrot readers during producer completion',async()=>{
 vi.setSystemTime(new Date('2026-11-03T14:00:02Z'));f.drinks.mockImplementation(async()=>({...normalizeParrotDrinkGame(emptyParrot()),summary:{drinks:999,excludedItems:0,drinkOrders:1}}));expect((await refreshLiveSource(LIVE_PROPERTY,'PARROT')).status).toBe('FAILED');
});
it('does not certify an interval whose completion CAS failed',async()=>{
 vi.setSystemTime(new Date('2026-11-03T14:00:02Z'));f.denyCompletion=true;await expect(refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS')).rejects.toThrow('completion conflicted');expect((await liveRefreshStatus(LIVE_PROPERTY,'CLOUDBEDS')).attempts[0].status).toBe('RUNNING');
});
it('requires two new markers and never relabels the old interval as confirmed',async()=>{
 vi.setSystemTime(new Date('2026-11-03T14:00:02Z'));const old={interval:Math.floor(Date.now()/300000)-1,startedAt:'2026-11-03T13:55:00Z',completedAt:'2026-11-03T13:55:20Z',status:'PARTIAL',phases:[{name:'dob-birthday',ok:false}]};
 for(const source of ['CLOUDBEDS','PARROT'] as const)f.docs.set(`live-refresh-cadence:${LIVE_PROPERTY}:${source}`,{revision:1,state:{attempts:[structuredClone(old)]}});
 for(const source of ['CLOUDBEDS','PARROT'] as const)await refreshLiveSource(LIVE_PROPERTY,source);
 let sources=await Promise.all((['CLOUDBEDS','PARROT'] as const).map(s=>liveRefreshStatus(LIVE_PROPERTY,s)));expect(sources[0].attempts).toHaveLength(1);expect(f.docs.get(`live-refresh-cadence:${LIVE_PROPERTY}:CLOUDBEDS`).state.attempts).toEqual([old]);expect(liveCadenceReady(sources,'2026-11-03')).toBe(false);
 vi.setSystemTime(new Date('2026-11-03T14:05:00Z'));for(const source of ['CLOUDBEDS','PARROT'] as const)await refreshLiveSource(LIVE_PROPERTY,source);
 sources=await Promise.all((['CLOUDBEDS','PARROT'] as const).map(s=>liveRefreshStatus(LIVE_PROPERTY,s)));expect(liveCadenceReady(sources,'2026-11-03')).toBe(true);for(const source of ['CLOUDBEDS','PARROT'])expect(f.docs.get(`live-refresh-cadence:${LIVE_PROPERTY}:${source}`).state.attempts).toEqual([old]);
 for(const source of sources)for(const attempt of source.attempts)delete attempt.criteriaVersion;expect(liveCadenceReady(sources,'2026-11-03')).toBe(false);
});
it('requires the same adjacent interval pair from both sources and a fresh completion clock',async()=>{
 await twoNewIntervals();const sources=await Promise.all((['CLOUDBEDS','PARROT'] as const).map(s=>liveRefreshStatus(LIVE_PROPERTY,s)));expect(liveCadenceReady(sources,'2026-11-03')).toBe(true);
 const mixed=structuredClone(sources);mixed[1].attempts.forEach(a=>a.interval++);expect(liveCadenceReady(mixed,'2026-11-03')).toBe(false);
 expect(liveCadenceReady(sources,'2026-11-04')).toBe(false);vi.setSystemTime(new Date('2026-11-03T14:10:01Z'));expect(liveCadenceReady(sources,'2026-11-03')).toBe(false);
});
it('keeps private join failure as an activation blocker after new intervals',async()=>{
 vi.stubEnv('VERCEL_ENV','production');vi.stubEnv('CRON_SECRET','synthetic-only');await twoNewIntervals();f.bridge.mockResolvedValue(false);const response=await GET(statusRequest());expect(response.status).toBe(503);expect(await response.json()).toMatchObject({cadenceReady:true,privateNotificationsReady:false});
});
it('keeps versioned interval markers private to server coordination',()=>{expect(isAllowedSharedScope(`live-refresh-cadence-v2:${LIVE_PROPERTY}:CLOUDBEDS`)).toBe(false);});

it('associates sanitized DOB metadata with the protected producer attempt and preserves all activation gates',async()=>{
 vi.setSystemTime(new Date('2026-11-03T14:00:02Z'));const logs=vi.spyOn(console,'info').mockImplementation(()=>{});
 f.dob.mockResolvedValue({status:'PARTIAL',refreshSucceeded:false,date:'2026-11-03',horizonEnd:'2026-11-06',lastAttemptAt:new Date().toISOString(),birthdays:{upcomingBirthdays:[]},refreshFailureDiagnostics:{failures:[{endpoint:'getGuest',httpStatus:401,category:'AUTHENTICATION',origin:'CACHED',durationMs:24,attemptCount:1,occurrences:2,raw:'SYNTH-private-leak'}],truncated:false}});
 const result=await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS');expect(result.status).toBe('FAILED');const phase=result.phases.find(p=>p.name==='dob-birthday');expect(phase?.ok).toBe(false);expect(phase).not.toHaveProperty('coverage');expect(phase?.failureDiagnostics?.failures[0]).toEqual({endpoint:'getGuest',httpStatus:401,category:'AUTHENTICATION',origin:'CACHED',durationMs:24,attemptCount:1,occurrences:2});
 const saved=await liveRefreshStatus(LIVE_PROPERTY,'CLOUDBEDS');expect(saved.attempts[0].phases).toContainEqual(phase);const event=logs.mock.calls.map(([value])=>JSON.parse(String(value))).find(row=>row.event==='canonical_supporting_refresh');expect(event).toMatchObject({event:'canonical_supporting_refresh',interval:saved.attempts[0].interval,startedAt:saved.attempts[0].startedAt,ok:false});expect(JSON.stringify([logs.mock.calls,saved])).not.toContain('SYNTH-private-leak');
 vi.stubEnv('VERCEL_ENV','production');vi.stubEnv('CRON_SECRET','synthetic-only');expect((await GET(new Request('https://synthetic.invalid/api/system/live-source-refresh?status=1'))).status).toBe(404);const response=await GET(statusRequest());expect(response.status).toBe(503);const readiness=await response.json();expect(readiness.cadenceReady).toBe(false);if(process.env.DOB_DIAGNOSTICS_EVIDENCE)writeFileSync(process.env.DOB_DIAGNOSTICS_EVIDENCE,JSON.stringify({evidence:'SYNTHETIC_LOCAL_FIXTURE_ONLY',producerAttempt:saved.attempts[0],protectedReadiness:{status:response.status,body:readiness},serverDiagnostic:event,rawMarkerOmitted:true},null,2));logs.mockRestore();
});


it('keeps MIN alarm write failure separate from saved provider publication and core readiness',async()=>{f.alarm.mockRejectedValueOnce(Error('synthetic alarm storage failure'));const result=await refreshLiveSource(LIVE_PROPERTY,'PARROT');expect(result.status).toBe('CONFIRMED');expect(result.phases.find(p=>p.name==='inventory')?.ok).toBe(true);expect(f.items).toHaveBeenCalledWith('2026-11-03',{refresh:true});expect(f.alarm).toHaveBeenCalledOnce();});

it('records a supporting financial failure without invalidating otherwise confirmed operational core',async()=>{f.financial.mockRejectedValueOnce(Error('Synthetic financial source unavailable'));const result=await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS');expect(result.status).toBe('CONFIRMED');expect(result.phases).toContainEqual({name:'saved-financial-sources',ok:false,requiredForCore:false});expect((await readScheduledOperationalReceipt('FRONT_DESK','2026-11-03'))?.state).toBe('CURRENT');expect(f.financial).toHaveBeenCalledOnce();});
it('still fails an original required phase even when supporting financial work succeeds',async()=>{f.dob.mockResolvedValue({status:'FAILED',refreshSucceeded:false});const result=await refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS');expect(result.status).toBe('FAILED');expect(result.phases.find(p=>p.name==='dob-birthday')?.ok).toBe(false);});
