// Producer regression: scheduled refresh capability; saved-only reads are covered separately.
vi.mock('@/server/live-source-policy',async original=>({...await original<typeof import('@/server/live-source-policy')>(),liveSourceRefreshAllowed:()=>true}));
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const storage=vi.hoisted(()=>({documents:new Map<string,{revision:number;state:unknown}>()}));
vi.mock('@/server/house-store',()=>({
 getSharedDocument:async(scope:string)=>storage.documents.get(scope)||null,
 saveSharedDocument:async(scope:string,state:unknown,expected:number)=>{
  const old=storage.documents.get(scope);if((old?.revision||0)!==expected)return{ok:false,current:old};
  const document={revision:expected+1,state};storage.documents.set(scope,JSON.parse(JSON.stringify(document)));return{ok:true,document};
 },
}));
vi.mock('@/server/preview-guest-fixtures',()=>({readPreviewGuestSource:async()=>null}));
vi.mock('@/server/cloudbeds-dob-snapshot',()=>({readCloudbedsDobSnapshot:async()=>null}));
vi.mock('@/server/cloudbeds-nationalities',()=>({getCloudbedsInHouseNationalitySummary:async()=>{throw new Error('Isolated source')}}));
beforeEach(()=>{vi.resetModules();storage.documents.clear();vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-30T23:11:25Z'));vi.stubEnv('CLOUDBEDS_API_KEY','synthetic');
 vi.stubGlobal('fetch',vi.fn(async(input:URL)=>{const url=new URL(String(input));const guestID=url.searchParams.get('guestID');
 const population=Array.from({length:21},(_,i)=>({guestID:String(i),reservationID:`current-${i}`,guestName:`Synthetic ${i}`,status:'checked_in',startDate:'2026-10-30',endDate:'2026-11-03',adults:1}));
 const current=population.find(g=>g.guestID===guestID);
 return Response.json({success:true,data:guestID?current?[current,...(guestID==='20'?[{...current,reservationID:'prior-20',status:'checked_out',startDate:'2026-07-01',endDate:'2026-07-03'}]:[])]:[]:url.searchParams.has('status')?population:[]});
 }));
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();vi.unstubAllGlobals();});
it('persists progressive history coverage in the canonical document and serves it on refresh after a cold start',async()=>{
 let api=await import('@/server/cloudbeds-sync');
 const first=await api.getCanonicalCloudbedsGuests();expect(first.data.returningGuests).toBeNull();expect(first.data.historyEnriched).toBe(20);
 const beforeCalls=vi.mocked(fetch).mock.calls.length;
 expect((await api.getCanonicalCloudbedsGuests()).data).toEqual(first.data);expect(vi.mocked(fetch).mock.calls).toHaveLength(beforeCalls);
 vi.setSystemTime(new Date('2026-10-30T23:16:26Z'));vi.resetModules();vi.mocked(fetch).mockClear();api=await import('@/server/cloudbeds-sync');
 const next=await api.getCanonicalCloudbedsGuests();expect(next.data.returningGuests).toBe(1);expect(next.data.historyEnriched).toBe(21);expect(next.sync.revision).toBe(2);
 expect(vi.mocked(fetch).mock.calls.filter(([input])=>new URL(String(input)).searchParams.has('guestID'))).toHaveLength(1);
 vi.resetModules();api=await import('@/server/cloudbeds-sync');vi.mocked(fetch).mockClear();
 expect((await api.getCanonicalCloudbedsGuests()).data.returningGuests).toBe(1);expect(vi.mocked(fetch).mock.calls).toHaveLength(0);
 const brief=await import('@/server/daily-house-brief-snapshot');
 const saved=await brief.seedDailyBriefSnapshot('2026-10-30');
 expect(saved?.data.guests?.returningGuests?.map(g=>g.guestID)).toEqual(['20']);
 expect(saved?.data.guests?.returningGuestsStatus).toBe(next.data.returningGuestsStatus);
 expect((await brief.readDailyBriefSnapshot('2026-10-30'))?.data.guests?.returningGuests).toEqual(saved?.data.guests?.returningGuests);
});
it('preserves original history provenance through saved canonical refresh and the compact daily projection',async()=>{
 let api=await import('@/server/cloudbeds-sync');await api.getCanonicalCloudbedsGuests();
 vi.setSystemTime(new Date('2026-10-30T23:16:26Z'));vi.resetModules();api=await import('@/server/cloudbeds-sync');
 const confirmed=await api.getCanonicalCloudbedsGuests(),original=confirmed.data.guests.find(g=>g.returning===true)!.returningHistory!.confirmedAt;
 vi.setSystemTime(new Date('2026-10-30T23:32:27Z'));vi.resetModules();const provider=fetch;
 vi.stubGlobal('fetch',vi.fn(async(input:URL)=>new URL(String(input)).searchParams.has('guestID')?Response.json({success:false}):provider(input)));
 api=await import('@/server/cloudbeds-sync');const retained=await api.getCanonicalCloudbedsGuests();
 expect(retained.data.returningGuests).toBe(1);expect(retained.data.historyEnriched).toBe(0);expect(retained.data.returningGuestsStatus).toBe('PARTIAL');
 const brief=await import('@/server/daily-house-brief-snapshot');const saved=await brief.seedDailyBriefSnapshot('2026-10-30');
 expect(saved?.data.guests?.returningGuests?.[0].returningHistory).toMatchObject({confirmedAt:original,retained:true});
 expect(saved?.data.guests?.returningGuestsStatus).toBe('PARTIAL');
});
