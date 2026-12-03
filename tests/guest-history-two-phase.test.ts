import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),writes:0,population:[] as any[],failSave:false,failHistory:false}));
vi.mock('@/server/house-store',()=>({
 getSharedDocument:async(scope:string)=>structuredClone(f.docs.get(scope)??null),
 saveSharedDocument:async(scope:string,state:unknown,revision:number)=>{
  if(f.failSave)throw Error('Synthetic persistence unavailable');
  if((f.docs.get(scope)?.revision??0)!==revision)return{ok:false};
  f.writes++;const document={revision:revision+1,state:structuredClone(state)};f.docs.set(scope,document);return{ok:true,document};
 },
}));
vi.mock('@/server/preview-guest-fixtures',()=>({readPreviewGuestSource:async()=>null}));
vi.mock('@/server/cloudbeds-dob-snapshot',()=>({readCloudbedsDobSnapshot:async()=>null}));
vi.mock('@/server/cloudbeds-nationalities',()=>({getCloudbedsInHouseNationalitySummary:async()=>{throw Error('Synthetic optional source');}}));
const property='8335835769864192',date='2026-11-16',scope='canonical:'+property+':guests-current-v5',now='2026-11-16T12:00:00.000Z';
const current=(id:string)=>({guestID:id,reservationID:'stay-'+id,guestName:'Synthetic '+id,status:'checked_in',startDate:date,endDate:'2026-11-20',adults:1,children:0});
const historyCalls=()=>vi.mocked(fetch).mock.calls.filter(([input])=>new URL(String(input)).searchParams.has('guestID'));
beforeEach(()=>{
 vi.resetModules();vi.useFakeTimers();vi.setSystemTime(new Date(now));vi.stubEnv('CLOUDBEDS_API_KEY','isolated-only');vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);f.docs.clear();f.writes=0;f.failSave=false;f.failHistory=false;f.population=Array.from({length:21},(_,i)=>current(String(i)));
 vi.stubGlobal('fetch',vi.fn(async(input:URL)=>{
  const u=new URL(String(input)),id=u.searchParams.get('guestID');
  if(id){if(f.failHistory)return Response.json({success:false});const row=f.population.find(g=>g.guestID===id);return Response.json({success:true,data:row?[row,...(id==='20'?[{...row,reservationID:'past-'+id,status:'checked_out',startDate:'2026-08-01',endDate:'2026-08-02'}]:[])]:[]});}
  return Response.json({success:true,data:u.searchParams.get('status')==='checked_in'?f.population:[]});
 }));
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();vi.unstubAllGlobals();vi.restoreAllMocks();});
async function setup(){const api=await import('@/server/cloudbeds-sync'),{withLiveSourceRefresh}=await import('@/server/live-source-policy');return{api,run:<T>(work:()=>Promise<T>)=>withLiveSourceRefresh(property,'CLOUDBEDS',work)};}
it('publishes current membership before new history, persists fair progress across cold adjacent cycles and never renews source/history clocks on reuse',async()=>{
 let {api,run}=await setup();let phase:import('@/server/cloudbeds-sync').GuestHistoryPhase={};
 await run(async()=>{
  const first=await api.getCanonicalCloudbedsGuests(true,phase);expect(first.data.guests).toHaveLength(21);expect(first.data.historyEnriched).toBe(0);expect(first.data.returningGuests).toBeNull();expect(historyCalls()).toHaveLength(0);
  vi.setSystemTime(Date.parse(now)+1000);expect(await phase.run!()).toBe(true);expect(historyCalls()).toHaveLength(20);
  const stored=f.docs.get(scope);expect(stored.state.syncedAt).toBe(first.sync.syncedAt);expect(stored.state.data.asOf).toBe(first.data.asOf);expect(stored.state.data.historyEnriched).toBe(20);expect(stored.revision).toBe(2);
  const calls=vi.mocked(fetch).mock.calls.length,writes=f.writes;expect(await phase.run!()).toBe(false);expect(vi.mocked(fetch).mock.calls).toHaveLength(calls);expect(f.writes).toBe(writes);
 });
 const originalHistory=f.docs.get(scope).state.data.guests[0].returningHistory;
 vi.resetModules();vi.setSystemTime(Date.parse(now)+300000);vi.mocked(fetch).mockClear();({api,run}=await setup());phase={};
 await run(async()=>{
  const next=await api.getCanonicalCloudbedsGuests(true,phase);expect(next.data.historyEnriched).toBe(20);expect(next.data.guests[0].returningHistory).toEqual(originalHistory);expect(historyCalls()).toHaveLength(0);
  expect(await phase.run!()).toBe(true);expect(historyCalls()).toHaveLength(1);const saved=f.docs.get(scope);expect(saved.state.data.returningGuests).toBe(1);expect(saved.state.data.guests[0].returningHistory).toEqual(originalHistory);expect(saved.state.data.asOf).toBe(next.data.asOf);expect(saved.state.syncedAt).toBe(next.sync.syncedAt);
 });
 vi.resetModules();({api}=await setup());vi.mocked(fetch).mockClear();const writes=f.writes;expect((await api.getCanonicalCloudbedsGuests()).data.returningGuests).toBe(1);expect(vi.mocked(fetch).mock.calls).toHaveLength(0);expect(f.writes).toBe(writes);
});
it.each(['checkout','withdrawal','stay','property','date'] as const)('never overwrites a concurrent %s/revision change with late history',async kind=>{
 const {api,run}=await setup();const phase:import('@/server/cloudbeds-sync').GuestHistoryPhase={};
 await run(async()=>{
  await api.getCanonicalCloudbedsGuests(true,phase);const newer=structuredClone(f.docs.get(scope));newer.revision++;
  if(kind==='checkout')newer.state.data.guests[0].status='checked_out';if(kind==='withdrawal')newer.state.data.guests.shift();if(kind==='stay')newer.state.data.guests[0].reservationID='new-stay';if(kind==='property')newer.state.propertyId='different';if(kind==='date')newer.state.data.date='2026-11-17';
  f.docs.set(scope,newer);const writes=f.writes;expect(await phase.run!()).toBe(false);expect(f.docs.get(scope)).toEqual(newer);expect(f.writes).toBe(writes);
 });
});
it('retains current membership and saved evidence when history persistence fails, without a retry or invented confirmation',async()=>{
 const {api,run}=await setup(),phase:import('@/server/cloudbeds-sync').GuestHistoryPhase={};
 await run(async()=>{await api.getCanonicalCloudbedsGuests(true,phase);const saved=structuredClone(f.docs.get(scope));f.failSave=true;await expect(phase.run!()).rejects.toThrow('Synthetic persistence unavailable');expect(f.docs.get(scope)).toEqual(saved);const calls=vi.mocked(fetch).mock.calls.length;expect(await phase.run!()).toBe(false);expect(vi.mocked(fetch).mock.calls).toHaveLength(calls);});
});
it.each(['expired','rollover','outside producer'] as const)('does not enrich or write after %s',async kind=>{
 const {api,run}=await setup(),phase:import('@/server/cloudbeds-sync').GuestHistoryPhase={};await run(()=>api.getCanonicalCloudbedsGuests(true,phase));const writes=f.writes;vi.mocked(fetch).mockClear();
 if(kind==='expired')vi.setSystemTime(Date.parse(now)+300001);if(kind==='rollover')vi.setSystemTime(new Date('2026-11-17T06:00:00Z'));
 expect(await(kind==='outside producer'?phase.run!():run(phase.run!))).toBe(false);expect(vi.mocked(fetch).mock.calls).toHaveLength(0);expect(f.writes).toBe(writes);
});
it('keeps failed history unknown and old history expired instead of manufacturing a negative or advancing its clock',async()=>{
 let {api,run}=await setup();await run(()=>api.getCanonicalCloudbedsGuests(true));const original=f.docs.get(scope).state.data.guests[0].returningHistory;
 vi.resetModules();vi.setSystemTime(Date.parse(now)+900001);f.failHistory=true;({api,run}=await setup());const phase:import('@/server/cloudbeds-sync').GuestHistoryPhase={};
 await run(async()=>{const next=await api.getCanonicalCloudbedsGuests(true,phase);expect(next.data.guests[0].returning).toBeNull();expect(next.data.guests[0].returningHistory).toEqual(original);expect(next.data.returningGuests).toBeNull();await phase.run!();expect(f.docs.get(scope).state.data.guests[0].returning).toBeNull();expect(f.docs.get(scope).state.data.guests[0].returningHistory.confirmedAt).toBeNull();});
});

it('bounds an early expected-arrival history pass to four identities, with no second pass or source clock renewal',async()=>{const {api,run}=await setup(),phase:import('@/server/cloudbeds-sync').GuestHistoryPhase={};await run(async()=>{const original=await api.getCanonicalCloudbedsGuests(true,phase);expect(await phase.run!(4)).toBe(true);expect(historyCalls()).toHaveLength(4);const saved=structuredClone(f.docs.get(scope));expect(saved.state.syncedAt).toBe(original.sync.syncedAt);expect(saved.state.data.historyEnriched).toBe(4);expect(await phase.run!(20)).toBe(false);expect(historyCalls()).toHaveLength(4);expect(f.docs.get(scope)).toEqual(saved);});});
