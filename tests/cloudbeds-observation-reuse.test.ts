import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const property='8335835769864192',params={propertyID:property,guestID:'synthetic-g',includeGuestRequirements:false};
const inputGuest=(birthDate:string|null)=>({guestID:'synthetic-g',reservationID:'synthetic-r',guestName:'Synthetic',birthDate,status:'checked_in',checkIn:'2026-11-01'} as any);
beforeEach(()=>{vi.resetModules();vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-03T18:00:00Z'));vi.stubEnv('CLOUDBEDS_API_KEY','synthetic');vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property)});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs()});
it.each(['input','reservation'] as const)('a later explicit profile removal overrides an older %s positive without renewing its time',async source=>{
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{cloudbedsOperationalRequest,cloudbedsObservationTime}=await import('@/server/cloudbeds-operational-request'),{enrichCloudbedsGuestDobs}=await import('@/server/cloudbeds-dob');
 vi.stubGlobal('fetch',vi.fn(async(u:URL)=>Response.json({success:true,data:u.pathname.endsWith('getGuest')?{guestID:'synthetic-g',birthDate:null}:{reservationID:'synthetic-r',guests:[{guestID:'synthetic-g',birthDate:'1990-11-03'}]}})));
 await settle(withCloudbedsRequestBudget(async()=>{
  const oldAt=new Date().toISOString();
  if(source==='reservation')await cloudbedsOperationalRequest('getReservation',{propertyID:property,reservationID:'synthetic-r',includeGuestRequirements:false});
  await new Promise(r=>setTimeout(r,5000));const profile=await cloudbedsOperationalRequest('getGuest',params),removedAt=cloudbedsObservationTime(profile);
  await new Promise(r=>setTimeout(r,5000));const result=await enrichCloudbedsGuestDobs([inputGuest(source==='input'?'1990-11-03':null)],{directObservedAt:oldAt});
  expect(result.guests[0].birthDate).toBeNull();expect(result.evidence['g:synthetic-g']).toBe('DOB_ABSENT_CONFIRMED');expect(result.observedAt?.['g:synthetic-g']).toBe(removedAt);
  expect(fetch).toHaveBeenCalledTimes(source==='input'?1:2);
 }));
});
it('omission remains unconfirmed and cannot clear or reconfirm an older input DOB',async()=>{
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{cloudbedsOperationalRequest}=await import('@/server/cloudbeds-operational-request'),{enrichCloudbedsGuestDobs}=await import('@/server/cloudbeds-dob');
 vi.stubGlobal('fetch',vi.fn(async(u:URL)=>Response.json({success:true,data:{guestID:u.searchParams.get('guestID'),reservationID:u.searchParams.get('reservationID')}})));
 const oldAt='2026-11-03T17:58:00.000Z';
 await settle(withCloudbedsRequestBudget(async()=>{await cloudbedsOperationalRequest('getGuest',params);const positive=await enrichCloudbedsGuestDobs([inputGuest('1990-11-03')],{directObservedAt:oldAt});expect(positive.guests[0].birthDate).toBe('1990-11-03');expect(positive.observedAt?.['g:synthetic-g']).toBe(oldAt);const missing=await enrichCloudbedsGuestDobs([inputGuest(null)]);expect(missing.evidence['g:synthetic-g']).toBe('UNCONFIRMED');expect(missing.observedAt?.['g:synthetic-g']).toBeUndefined();}));
});
it('a profile removal cannot override a genuinely newer input observation or a different identity',async()=>{
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{cloudbedsOperationalRequest}=await import('@/server/cloudbeds-operational-request'),{enrichCloudbedsGuestDobs}=await import('@/server/cloudbeds-dob');
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:true,data:{guestID:'synthetic-g',birthDate:null}})));
 await settle(withCloudbedsRequestBudget(async()=>{await cloudbedsOperationalRequest('getGuest',params);await new Promise(r=>setTimeout(r,5000));const at=new Date().toISOString(),other={...inputGuest('1991-01-01'),guestID:'another'};const result=await enrichCloudbedsGuestDobs([inputGuest('1990-11-03'),other],{directObservedAt:at});expect(result.guests.map(g=>g.birthDate)).toEqual(['1990-11-03','1991-01-01']);expect(result.observedAt?.['g:synthetic-g']).toBe(at);expect(fetch).toHaveBeenCalledOnce();}));
});
it('retains completed omitted-field lookups across a cold process without confirming absence or renewing the original time',async()=>{
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{enrichCloudbedsGuestDobs}=await import('@/server/cloudbeds-dob');
 vi.stubGlobal('fetch',vi.fn(async(u:URL)=>Response.json({success:true,data:{guestID:u.searchParams.get('guestID'),reservationID:u.searchParams.get('reservationID')}})));
 const first=await settle(withCloudbedsRequestBudget(()=>enrichCloudbedsGuestDobs([inputGuest(null)])));
 expect(first.evidence['g:synthetic-g']).toBe('UNCONFIRMED');expect(first.observedAt).toEqual({});expect(fetch).toHaveBeenCalledTimes(2);
 vi.resetModules();vi.setSystemTime('2026-11-03T18:05:00Z');const cold=await import('@/server/cloudbeds-dob'),budget=await import('@/server/cloudbeds-request');
 const prior={guests:first.guests,evidence:first.evidence,observedAt:first.observedAt,attemptedAt:first.attemptedAt,lookupCompletedAt:first.lookupCompletedAt};
 const second=await settle(budget.withCloudbedsRequestBudget(()=>cold.enrichCloudbedsGuestDobs([inputGuest(null)],{prior})));
 expect(second.evidence).toEqual(first.evidence);expect(second.observedAt).toEqual({});expect(second.lookupCompletedAt).toEqual(first.lookupCompletedAt);expect(fetch).toHaveBeenCalledTimes(2);
 vi.setSystemTime('2026-11-03T18:31:00Z');await settle(budget.withCloudbedsRequestBudget(()=>cold.enrichCloudbedsGuestDobs([inputGuest(null)],{prior})));expect(fetch).toHaveBeenCalledTimes(4);
});
async function settle<T>(p:Promise<T>){let done=false,value:T|undefined,error:unknown;p.then(v=>{value=v;done=true},e=>{error=e;done=true});while(!done)await vi.advanceTimersByTimeAsync(100);if(error)throw error;return value!;}
it('reuses a completed nationality profile for DOB, preserving its observation time within the producer only',async()=>{
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{cloudbedsOperationalRequest,cloudbedsObservationTime}=await import('@/server/cloudbeds-operational-request');
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:true,data:{guestID:'synthetic-g',birthDate:'1990-11-03'}})));
 let firstAt:string|undefined;
 await settle(withCloudbedsRequestBudget(async()=>{const first=await cloudbedsOperationalRequest('getGuest',params,false);firstAt=cloudbedsObservationTime(first);await new Promise(r=>setTimeout(r,5000));const next=await cloudbedsOperationalRequest('getGuest',params,true);expect(next).toBe(first);expect(cloudbedsObservationTime(next)).toBe(firstAt);expect(fetch).toHaveBeenCalledOnce()}));
 await settle(withCloudbedsRequestBudget(()=>cloudbedsOperationalRequest('getGuest',params,true)));expect(fetch).toHaveBeenCalledTimes(2);
});
it('isolates property, credential and exact reservation/guest targeting and never caches financial endpoints',async()=>{
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{cloudbedsOperationalRequest}=await import('@/server/cloudbeds-operational-request');
 vi.stubGlobal('fetch',vi.fn(async(u:URL)=>Response.json({success:true,data:{guestID:u.searchParams.get('guestID'),propertyID:u.searchParams.get('propertyID')}})));
 await settle(withCloudbedsRequestBudget(async()=>{await cloudbedsOperationalRequest('getGuest',params);await cloudbedsOperationalRequest('getGuest',{...params,guestID:'other'});await cloudbedsOperationalRequest('getGuest',{...params,propertyID:'other'});vi.stubEnv('CLOUDBEDS_API_KEY','other-synthetic');await cloudbedsOperationalRequest('getGuest',params);await cloudbedsOperationalRequest('getTransactions',{});await cloudbedsOperationalRequest('getTransactions',{})}));expect(fetch).toHaveBeenCalledTimes(6);
});
it.each([401,429,500,200])('preserves actual %s failures for later DOB consumers without repeated network work',async status=>{
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{cloudbedsOperationalRequest}=await import('@/server/cloudbeds-operational-request'),{captureSupportingRefresh}=await import('@/server/supporting-refresh-outcome');
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:false,code:'UNKNOWN'},{status,headers:{'retry-after':'1'}})));
 const result=await settle(withCloudbedsRequestBudget(async()=>{try{await cloudbedsOperationalRequest('getGuest',params,false)}catch{}return captureSupportingRefresh(async()=>{try{await cloudbedsOperationalRequest('getGuest',params,true)}catch{}})}));
 expect(result.succeeded).toBe(false);expect(result.failures[0]).toMatchObject({httpStatus:status,origin:'CACHED'});expect(fetch).toHaveBeenCalledTimes(status===429?3:1);
});
it('rejects a mismatched response identity instead of reusing another guest observation',async()=>{
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{cloudbedsOperationalRequest}=await import('@/server/cloudbeds-operational-request');vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:true,data:{guestID:'wrong'}})));
 await expect(settle(withCloudbedsRequestBudget(()=>cloudbedsOperationalRequest('getGuest',params,true)))).rejects.toThrow('identity mismatch');
});
it('leaves unadmitted enrichment UNKNOWN without a provider call or renewed confirmation',async()=>{
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{enrichCloudbedsGuestDobs}=await import('@/server/cloudbeds-dob'),{captureSupportingRefresh}=await import('@/server/supporting-refresh-outcome');vi.stubGlobal('fetch',vi.fn());
 const guest={guestID:'synthetic-g',reservationID:'synthetic-r',guestName:'Synthetic',birthDate:null,status:'checked_in',checkIn:'2026-11-01'} as any;
 const result=await settle(withCloudbedsRequestBudget(()=>captureSupportingRefresh(()=>enrichCloudbedsGuestDobs([guest])),{runtimeMs:20000}));expect(result.succeeded).toBe(true);expect(result.value.evidence['g:synthetic-g']).toBe('UNCONFIRMED');expect(result.value.observedAt).toEqual({});expect(result.value.diagnostics.lookupFailures).toBe(0);expect(fetch).not.toHaveBeenCalled();
});
it('lets a fresh explicit withdrawal supersede prior positive DOB cache and retained evidence',async()=>{
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{cloudbedsOperationalRequest}=await import('@/server/cloudbeds-operational-request'),{enrichCloudbedsGuestDobs}=await import('@/server/cloudbeds-dob');let positive=true;
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:true,data:{guestID:'synthetic-g',birthDate:positive?'1990-11-03':null}})));
 const guest={guestID:'synthetic-g',reservationID:null,guestName:'Synthetic',birthDate:null,status:'checked_in',checkIn:'2026-11-01'} as any;
 const first=await settle(withCloudbedsRequestBudget(()=>enrichCloudbedsGuestDobs([guest])));expect(first.guests[0].birthDate).toBe('1990-11-03');positive=false;vi.setSystemTime(new Date('2026-11-03T18:10:01Z'));
 const second=await settle(withCloudbedsRequestBudget(async()=>{await cloudbedsOperationalRequest('getGuest',params);return enrichCloudbedsGuestDobs([guest],{prior:{guests:first.guests,evidence:first.evidence,observedAt:first.observedAt}})}));expect(second.guests[0].birthDate).toBeNull();expect(second.evidence['g:synthetic-g']).toBe('DOB_ABSENT_CONFIRMED');expect(fetch).toHaveBeenCalledTimes(2);
});
it('prioritizes current guests, then previously unprocessed horizon guests across cold intervals without refreshing reused timestamps',async()=>{
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{enrichCloudbedsGuestDobs}=await import('@/server/cloudbeds-dob');const ids:string[]=[];
 vi.stubGlobal('fetch',vi.fn(async(u:URL)=>{ids.push(u.searchParams.get('guestID')!);return Response.json({success:true,data:{guestID:u.searchParams.get('guestID'),birthDate:'1990-01-01'}})}));
 const guests=Array.from({length:20},(_,i)=>({guestID:'g-'+String(i).padStart(2,'0'),reservationID:'r-'+i,guestName:'Synthetic '+i,birthDate:null,status:i===19?'checked_in':'confirmed',checkIn:i===19?'2026-11-01':'2026-11-04'} as any));
 const first=await settle(withCloudbedsRequestBudget(()=>enrichCloudbedsGuestDobs(guests,{date:'2026-11-03'}),{runtimeMs:85000}));expect(ids[0]).toBe('g-19');expect(Object.values(first.evidence)).toContain('UNCONFIRMED');const untouched=guests.filter(g=>first.evidence['g:'+g.guestID]==='UNCONFIRMED').map(g=>g.guestID);
 vi.setSystemTime(new Date('2026-11-03T18:10:01Z'));ids.length=0;vi.resetModules();const cold=await import('@/server/cloudbeds-dob'),budget=await import('@/server/cloudbeds-request');
 const second=await settle(budget.withCloudbedsRequestBudget(()=>cold.enrichCloudbedsGuestDobs(guests,{date:'2026-11-03',prior:{guests:first.guests,evidence:first.evidence,observedAt:first.observedAt}}),{runtimeMs:85000}));expect(untouched).toContain(ids[0]);for(const [key,at]of Object.entries(first.observedAt??{}))expect(second.observedAt?.[key]).toBe(at);
});
