import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const guest={reservationID:'SYNTH-R',guestID:'SYNTH-G',guestName:'Synthetic Guest',birthDate:null,status:'checked_in',checkIn:'2026-11-01',checkOut:'2026-11-05'};
beforeEach(()=>{vi.resetModules();vi.stubEnv('CLOUDBEDS_API_KEY','synthetic-only');});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
it('distinguishes a genuine missing DOB from a request failure without changing negative evidence',async()=>{
 const {captureSupportingRefresh}=await import('@/server/supporting-refresh-outcome');const {enrichCloudbedsGuestDobs}=await import('@/server/cloudbeds-dob');
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:true,data:{guestID:'SYNTH-G',birthDate:null}})));
 const result=await captureSupportingRefresh(()=>enrichCloudbedsGuestDobs([guest as any]));expect(result.succeeded).toBe(true);expect(result.value.guests[0].birthDate).toBeNull();expect(result.value.evidence['g:SYNTH-G']).toBe('DOB_ABSENT_CONFIRMED');
});
it('retains the fallback result but reports an actual authentication error even if another request succeeds',async()=>{
 const {captureSupportingRefresh}=await import('@/server/supporting-refresh-outcome');const {enrichCloudbedsGuestDobs}=await import('@/server/cloudbeds-dob');
 vi.stubGlobal('fetch',vi.fn(async(input:URL)=>String(input).includes('/getGuest?')?Response.json({error:'synthetic'},{status:401}):Response.json({success:true,data:{guestID:'SYNTH-G',birthDate:'1990-11-03'}})));
 const result=await captureSupportingRefresh(()=>enrichCloudbedsGuestDobs([guest as any]));expect(result.succeeded).toBe(false);expect(result.value.guests[0].birthDate).toBe('1990-11-03');
 const calls=vi.mocked(fetch).mock.calls.length;const cached=await captureSupportingRefresh(()=>enrichCloudbedsGuestDobs([guest as any]));expect(cached.succeeded).toBe(false);expect(cached.value.guests).toEqual(result.value.guests);expect(vi.mocked(fetch).mock.calls).toHaveLength(calls);
});
it('detects a swallowed roster outage while preserving canonical fallback guests',async()=>{
 const {captureSupportingRefresh}=await import('@/server/supporting-refresh-outcome');const {getCloudbedsInHouseGuestRoster}=await import('@/server/cloudbeds-inhouse-guest-roster');
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({error:'synthetic'},{status:401})));
 const result=await captureSupportingRefresh(()=>getCloudbedsInHouseGuestRoster([{...guest,birthDate:'1990-01-01'} as any],'2026-11-03',1));expect(result.succeeded).toBe(false);expect(result.value.guests).toHaveLength(1);expect(result.value.guests[0].birthDate).toBe('1990-01-01');
});
it('does not treat an HTTP-200 provider error payload as successful refresh execution',async()=>{
 const {captureSupportingRefresh}=await import('@/server/supporting-refresh-outcome');const {getCloudbedsInHouseGuestRoster}=await import('@/server/cloudbeds-inhouse-guest-roster');
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:false,message:'synthetic denied'})));
 expect((await captureSupportingRefresh(()=>getCloudbedsInHouseGuestRoster([{...guest,birthDate:'1990-01-01'} as any],'2026-11-03',1))).succeeded).toBe(false);
});
it('keeps concurrent successful and failed supporting executions isolated',async()=>{
 const {captureSupportingRefresh,supportingRefreshFailed}=await import('@/server/supporting-refresh-outcome');
 const [bad,good]=await Promise.all([captureSupportingRefresh(async()=>{await Promise.resolve();supportingRefreshFailed();return'bad';}),captureSupportingRefresh(async()=>{await Promise.resolve();return'good';})]);expect(bad.succeeded).toBe(false);expect(good.succeeded).toBe(true);
});
it('retains failure execution evidence for coalesced profile lookups in another request context',async()=>{
 const {captureSupportingRefresh}=await import('@/server/supporting-refresh-outcome');const {enrichCloudbedsGuestDobs}=await import('@/server/cloudbeds-dob');
 vi.stubGlobal('fetch',vi.fn(async(input:URL)=>{await Promise.resolve();return String(input).includes('/getGuest?')?Response.json({},{status:401}):Response.json({success:true,data:{guestID:'SYNTH-G',birthDate:'1990-11-03'}});}));
 const result=await Promise.all([captureSupportingRefresh(()=>enrichCloudbedsGuestDobs([guest as any])),captureSupportingRefresh(()=>enrichCloudbedsGuestDobs([guest as any]))]);expect(result.map(r=>r.succeeded)).toEqual([false,false]);expect(vi.mocked(fetch).mock.calls).toHaveLength(2);
});
