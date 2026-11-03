import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const property='8335835769864192',params={propertyID:property,guestID:'synthetic-g',includeGuestRequirements:false};
beforeEach(()=>{vi.resetModules();vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-03T18:00:00Z'));vi.stubEnv('CLOUDBEDS_API_KEY','synthetic');vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property)});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs()});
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
