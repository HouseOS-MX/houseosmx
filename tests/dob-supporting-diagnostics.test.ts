import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const privateText='SYNTH-guest-secret SYNTH-reservation-secret SYNTH-api-secret raw-provider-secret';
const guest={reservationID:'SYNTH-reservation-secret',guestID:'SYNTH-guest-secret',guestName:'Synthetic guest',birthDate:null,status:'checked_in',checkIn:'2026-11-01',checkOut:'2026-11-05'};
beforeEach(()=>{vi.resetModules();vi.stubEnv('CLOUDBEDS_API_KEY','SYNTH-api-secret');});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();vi.restoreAllMocks();});
const good=()=>Response.json({success:true,data:{guestID:guest.guestID,birthDate:'1990-01-01',notes:privateText}});
async function modules(){return{...await import('@/server/supporting-refresh-outcome'),...await import('@/server/cloudbeds-dob')};}
function redacted(value:unknown){const text=JSON.stringify(value);for(const word of privateText.split(' '))expect(text).not.toContain(word);}
it.each([401,403])('retains HTTP %s authentication provenance through a successful fallback',async status=>{
 const m=await modules();vi.stubGlobal('fetch',vi.fn(async(input:URL)=>String(input).includes('/getGuest?')?Response.json({message:privateText},{status}):good()));
 const r=await m.captureSupportingRefresh(()=>m.enrichCloudbedsGuestDobs([guest as any]));
 expect(r.succeeded).toBe(false);expect(r.value.guests[0].birthDate).toBe('1990-01-01');expect(r.failures).toEqual([expect.objectContaining({endpoint:'getGuest',httpStatus:status,category:'AUTHENTICATION',origin:'FRESH',attemptCount:1,occurrences:1})]);expect(r.failures[0].durationMs).toBeGreaterThanOrEqual(0);redacted(r.failures);expect(fetch).toHaveBeenCalledTimes(2);
});
it.each([['INVALID_API_KEY','AUTHENTICATION'],['RATE_LIMITED','RATE_LIMITED'],[privateText,'UNKNOWN']])('normalizes HTTP-200 error code %s without retaining it',async(code,category)=>{
 const m=await modules();vi.stubGlobal('fetch',vi.fn(async(input:URL)=>String(input).includes('/getGuest?')?Response.json({success:false,code,message:privateText}):good()));
 const r=await m.captureSupportingRefresh(()=>m.enrichCloudbedsGuestDobs([guest as any]));expect(r.succeeded).toBe(false);expect(r.failures[0]).toMatchObject({httpStatus:200,category});redacted(r.failures);expect(fetch).toHaveBeenCalledTimes(2);
});
it.each([['not-json '+privateText,'PARSE_FAILURE'],['','PARSE_FAILURE']])('keeps malformed/empty HTTP-200 bodies unresolved instead of confirmed absence',async(body,category)=>{
 const m=await modules();vi.stubGlobal('fetch',vi.fn(async()=>new Response(body,{status:200})));
 const r=await m.captureSupportingRefresh(()=>m.enrichCloudbedsGuestDobs([guest as any]));expect(r.succeeded).toBe(false);expect(r.value.evidence['g:'+guest.guestID]).toBe('UNCONFIRMED');expect(r.failures.map(f=>f.category)).toEqual([category,category]);expect(r.failures.every(f=>f.httpStatus===200)).toBe(true);redacted(r.failures);expect(fetch).toHaveBeenCalledTimes(2);
});
it('captures actual abort timeouts without retaining exception text or adding a retry',async()=>{
 vi.useFakeTimers();const m=await modules();vi.stubGlobal('fetch',vi.fn(async(_url:URL,init:RequestInit)=>new Promise<Response>((_resolve,reject)=>init.signal!.addEventListener('abort',()=>reject(new DOMException(privateText,'AbortError')),{once:true}))));
 const work=m.captureSupportingRefresh(()=>m.enrichCloudbedsGuestDobs([guest as any]));await vi.runAllTimersAsync();const r=await work;expect(r.succeeded).toBe(false);expect(r.failures).toHaveLength(2);expect(r.failures.every(f=>f.category==='TIMEOUT'&&f.httpStatus===null)).toBe(true);expect(fetch).toHaveBeenCalledTimes(2);redacted(r.failures);
});
it('captures a network error without retaining its name, message, cause or URL',async()=>{
 const m=await modules();vi.stubGlobal('fetch',vi.fn(async(input:URL)=>{if(String(input).includes('/getGuest?'))throw Object.assign(new Error(privateText),{cause:{url:String(input)}});return good();}));
 const r=await m.captureSupportingRefresh(()=>m.enrichCloudbedsGuestDobs([guest as any]));expect(r.succeeded).toBe(false);expect(r.failures[0]).toMatchObject({category:'NETWORK',httpStatus:null});redacted(r.failures);
});
it('keeps the existing three-attempt roster retry and its recovered-success classification',async()=>{
 const {captureSupportingRefresh}=await import('@/server/supporting-refresh-outcome');const {getCloudbedsInHouseGuestRoster}=await import('@/server/cloudbeds-inhouse-guest-roster');
 let calls=0;vi.stubGlobal('fetch',vi.fn(async()=>++calls<3?Response.json({message:privateText},{status:429}):Response.json({success:true,data:[{reservationID:guest.reservationID,status:'checked_in',numberOfGuests:1,guestList:[{...guest,birthDate:'1990-01-01'}]}]})));
 const r=await captureSupportingRefresh(()=>getCloudbedsInHouseGuestRoster([{...guest,birthDate:'1990-01-01'} as any],'2026-11-03',1));expect(r.succeeded).toBe(true);expect(calls).toBe(3);expect(r.failures.map(f=>[f.category,f.attemptCount])).toEqual([['RATE_LIMITED',1],['RATE_LIMITED',2]]);redacted(r.failures);
});
it.each([429,503])('retains all three failed HTTP %s roster attempts without changing calls or fallback facts',async status=>{
 const {captureSupportingRefresh}=await import('@/server/supporting-refresh-outcome');const {getCloudbedsInHouseGuestRoster}=await import('@/server/cloudbeds-inhouse-guest-roster');
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({message:privateText},{status})));
 const r=await captureSupportingRefresh(()=>getCloudbedsInHouseGuestRoster([{...guest,birthDate:'1990-01-01'} as any],'2026-11-03',1));expect(r.succeeded).toBe(false);expect(fetch).toHaveBeenCalledTimes(3);expect(r.failures.map(f=>f.attemptCount)).toEqual([1,2,3]);expect(r.failures.every(f=>f.httpStatus===status&&f.endpoint==='getReservations')).toBe(true);expect(r.value.guests[0].birthDate).toBe('1990-01-01');redacted(r.failures);
});
it('retains malformed reservation-detail provenance when a higher fallback catches the error',async()=>{
 const {captureSupportingRefresh}=await import('@/server/supporting-refresh-outcome');const {getCloudbedsInHouseGuestRoster}=await import('@/server/cloudbeds-inhouse-guest-roster');
 vi.stubGlobal('fetch',vi.fn(async(input:URL)=>{const endpoint=new URL(input).pathname.split('/').at(-1);return endpoint==='getGuestsByFilter'?Response.json({success:true,data:[{...guest,birthDate:'1990-01-01'}]}):endpoint==='getReservations'?Response.json({success:true,data:[{reservationID:guest.reservationID,status:'checked_in',numberOfGuests:2,guestList:[]}]}):Response.json({success:true,data:privateText});}));
 const r=await captureSupportingRefresh(()=>getCloudbedsInHouseGuestRoster([{...guest,birthDate:'1990-01-01'} as any],'2026-11-03',2));expect(r.succeeded).toBe(false);expect(r.failures).toContainEqual(expect.objectContaining({endpoint:'getReservation',category:'INVALID_RESPONSE',httpStatus:200,attemptCount:1,origin:'FRESH'}));expect(fetch).toHaveBeenCalledTimes(2);redacted(r.failures);
});
it('keeps FRESH, CACHED and COALESCED failure provenance with no extra profile requests',async()=>{
 vi.useFakeTimers({toFake:['Date']});const m=await modules();let release!:()=>void;const waiting=new Promise<void>(resolve=>release=resolve);
 vi.stubGlobal('fetch',vi.fn(async(input:URL)=>{await waiting;return String(input).includes('/getGuest?')?Response.json({message:privateText},{status:401}):good();}));
 const first=m.captureSupportingRefresh(()=>m.enrichCloudbedsGuestDobs([guest as any]));const second=m.captureSupportingRefresh(()=>m.enrichCloudbedsGuestDobs([guest as any]));release();const [a,b]=await Promise.all([first,second]);
 expect(a.failures[0].origin).toBe('FRESH');expect(b.failures[0].origin).toBe('COALESCED');expect(a.succeeded).toBe(false);expect(b.succeeded).toBe(false);expect(fetch).toHaveBeenCalledTimes(2);
 const cached=await m.captureSupportingRefresh(()=>m.enrichCloudbedsGuestDobs([guest as any]));expect(cached.failures[0]).toMatchObject({origin:'CACHED',endpoint:'getGuest',httpStatus:401,attemptCount:1});expect(cached.value).toEqual(a.value);expect(fetch).toHaveBeenCalledTimes(2);
 vi.setSystemTime(new Date(Date.now()+30*60_000+1));const expired=await m.captureSupportingRefresh(()=>m.enrichCloudbedsGuestDobs([guest as any]));expect(expired.failures[0].origin).toBe('FRESH');expect(fetch).toHaveBeenCalledTimes(4);redacted([a.failures,b.failures,cached.failures,expired.failures]);
});
it('preserves a genuine absent DOB and its cached negative without inventing a failure',async()=>{
 const m=await modules();vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:true,data:{guestID:guest.guestID,birthDate:null}})));
 const a=await m.captureSupportingRefresh(()=>m.enrichCloudbedsGuestDobs([guest as any]));const b=await m.captureSupportingRefresh(()=>m.enrichCloudbedsGuestDobs([guest as any]));expect(a.succeeded).toBe(true);expect(b.succeeded).toBe(true);expect(a.failures).toEqual([]);expect(b.failures).toEqual([]);expect(a.value.evidence['g:'+guest.guestID]).toBe('DOB_ABSENT_CONFIRMED');expect(a.value).toEqual(b.value);expect(fetch).toHaveBeenCalledTimes(1);
});
it('retains horizon parsing failure through a rejected promise, without wrapping its error',async()=>{
 const {captureSupportingRefresh,supportingFailureFromError}=await import('@/server/supporting-refresh-outcome');const {getCloudbedsBirthdayHorizon}=await import('@/server/cloudbeds-birthday-horizon');vi.stubGlobal('fetch',vi.fn(async()=>new Response(privateText,{status:200})));
 let caught:unknown;try{await captureSupportingRefresh(()=>getCloudbedsBirthdayHorizon('2026-11-03','2026-11-09'));}catch(error){caught=error;}expect(caught).toBeInstanceOf(SyntaxError);const details=supportingFailureFromError(caught);expect(details?.failures).toContainEqual(expect.objectContaining({endpoint:'getReservations',category:'PARSE_FAILURE',httpStatus:200}));redacted(details);expect(fetch).toHaveBeenCalledTimes(2);
});
it('bounds and redacts corrupted retained metadata and arbitrary provider fields at the log boundary',async()=>{
 const {sanitizeSupportingFailures,SUPPORTING_FAILURE_LIMIT}=await import('@/server/supporting-refresh-outcome');const {emitDobSupportingDiagnostics,withCanonicalSourceRequest}=await import('@/server/canonical-refresh-diagnostics');const logs=vi.spyOn(console,'info').mockImplementation(()=>{});
 const poison={failures:Array.from({length:40},()=>({endpoint:privateText,httpStatus:999,category:privateText,durationMs:Infinity,attemptCount:1000,origin:privateText,occurrences:100_000,query:privateText,responseBody:privateText,error:new Error(privateText)})),truncated:false,raw:privateText};
 const safe=sanitizeSupportingFailures(poison);expect(safe.failures).toHaveLength(SUPPORTING_FAILURE_LIMIT);expect(safe.truncated).toBe(true);expect(safe.failures[0]).toEqual({endpoint:'UNKNOWN',httpStatus:null,category:'NOT_RETAINED',durationMs:null,attemptCount:3,origin:'FRESH',occurrences:10_000});
 const response=await withCanonicalSourceRequest(async()=>{emitDobSupportingDiagnostics(5979070,'2026-11-03T15:52:33.265Z',false,poison);return new Response(null);});const event=JSON.parse(String(logs.mock.calls[0][0]));expect(event.requestId).toBe(response.headers.get('x-houseos-source-request-id'));expect(event).toMatchObject({event:'canonical_supporting_refresh',interval:5979070,ok:false,domain:'dob-birthday'});expect(JSON.stringify(event).length).toBeLessThan(5000);redacted(event);
 logs.mockImplementation(()=>{throw new Error(privateText);});expect(()=>emitDobSupportingDiagnostics(5979070,'2026-11-03T15:52:33.265Z',false,safe)).not.toThrow();
});
it('aggregates bounded duplicate diagnostics and isolates independent executions without changing outcomes',async()=>{
 const m=await modules();const [bad,goodResult]=await Promise.all([m.captureSupportingRefresh(async()=>{for(let n=0;n<50;n++){const d=m.supportingRequestDiagnostic('getGuest');d.response(401);d.failure();}m.supportingRefreshFailed();return'bad';}),m.captureSupportingRefresh(async()=>{await Promise.resolve();return'good';})]);expect(bad.succeeded).toBe(false);expect(bad.failures).toHaveLength(1);expect(bad.failures[0].occurrences).toBe(50);expect(goodResult.succeeded).toBe(true);expect(goodResult.failures).toEqual([]);
});
it('records missing configuration with zero HTTP attempts and no credential details',async()=>{
 const m=await modules();vi.stubEnv('CLOUDBEDS_API_KEY','');vi.stubGlobal('fetch',vi.fn());const r=await m.captureSupportingRefresh(()=>m.enrichCloudbedsGuestDobs([guest as any]));expect(r.succeeded).toBe(false);expect(r.failures.every(f=>f.category==='CONFIGURATION'&&f.httpStatus===null&&f.attemptCount===0)).toBe(true);expect(fetch).not.toHaveBeenCalled();redacted(r.failures);
});

