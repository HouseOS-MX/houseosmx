import {setImmediate as yieldIO} from 'node:timers/promises';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
vi.mock('@/server/accounting-expenses',()=>({generateEndedAccountingMonth:async()=>({status:'NOT_DUE'})}));
vi.mock('@/server/bar-replenishment',()=>({refreshBarStockAlarms:async()=>({ok:true})}));
vi.mock('@/server/parrot-report-items',async original=>({...await original<typeof import('@/server/parrot-report-items')>(),getParrotSoldItemsReport:async()=>{const {normalizeParrotSoldItems}=await import('@/server/parrot-report-items');return normalizeParrotSoldItems(parrotInput());}}));
vi.mock('@/server/parrot',async original=>({...await original<typeof import('@/server/parrot')>(),getParrotInventorySnapshot:async()=>({freshness:'LIVE'})}));
vi.mock('@/server/parrot-today-fast',()=>({getFastParrotTodaySnapshot:async()=>{const {normalizeParrotSnapshot}=await import('@/server/parrot');return normalizeParrotSnapshot(parrotInput());}}));
vi.mock('@/server/parrot-drink-game',async original=>({...await original<typeof import('@/server/parrot-drink-game')>(),getParrotDrinkGameTodaySnapshot:async()=>{const {normalizeParrotDrinkGame}=await import('@/server/parrot-drink-game');return normalizeParrotDrinkGame(parrotInput());}}));
vi.mock('@/server/parrot-week-fast',()=>({getFastParrotWeekSnapshot:async()=>({freshness:'LIVE',refreshSucceeded:true,asOf:new Date().toISOString(),days:[{date,status:'LIVE'}]})}));
function parrotInput(){return{date,asOf:new Date().toISOString(),orders:[],items:[],truncated:false,rateLimitRemaining:null};}
vi.mock('@/server/future-occupancy-three-s',()=>({syncFutureOccupancyThreeSIfActivated:async()=>({ok:true})}));
vi.mock('@/server/front-desk-automation',()=>({runFrontDeskAutomation:async()=>({ok:true})}));
vi.mock('@/server/capacity-control',()=>({getCapacityControlView:async()=>({ok:true})}));
vi.mock('@/server/scheduled-guest-controls',()=>({refreshScheduledGuestControls:async()=>{if(f.fillCore)await f.fillCore();return{guestDataControl:null,dobThreeS:null,nationalityThreeS:null}}}));
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {AsyncLocalStorage} from 'node:async_hooks';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),reads:0,writes:0,minimumCoreMs:0,fillCore:undefined as undefined|(()=>Promise<void>)}));
vi.mock('@/server/house-store',()=>({
 getSharedDocument:async(s:string)=>{f.reads++;return structuredClone(f.docs.get(s)??null)},
 readSharedDocumentFields:async(s:string,fields:string[])=>{const d=f.docs.get(s);return d?{...d,state:Object.fromEntries(fields.map(k=>[k,d.state[k]]))}:null},
 getSharedDocumentsRaw:async(scopes:string[])=>new Map(scopes.filter(s=>f.docs.has(s)).map(s=>[s,structuredClone(f.docs.get(s))])),
 saveSharedDocument:async(s:string,state:any,revision:number)=>{if((f.docs.get(s)?.revision??0)!==revision)return{ok:false};f.writes++;const document={scope:s,state:structuredClone(state),revision:revision+1};f.docs.set(s,document);return{ok:true,document}},
}));
const property='8335835769864192';let start=Date.parse('2026-11-03T18:00:00Z'),date='2026-11-03',horizonEnd='2026-11-09';
beforeEach(()=>{vi.resetModules();vi.useFakeTimers();vi.setSystemTime(start);vi.stubEnv('CLOUDBEDS_API_KEY','synthetic-only');vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);vi.stubEnv('CLOUDBEDS_ACCOUNTING_TOKEN','synthetic-optional-bearer');for(const key of ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','NEXT_PUBLIC_SUPABASE_URL'])vi.stubEnv(key,'');f.docs.clear();f.reads=0;f.writes=0;f.minimumCoreMs=0;});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();vi.restoreAllMocks()});
const guest=(i:number)=>({guestID:`synthetic-g-${String(i).padStart(3,'0')}`,guestName:`Synthetic ${i}`,guestFirstName:'Synthetic',guestLastName:String(i),status:i<60?'checked_in':'confirmed'});
const shift=(day:string,n:number)=>new Date(Date.parse(day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const reservation=(i:number)=>({reservationID:`synthetic-r-${i}`,propertyID:property,status:i<60?'checked_in':'confirmed',startDate:shift(date,i<60?-2:1),endDate:shift(date,7),numberOfGuests:1,adults:1,children:0,numberOfRooms:1,guestName:`Synthetic ${i}`,guestList:[guest(i)],guests:[guest(i)],rooms:[]});
async function settle<T>(promise:Promise<T>){let done=false,value:T|undefined,error:unknown;promise.then(v=>{value=v;done=true},e=>{error=e;done=true});for(let i=0;i<2500&&!done;i++){await vi.advanceTimersByTimeAsync(100);await yieldIO();}if(!done)throw Error('Synthetic producer exceeded 250 seconds');if(error)throw error;return value!;}
it('models the captured cold/adjacent native envelope without inventing its unknown history allocation',async()=>{
 const delayMs=557,missingMembership=false,denialStatus=401,published=true,strategyFailure=false,isBaseline=process.env.REVENUE_ENVELOPE_BASELINE==='1';
 date='2026-11-16';horizonEnd=shift(date,6);start=Date.parse(date+'T18:00:00Z');vi.setSystemTime(start);vi.stubEnv('CRON_SECRET','isolated-native-only');vi.stubEnv('VERCEL_ENV','production');
 const {revenueStandardSeed}=await import('@/server/revenue-strategy');f.docs.set('tools',{revision:1,state:{standards:[revenueStandardSeed()],calendarEvents:[]}});
 const calls:Array<{at:number;endpoint:string;key:string;phase:string}>=[],phaseTimes:Array<{phase:string;started:number;elapsedMs:number}>=[],context=new AsyncLocalStorage<string>();
 const watch=(module:any,key:string,phase:string)=>{const original=module[key];vi.spyOn(module,key).mockImplementation((...args:unknown[])=>context.run(phase,async()=>{const began=Date.now();try{return await original(...args)}finally{phaseTimes.push({phase,started:began,elapsedMs:Date.now()-began})}}));};
 const sync=await import('@/server/cloudbeds-sync');watch(sync,'getCanonicalCloudbedsToday','pms-today');watch(sync,'getCanonicalCloudbedsGuests','guests');watch(sync,'getCanonicalCloudbedsNationalities','nationalities');
 watch(await import('@/server/cloudbeds-inhouse-guest-roster'),'getCloudbedsInHouseGuestRoster','dob-current');watch(await import('@/server/cloudbeds-birthday-horizon'),'getCloudbedsBirthdayHorizon','dob-horizon');watch(await import('@/server/cloudbeds-travel-party'),'getCloudbedsTravelPartySummary','travel-party');watch(await import('@/server/cloudbeds-capacity'),'getCloudbedsCapacitySnapshot','capacity');
 watch(sync,'getCanonicalCloudbedsFinance','finance');watch(sync,'getCanonicalCloudbedsBusiness','business');
 const outcomes:any[]=[];
 for(const [module,key] of [[await import('@/server/cloudbeds-management'),'getCanonicalCloudbedsManagement'],[await import('@/server/revenue-strategy'),'collectRevenueStrategyReadModel'],[await import('@/server/revenue-saved-inputs'),'refreshSavedRevenueInputs']] as const){const original=(module as any)[key];vi.spyOn(module as any,key).mockImplementation(async(...args:any[])=>{try{const value=await original(...args);outcomes.push({key,at:Date.now()-start,status:value.status,freshness:value.sync?.freshness,staleReason:value.sync?.staleReason,warnings:value.warnings});return value}catch(error){outcomes.push({key,at:Date.now()-start,error:error instanceof Error?error.message:String(error)});throw error}});}
 watch(await import('@/server/cloudbeds-travel-party'),'getBirthdayPartyContexts','birthday-companions');watch(await import('@/server/turnover-source-refresh'),'refreshTurnoverSource','turnover-backing');
 vi.stubGlobal('fetch',vi.fn(async(input:URL,init:RequestInit)=>{
  const u=new URL(input);if(u.hostname!=='api.cloudbeds.com'||init.method&&init.method!=='GET'&&!(init.method==='POST'&&(u.pathname.endsWith('/transactions')||u.pathname.endsWith('/query/summary'))))throw Error('Fixture blocks all mutations; only existing query POSTs allowed');
  const endpoint=u.pathname.split('/').at(-1)!;u.searchParams.sort();calls.push({at:Date.now(),endpoint,key:u.pathname+'?'+u.searchParams.toString(),phase:context.getStore()??'other'});
  await new Promise<void>((resolve,reject)=>{const timer=setTimeout(resolve,delayMs);init.signal?.addEventListener('abort',()=>{clearTimeout(timer);reject(new DOMException('Synthetic timeout','AbortError'))},{once:true})});
  if(strategyFailure&&endpoint==='getRooms'&&!context.getStore())return Response.json({message:'Synthetic inventory unavailable'},{status:503});
  let data:unknown=[];
  if(u.pathname==='/datainsights/v1.1/health'||u.pathname.endsWith('/deposits/balance'))return Response.json({message:'Synthetic optional API permission denied'},{status:denialStatus});
  if(u.pathname.startsWith('/accounting/'))return Response.json({data:[]});
  if(u.pathname.includes('/classic_reports/daily_financial_report/'))return Response.json({today:{room_revenue:1000,total_revenue:1100,adr:200,revpar:100,occupancy_percentage:.5},month_to_date:{room_revenue:3000,total_revenue:3300,adr:200,revpar:100,occupancy_percentage:.5}});
  if(u.pathname.includes('/datainsights/'))return Response.json(u.pathname.endsWith('/updated_at')?{updated_at:new Date().toISOString()}:{total:20,metrics:{room_revenue:{sum:1000},rooms_sold:{sum:5},adr:{aggregated:200},occupancy:{aggregated:25},capacity_count:{sum:20}}});
  if(endpoint==='getReservations'){
   if(u.searchParams.has('guestID')&&u.searchParams.get('sortByRecent')==='true'){
    const i=Number(u.searchParams.get('guestID')!.split('-').at(-1)),g=reservation(i);
    data=Number(u.searchParams.get('pageNumber'))===1?[g,...Array.from({length:99},(_,j)=>({...g,reservationID:'history-'+i+'-'+j,status:i===20&&j===0?'checked_out':'confirmed',startDate:i===20&&j===0?'2026-08-01':'2026-12-01',endDate:i===20&&j===0?'2026-08-02':'2026-12-02'}))]:[];
    return Response.json({success:true,data});
   }
   const candidates=u.searchParams.has('guestID')?[reservation(Number(u.searchParams.get('guestID')!.split('-').at(-1)))]:u.searchParams.get('status')==='checked_in'?Array.from({length:60},(_,i)=>reservation(i)):u.searchParams.get('checkInTo')===horizonEnd||published&&u.searchParams.get('datesQueryMode')==='rooms'?Array.from({length:175},(_,i)=>reservation(i+60)):[];
   const page=Number(u.searchParams.get('pageNumber')??1),size=Number(u.searchParams.get('pageSize')??100);data=candidates.slice((page-1)*size,page*size).map(r=>{if(!missingMembership||Number(r.reservationID.split('-').at(-1))>=6)return r;const omit=(g:ReturnType<typeof guest>)=>{const {status,...rest}=g;return rest;};return{...r,guestList:r.guestList.map(omit),guests:r.guests.map(omit)};});
  }else if(endpoint==='getGuest'){const i=Number(u.searchParams.get('guestID')!.split('-').at(-1));data={...guest(i),guestNationality:'Ireland',guestCountry:'Ireland',...(i<6?{birthDate:'1990-'+date.slice(5)}:{})};}
  else if(endpoint==='getReservation'&&u.searchParams.get('reservationID')?.startsWith('unattributed-'))data={reservationID:u.searchParams.get('reservationID'),propertyID:property};
  else if(endpoint==='getReservation'){const i=Number(u.searchParams.get('reservationID')!.split('-').at(-1));data=reservation(i);}
  else if(endpoint==='getDashboard')data={roomsOccupied:60,percentageOccupied:100};
  else if(endpoint==='getRooms'){const rooms=published?Array.from({length:120},(_,i)=>({roomID:`synthetic-bed-${i}`,roomName:`Synthetic bed ${i}`,roomTypeID:`synthetic-type-${i%3}`,roomTypeName:`${[12,8,6][i%3]} bed dorm`} )):[{roomID:'synthetic-room',roomName:'Synthetic',roomTypeID:'synthetic-type',roomTypeName:'Private'}];const page=Number(u.searchParams.get('pageNumber')??1),size=Number(u.searchParams.get('pageSize')??100);data=rooms.slice((page-1)*size,page*size);}
  else if(!['getHousekeepingStatus','getSources','getRoomTypes'].includes(endpoint))throw Error('Unexpected synthetic endpoint '+endpoint);
  return Response.json({success:true,data});
 }));
 let filler=Number(process.env.REVENUE_ENVELOPE_FILLER??(isBaseline?'-1':'85'));
 f.fillCore=async()=>{
  if(filler<0){if(!isBaseline)throw Error('Calibrate baseline first');filler=353-calls.length;if(filler<0)throw Error('Core already exceeds captured envelope');}
  const {cloudbedsOperationalRequest}=await import('@/server/cloudbeds-operational-request');
  await context.run('UNATTRIBUTED_CORE_ENVELOPE',async()=>{for(let i=0;i<filler;i++)await cloudbedsOperationalRequest('getReservation',{propertyID:property,reservationID:'unattributed-'+i,includeGuestRequirements:false});});
 };
 await Promise.all([import('@/server/accommodation-performance'),import('@/server/overview-financial-pulse')]);
 const {GET:nativeGet}=await import('@/app/api/system/live-source-refresh/route');
 const dobScope=`canonical:${property}:guest-dob-current-v1`,oldAt=date+'T17:00:00.000Z';
 const retained=Array.from({length:71},(_,i)=>({...guest(i),guestID:i<60?guest(i).guestID:`retained-old-${i}`,reservationID:`synthetic-r-${i}`,status:'checked_in',birthDate:'1990-01-01',checkIn:shift(date,-2),checkOut:shift(date,7)}));
 const oldQuality={status:'PARTIAL',expectedPopulation:60,observedPopulation:71,confirmedDobs:71,unresolved:0,populationComplete:false},diagnostics={candidates:0,profileLookups:0,profileSuccesses:0,datesFound:0,lookupFailures:0,sourceObserved:true};
 f.docs.set(dobScope,{revision:1,state:{schemaVersion:1,date,horizonEnd,lastAttemptAt:oldAt,status:'PARTIAL',refreshSucceeded:true,roster:{guests:retained,quality:oldQuality,diagnostics,confirmedAt:oldAt,observedAt:oldAt,evidence:Object.fromEntries(retained.map(g=>['g:'+g.guestID,'DOB_PRESENT']))},birthdays:{guests:[],upcomingBirthdays:[],quality:{...oldQuality,observedPopulation:0},diagnostics,confirmedAt:null}}});
 const measurements:Record<string,unknown>[]=[];let firstHorizonObserved:string[]=[],firstBirthdaysAt:string|null=null;
 let lastTodayAt='';
 for(const cycle of [0,1]){
  vi.setSystemTime(start+cycle*300000);const before=calls.length,began=Date.now(),result=await settle(nativeGet(new Request('https://isolated.invalid/api/system/live-source-refresh',{headers:{authorization:'Bearer isolated-native-only'}}))).then(async response=>{expect(response.status).toBe(200);const body=await response.json();return body.results.find((r:any)=>r.source==='CLOUDBEDS');}).catch(e=>{throw Error(e.message+' '+JSON.stringify({calls:calls.slice(-8),phases:phaseTimes.slice(-8),scopes:[...f.docs.keys()]}))});
  const elapsed=Date.now()-began,batch=calls.slice(before),profiles=batch.filter(c=>c.endpoint==='getGuest'),duplicates=profiles.length-new Set(profiles.map(c=>c.key)).size;
  measurements.push({cycle,status:result.status,elapsedMs:elapsed,requests:batch.length,repeatedRequests:batch.length-new Set(batch.map(c=>c.key)).size,profileRequests:profiles.length,repeatedProfiles:duplicates,phases:result.phases,byEndpoint:Object.fromEntries([...new Set(batch.map(c=>c.endpoint))].map(e=>[e,batch.filter(c=>c.endpoint===e).length])),byPhase:Object.fromEntries([...new Set(phaseTimes.filter(t=>t.started>=began).map(t=>t.phase))].map(p=>[p,{requests:batch.filter(c=>c.phase===p).length,elapsedMs:Math.max(...phaseTimes.filter(t=>t.phase===p&&t.started>=began).map(t=>t.elapsedMs),0)}]))});
  if(process.env.COORDINATION_EVIDENCE_DIR)writeFileSync(join(process.env.COORDINATION_EVIDENCE_DIR,`revenue-real-budget-${denialStatus}-${delayMs}-${missingMembership?'missing':'explicit'}-evidence.json`),JSON.stringify({environment:`ISOLATED SYNTHETIC FAKE CLOCK; ${delayMs} ms per provider response; NOT PRODUCTION TIMINGS`,missingMembership,currentGuests:60,retainedGuests:71,horizonGuests:235,measurements,storageReads:f.reads,storageWrites:f.writes},null,2));
  expect(result.status,JSON.stringify(measurements)).toBe('CONFIRMED');
  const cadence=f.docs.get(`live-refresh-cadence-v2:${property}:CLOUDBEDS`).state.attempts[0],firstOptional=batch.find(c=>c.phase==='finance'||c.phase==='business');
  if(process.env.COORDINATION_EVIDENCE_DIR)writeFileSync(join(process.env.COORDINATION_EVIDENCE_DIR,isBaseline?'native-envelope-baseline.json':'native-envelope-candidate.json'),JSON.stringify({classification:'ISOLATED SYNTHETIC ENVELOPE MODEL; NOT PRODUCTION REPLAY OR TIMINGS',captured:{coreAttempts:353,handlerGateElapsedMs:196723,remainingMs:15131},fillerRequestsPerCycle:filler,responseDelayMs:delayMs,historyAllocation:'Synthetic two-page histories; actual captured history share UNKNOWN. Unattributed filler is unchanged.',measurements}));
  if(isBaseline){if(cycle===0)expect(batch.length).toBe(353);expect(firstOptional).toBeUndefined();expect(f.docs.has('canonical:'+property+':revenue-strategy-inputs-v1')).toBe(false);const dob=f.docs.get(dobScope).state;expect(dob.todayCheck.status).toBe('COMPLETE');if(lastTodayAt)expect(Date.parse(dob.todayCheck.confirmedAt)).toBeGreaterThan(Date.parse(lastTodayAt));lastTodayAt=dob.todayCheck.confirmedAt;continue;}
  expect(firstOptional).toBeDefined();expect(Date.parse(cadence.completedAt)).toBeLessThanOrEqual(firstOptional!.at);
  expect(phaseTimes.filter(p=>p.started>=began&&p.phase==='finance')).toHaveLength(1);expect(phaseTimes.filter(p=>p.started>=began&&p.phase==='business')).toHaveLength(1);
  expect(batch.some(c=>c.endpoint==='health')).toBe(true);expect(batch.some(c=>c.phase==='business'&&c.endpoint==='getReservations')).toBe(true);
  const {getSavedRevenueInputs}=await import('@/server/revenue-saved-inputs'),{getFinancialHealthV2ReadModel}=await import('@/server/financial-health-v2');
  const readCount=calls.length,writeCount=f.writes,source=await getSavedRevenueInputs().catch(error=>{throw Error(error.message+' '+JSON.stringify({outcomes,calls:calls.slice(-24).map(c=>({...c,at:c.at-start})),scopes:[...f.docs.keys()],measurements}));});
  expect(source.management.today.roomRevenue).toBe(1000);expect(source.management.today.collected).toBe(0);expect(source.management.business.balances.depositPosted).toBeNull();
  if(published){expect(source.revenue.status).toBe(strategyFailure?'UNAVAILABLE':'PARTIAL');expect(source.revenue.inventory).toHaveLength(strategyFailure?0:61);if(strategyFailure){expect(source.coverage.revenue).toBe('UNAVAILABLE');expect(source.sourceConfirmations.forwardDemand).toBeNull();expect(source.revenue.upgradeOpportunities).toEqual([]);expect(source.revenue.eventCheckpoints).toEqual([]);expect(f.docs.has(`commercial-demand-history:${property}`)).toBe(false);expect(result.phases.find(p=>p.name==='saved-financial-sources')?.ok).toBe(false);}else{expect(source.revenue.coverage.totalCapacity).toBe(120);expect(source.revenue.coverage.reservations).toBe(235);expect(source.revenue.inventory[0].bookedUnits).toBe(60);}const {getRevenueStrategyReadModel}=await import('@/server/revenue-strategy');const strategy=await getRevenueStrategyReadModel();expect(strategy.status).toBe(source.revenue.status);if(strategyFailure)expect(strategy.freshness).toBeUndefined();else expect(strategy.freshness?.confirmedAt).toBe(source.asOf);const reopened=await getSavedRevenueInputs();expect(reopened.asOf).toBe(source.asOf);expect(reopened.revenue).toEqual(source.revenue);const {getCommercialWave1ReadModel}=await import('@/server/commercial-wave1');const financial=await getFinancialHealthV2ReadModel(),commercial=await getCommercialWave1ReadModel();expect(financial.bedHealth.actualMTD).toBe(3000);expect(commercial.financial.actuals.todayRevenue).toBe(1100);expect(financial.freshness?.confirmedAt).toBe(source.asOf);if(strategyFailure){expect(commercial.demand.forwardDays).toBe(0);expect(commercial.demand.warnings).toEqual(expect.arrayContaining(source.revenue.warnings));}}
  await Promise.all(Array.from({length:15},()=>getFinancialHealthV2ReadModel()));expect(calls).toHaveLength(readCount);expect(f.writes).toBe(writeCount);expect(elapsed).toBeLessThan(210000);expect(duplicates).toBe(0);expect(result.phases.map(p=>p.name)).toEqual(['pms-today','turnover-backing','front-desk-controls','guests','nationalities','travel-party','capacity','dob-birthday','guest-controls','saved-core-evidence','saved-financial-sources','guest-history']);
  const saved=f.docs.get(dobScope).state;expect(saved.roster.guests).toHaveLength(60);expect(Object.keys(saved.roster.inactiveEvidence)).toHaveLength(11);expect(Object.values(saved.roster.inactiveEvidence).every((r:any)=>r.confirmedAt===oldAt&&r.observedAt===oldAt)).toBe(true);
  expect(saved.birthdays.quality.observedPopulation).toBe(235);expect(saved.birthdays.quality.status).toBe('PARTIAL');expect(saved.birthdays.upcomingBirthdays).toHaveLength(6);expect(saved.birthdays.evidence['g:synthetic-g-006']).toBe('UNCONFIRMED');expect(saved.birthdays.observedAtByGuest['g:synthetic-g-006']).toBeUndefined();
  expect(Date.parse(saved.lastAttemptAt)).toBeGreaterThanOrEqual(began);expect(saved.todayCheck).toMatchObject({scope:'VERIFIED_CURRENT_GUESTS',status:'COMPLETE',partialCoverage:true});expect(saved.todayCheck.birthdays).toHaveLength(6);expect(Date.parse(saved.todayCheck.confirmedAt)).toBeGreaterThanOrEqual(began);if(lastTodayAt)expect(Date.parse(saved.todayCheck.confirmedAt)).toBeGreaterThan(Date.parse(lastTodayAt));lastTodayAt=saved.todayCheck.confirmedAt;
  if(cycle===0){firstHorizonObserved=Object.keys(saved.birthdays.attemptedAtByGuest);firstBirthdaysAt=saved.birthdays.confirmedAt;}
  if(cycle===1)expect(Date.parse(saved.birthdays.confirmedAt)).toBeGreaterThan(Date.parse(firstBirthdaysAt!));
  if(cycle===3){expect(Object.keys(saved.birthdays.attemptedAtByGuest).some(k=>!firstHorizonObserved.includes(k))).toBe(true);expect(Date.parse(saved.birthdays.confirmedAt)).toBeGreaterThanOrEqual(began);}
 }
 expect(calls.some(c=>c.endpoint==='getGuestsByFilter')).toBe(false);
},30000);
