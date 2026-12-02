import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
vi.mock('@/server/cloudbeds-nationalities',()=>({getCloudbedsInHouseNationalitySummary:async()=>{throw new Error('Isolated nationality source')}}));
const date='2026-10-30';
const current=(id:string,reservationID=`stay-${id}`)=>({guestID:id,reservationID,guestName:`Synthetic ${id}`,status:'checked_in',startDate:date,endDate:'2026-11-03',adults:1,children:0});
const prior=(id:string)=>({...current(id,`previous-${id}`),status:'checked_out',startDate:'2026-08-01',endDate:'2026-08-03'});
let population:ReturnType<typeof current>[],histories:Record<string,unknown>;
beforeEach(()=>{vi.resetModules();vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-30T23:11:25Z'));vi.stubEnv('CLOUDBEDS_API_KEY','isolated-synthetic');population=[];histories={};vi.stubGlobal('fetch',vi.fn(async(input:URL)=>{const url=new URL(String(input)),id=url.searchParams.get('guestID');if(id)return Response.json(histories[id]??{success:true,data:[population.find(g=>g.guestID===id)].filter(Boolean)});return Response.json({success:true,data:url.searchParams.has('status')?population:[]});}));});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();});
describe('Returning-guest evidence, never name matching',()=>{
 it('does not turn an unenriched population into zero',async()=>{population=Array.from({length:21},(_,i)=>current(String(i)));const {getCloudbedsGuestIntelligence}=await import('@/server/cloudbeds-guest-intelligence');const result=await getCloudbedsGuestIntelligence();expect(result.returningGuestsStatus).toBe('PARTIAL');expect(result.returningGuests).toBeNull();});
 it('keeps an empty history response unknown instead of inventing a first stay',async()=>{population=[current('a')];histories.a={success:true,data:[]};const {getCloudbedsGuestIntelligence}=await import('@/server/cloudbeds-guest-intelligence');const result=await getCloudbedsGuestIntelligence();expect(result.guests[0].returning).toBeNull();expect(result.returningGuests).toBeNull();});
 it('finds a completed prior stay even when ten recent future reservations precede it',async()=>{population=[current('a')];histories.a={success:true,data:[...Array.from({length:11},(_,i)=>({...current('a',`future-${i}`),status:'confirmed',startDate:`2026-12-${String(i+1).padStart(2,'0')}`,endDate:'2026-12-31'})),current('a'),prior('a')]};const {getCloudbedsGuestIntelligence}=await import('@/server/cloudbeds-guest-intelligence');const result=await getCloudbedsGuestIntelligence();expect(result.guests[0].returning).toBe(true);expect(result.returningGuests).toBe(1);});
 it('counts one guest ID once across duplicate active reservation records',async()=>{population=[current('a'),current('a','extension')];histories.a={success:true,data:[...population,prior('a')]};const {getCloudbedsGuestIntelligence}=await import('@/server/cloudbeds-guest-intelligence');expect((await getCloudbedsGuestIntelligence()).returningGuests).toBe(1);});
 it('allows a genuine zero only with complete matching history for the whole population',async()=>{population=[current('a')];const {getCloudbedsGuestIntelligence}=await import('@/server/cloudbeds-guest-intelligence');const result=await getCloudbedsGuestIntelligence();expect(result.guests[0].returning).toBe(false);expect(result.returningGuestsStatus).toBe('LIVE');expect(result.returningGuests).toBe(0);});
 it('keeps failed provider payloads unknown',async()=>{population=[current('a')];histories.a={success:false,message:'Synthetic source failure'};const {getCloudbedsGuestIntelligence}=await import('@/server/cloudbeds-guest-intelligence');const result=await getCloudbedsGuestIntelligence();expect(result.guests[0].returning).toBeNull();expect(result.returningGuests).toBeNull();});
 it('does not claim a complete zero when reservation headcount includes unrepresented companions',async()=>{population=[{...current('a'),adults:2}];const {getCloudbedsGuestIntelligence}=await import('@/server/cloudbeds-guest-intelligence');const result=await getCloudbedsGuestIntelligence();expect(result.returningGuestsStatus).toBe('PARTIAL');expect(result.returningGuests).toBeNull();});
 it('rejects wrong-property history without making new or cross-property requests',async()=>{population=[current('a')];histories.a={success:true,data:[{...current('a'),propertyID:'different-property'},prior('a')]};const {getCloudbedsGuestIntelligence}=await import('@/server/cloudbeds-guest-intelligence');expect((await getCloudbedsGuestIntelligence()).returningGuests).toBeNull();for(const [input] of vi.mocked(fetch).mock.calls)expect(new URL(String(input)).searchParams.get('propertyID')).toBe('8335835769864192');});
 it('never joins different guest IDs with the same name',async()=>{population=[current('a'),{...current('b'),guestName:'Synthetic a'}];histories.a={success:true,data:[current('a'),prior('a')]};const {getCloudbedsGuestIntelligence}=await import('@/server/cloudbeds-guest-intelligence');const result=await getCloudbedsGuestIntelligence();expect(result.guests.map(g=>g.returning)).toEqual([true,false]);expect(result.returningGuests).toBe(1);});
 it('preserves the public ten-record history limit while classifying from the full bounded source',async()=>{population=[current('a')];histories.a={success:true,data:[current('a'),...Array.from({length:12},(_,i)=>({...prior('a'),reservationID:`prior-${i}`}))]};const {getCloudbedsGuestStayHistory,getCloudbedsGuestIntelligence}=await import('@/server/cloudbeds-guest-intelligence');const history=await getCloudbedsGuestStayHistory('a');expect(history.stays).toHaveLength(10);expect((await getCloudbedsGuestIntelligence()).returningGuests).toBe(1);expect(vi.mocked(fetch).mock.calls.filter(([input])=>new URL(String(input)).searchParams.has('guestID'))).toHaveLength(1);});
 it('does not treat a past confirmed booking as a completed stay',async()=>{population=[current('a')];histories.a={success:true,data:[current('a'),{...prior('a'),status:'confirmed'}]};const {getCloudbedsGuestIntelligence}=await import('@/server/cloudbeds-guest-intelligence');expect((await getCloudbedsGuestIntelligence()).guests[0].returning).toBe(false);});
 it('keeps a page-limit negative unknown and preserves the existing five-page bound',async()=>{population=[current('a')];histories.a={success:true,data:Array.from({length:100},(_,i)=>({...current('a',`future-${i}`),status:'confirmed',startDate:'2026-12-01'}))};const {getCloudbedsGuestIntelligence}=await import('@/server/cloudbeds-guest-intelligence');const result=await getCloudbedsGuestIntelligence();expect(result.returningGuests).toBeNull();expect(vi.mocked(fetch).mock.calls.filter(([input])=>new URL(String(input)).searchParams.has('guestID'))).toHaveLength(5);});
});
describe('Bounded coverage advances beyond the first batch',()=>{
 it('discovers position 21 after a persisted refresh and a cold process, then retains it',async()=>{
  population=Array.from({length:21},(_,i)=>current(String(i)));histories['20']={success:true,data:[current('20'),prior('20')]};
  let api=await import('@/server/cloudbeds-guest-intelligence');const first=await api.getCloudbedsGuestIntelligence();
  expect(first.returningGuests).toBeNull();const saved=JSON.parse(JSON.stringify(first));
  vi.resetModules();vi.setSystemTime(new Date('2026-10-30T23:12:26Z'));vi.mocked(fetch).mockClear();
  api=await import('@/server/cloudbeds-guest-intelligence');const second=await api.getCloudbedsGuestIntelligence({previous:saved});
  expect(second.guests.find(g=>g.guestID==='20')?.returning).toBe(true);expect(second.returningGuests).toBe(1);expect(second.historyEnriched).toBe(21);
  expect(vi.mocked(fetch).mock.calls.filter(([input])=>new URL(String(input)).searchParams.has('guestID'))).toHaveLength(1);
  vi.resetModules();vi.mocked(fetch).mockClear();api=await import('@/server/cloudbeds-guest-intelligence');
  const third=await api.getCloudbedsGuestIntelligence({previous:JSON.parse(JSON.stringify(second))});
  expect(third.returningGuests).toBe(1);expect(vi.mocked(fetch).mock.calls.filter(([input])=>new URL(String(input)).searchParams.has('guestID'))).toHaveLength(0);
 });
 it('does not let the first twenty failed histories starve an unchecked returner',async()=>{
  population=Array.from({length:21},(_,i)=>current(String(i)));for(let i=0;i<20;i++)histories[String(i)]={success:false};
  histories['20']={success:true,data:[current('20'),prior('20')]};
  let api=await import('@/server/cloudbeds-guest-intelligence');const first=await api.getCloudbedsGuestIntelligence();
  vi.resetModules();api=await import('@/server/cloudbeds-guest-intelligence');
  const next=await api.getCloudbedsGuestIntelligence({previous:JSON.parse(JSON.stringify(first))});
  expect(next.returningGuests).toBe(1);expect(next.returningGuestsStatus).toBe('PARTIAL');expect(next.guests.filter(g=>g.returning===null)).toHaveLength(20);
 });
 it('retries failed histories on the next ordinary refresh without waiting for the successful-history cache TTL',async()=>{
  population=[current('a')];histories.a={success:false};let api=await import('@/server/cloudbeds-guest-intelligence');
  const first=await api.getCloudbedsGuestIntelligence();expect(first.returningGuests).toBeNull();
  histories.a={success:true,data:[current('a'),prior('a')]};vi.resetModules();api=await import('@/server/cloudbeds-guest-intelligence');
  expect((await api.getCloudbedsGuestIntelligence({previous:first})).returningGuests).toBe(1);
 });
 it.each(['property','calendar date'])('does not reuse another %s as coverage progress',async boundary=>{
  population=Array.from({length:21},(_,i)=>current(String(i)));const api=await import('@/server/cloudbeds-guest-intelligence');
  const first=await api.getCloudbedsGuestIntelligence();vi.resetModules();const cold=await import('@/server/cloudbeds-guest-intelligence');
  const previous=boundary==='property'?{...first,returningHistoryPropertyID:'different-property'}:{...first,date:'2026-10-29'};
  const next=await cold.getCloudbedsGuestIntelligence({previous});
  expect(next.guests[20].returning).toBeNull();expect(next.returningGuests).toBeNull();
 });
 it('uses the existing warm history cache before selecting unchecked guest IDs',async()=>{
  population=Array.from({length:21},(_,i)=>current(String(i)));histories['20']={success:true,data:[current('20'),prior('20')]};
  const api=await import('@/server/cloudbeds-guest-intelligence');await api.getCloudbedsGuestIntelligence();vi.mocked(fetch).mockClear();
  expect((await api.getCloudbedsGuestIntelligence()).returningGuests).toBe(1);
  expect(vi.mocked(fetch).mock.calls.filter(([input])=>new URL(String(input)).searchParams.has('guestID'))).toHaveLength(1);
 });
 it('retains a confirmed prior stay for the same eligible guest/stay without renewing its clocks or claiming fresh coverage',async()=>{
  population=[current('a')];histories.a={success:true,data:[current('a'),prior('a')]};let api=await import('@/server/cloudbeds-guest-intelligence');
  const first=await api.getCloudbedsGuestIntelligence();expect(first.returningGuests).toBe(1);
  vi.resetModules();vi.setSystemTime(new Date('2026-10-30T23:27:26Z'));histories.a={success:false};api=await import('@/server/cloudbeds-guest-intelligence');
  const next=await api.getCloudbedsGuestIntelligence({previous:first});expect(next.guests[0].returning).toBe(true);expect(next.returningGuests).toBe(1);
  expect(next.guests[0].returningHistory).toMatchObject({confirmedAt:first.guests[0].returningHistory!.confirmedAt,retained:true});
  expect(next.historyEnriched).toBe(0);expect(next.returningGuestsStatus).toBe('PARTIAL');
  vi.resetModules();api=await import('@/server/cloudbeds-guest-intelligence');
  const cold=await api.getCloudbedsGuestIntelligence({previous:JSON.parse(JSON.stringify(next))});
  expect(cold.guests[0].returningHistory?.confirmedAt).toBe(first.guests[0].returningHistory?.confirmedAt);expect(cold.returningGuests).toBe(1);
 });
 it('expires negative history into unknown and never invents a retained first-stay zero',async()=>{
  population=[current('a')];let api=await import('@/server/cloudbeds-guest-intelligence');const first=await api.getCloudbedsGuestIntelligence();expect(first.guests[0].returning).toBe(false);
  vi.resetModules();vi.setSystemTime(new Date('2026-10-30T23:27:26Z'));histories.a={success:false};api=await import('@/server/cloudbeds-guest-intelligence');
  const next=await api.getCloudbedsGuestIntelligence({previous:first});expect(next.guests[0].returning).toBeNull();expect(next.returningGuests).toBeNull();expect(next.historyEnriched).toBe(0);
 });
 it.each(['guest','reservation','dates','property','service date','missing confirmation','future confirmation','invalid confirmation','invalid snapshot','future snapshot'] as const)('does not carry a last-confirmed positive across changed %s',async boundary=>{
  population=[current('a')];histories.a={success:true,data:[current('a'),prior('a')]};let api=await import('@/server/cloudbeds-guest-intelligence');const first=await api.getCloudbedsGuestIntelligence();
  if(boundary==='guest')population=[current('b')];
  if(boundary==='reservation')population=[current('a','new-reservation')];
  if(boundary==='dates')population=[{...current('a'),endDate:'2026-11-04'}];
  if(boundary==='property')first.returningHistoryPropertyID='another-property';
  if(boundary==='service date')first.date='2026-10-29';
  if(boundary==='missing confirmation')first.guests[0].returningHistory!.confirmedAt=null;
  if(boundary==='future confirmation')first.guests[0].returningHistory!.confirmedAt='2026-10-31T23:11:25Z';
  if(boundary==='invalid confirmation')first.guests[0].returningHistory!.confirmedAt='not-a-clock';
  if(boundary==='invalid snapshot')first.asOf='not-a-clock';
  if(boundary==='future snapshot')first.asOf='2026-10-31T23:11:25Z';
  vi.resetModules();vi.setSystemTime(new Date('2026-10-30T23:27:26Z'));histories={a:{success:false},b:{success:false}};api=await import('@/server/cloudbeds-guest-intelligence');
  expect((await api.getCloudbedsGuestIntelligence({previous:first})).returningGuests).toBeNull();
 });
 it('keeps the positive on the core refresh before deferred history runs, without adding a history read',async()=>{
  population=[current('a')];histories.a={success:true,data:[current('a'),prior('a')]};let api=await import('@/server/cloudbeds-guest-intelligence');const first=await api.getCloudbedsGuestIntelligence();
  vi.resetModules();vi.setSystemTime(new Date('2026-10-30T23:27:26Z'));vi.mocked(fetch).mockClear();api=await import('@/server/cloudbeds-guest-intelligence');
  const deferred=vi.fn();const core=await api.getCloudbedsGuestIntelligence({previous:first,deferHistory:deferred});
  expect(core.returningGuests).toBe(1);expect(core.historyEnriched).toBe(0);expect(core.guests[0].returningHistory?.confirmedAt).toBe(first.guests[0].returningHistory?.confirmedAt);
  expect(deferred).toHaveBeenCalledOnce();expect(vi.mocked(fetch).mock.calls.filter(([input])=>new URL(String(input)).searchParams.has('guestID'))).toHaveLength(0);
 });
 it.each(['checked_out','canceled','no_show'])('drops the retained match after current membership exits (%s)',async status=>{
  population=[current('a')];histories.a={success:true,data:[current('a'),prior('a')]};let api=await import('@/server/cloudbeds-guest-intelligence');const first=await api.getCloudbedsGuestIntelligence();
  population=[{...current('a'),status}];vi.resetModules();vi.setSystemTime(new Date('2026-10-30T23:27:26Z'));histories.a={success:false};api=await import('@/server/cloudbeds-guest-intelligence');
  const next=await api.getCloudbedsGuestIntelligence({previous:first});expect(next.returningGuests).toBeNull();expect(next.guests.some(g=>g.returning===true)).toBe(false);
 });
 it('uses a newer successful history correction instead of retaining the older positive',async()=>{
  population=[current('a')];histories.a={success:true,data:[current('a'),prior('a')]};let api=await import('@/server/cloudbeds-guest-intelligence');const first=await api.getCloudbedsGuestIntelligence();
  vi.resetModules();vi.setSystemTime(new Date('2026-10-30T23:27:26Z'));histories.a={success:true,data:[current('a')]};api=await import('@/server/cloudbeds-guest-intelligence');
  const next=await api.getCloudbedsGuestIntelligence({previous:first});expect(next.guests[0].returning).toBe(false);expect(next.guests[0].returningHistory).not.toHaveProperty('retained');expect(next.returningGuests).toBe(0);
 });
 it('does not reuse a checked first-stay result for a different current reservation',async()=>{
  population=[current('a')];let api=await import('@/server/cloudbeds-guest-intelligence');const first=await api.getCloudbedsGuestIntelligence();
  population=[current('a','new-stay')];histories.a={success:true,data:[]};vi.resetModules();api=await import('@/server/cloudbeds-guest-intelligence');
  expect((await api.getCloudbedsGuestIntelligence({previous:first})).returningGuests).toBeNull();
 });
 it('limits a refresh to twenty unique histories and four simultaneous history requests',async()=>{
  population=Array.from({length:41},(_,i)=>current(String(i)));const original=fetch;let active=0,peak=0;
  vi.stubGlobal('fetch',vi.fn(async(input:URL)=>{const isHistory=new URL(String(input)).searchParams.has('guestID');if(isHistory){active++;peak=Math.max(peak,active);await Promise.resolve();}try{return await original(input);}finally{if(isHistory)active--;}}));
  const api=await import('@/server/cloudbeds-guest-intelligence');const result=await api.getCloudbedsGuestIntelligence();
  expect(result.historyEnriched).toBe(20);expect(peak).toBeLessThanOrEqual(4);
  expect(vi.mocked(fetch).mock.calls.filter(([input])=>new URL(String(input)).searchParams.has('guestID'))).toHaveLength(20);
 });
});
