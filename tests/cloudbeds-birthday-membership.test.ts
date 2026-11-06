import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import type {GuestSignal} from '@/server/cloudbeds-guest-intelligence';
const property='8335835769864192',date='2026-11-06',now=Date.parse(date+'T19:00:00Z');
const guest=(id='target')=>({reservationID:'R',guestID:id,guestName:'Synthetic '+id,birthDate:'1990-11-06',checkIn:'2026-11-04',checkOut:'2026-11-10',status:'checked_in'}) as GuestSignal;
const row=(id='target')=>({guestID:id,guestStatus:'in_house'});
const detail=()=>({success:true,data:{propertyID:property,reservationID:'R',status:'checked_in',startDate:'2026-11-04',endDate:'2026-11-10',guestList:[row(),row('second')]}});
beforeEach(()=>{vi.resetModules();vi.useFakeTimers();vi.setSystemTime(now);vi.stubEnv('CLOUDBEDS_API_KEY','synthetic-only');vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);vi.stubGlobal('fetch',vi.fn(async()=>Response.json(detail())));});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();});
async function settle<T>(p:Promise<T>){let done=false,value:T|undefined,error:unknown;p.then(v=>{value=v;done=true},e=>{error=e;done=true});for(let n=0;n<1000&&!done;n++)await vi.advanceTimersByTimeAsync(250);if(error)throw error;if(!done)throw Error('Fixture budget exceeded');return value!;}
async function run(guests=[guest()],options:any={},before?:()=>Promise<void>){const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{confirmBirthdayMembership}=await import('@/server/cloudbeds-birthday-membership');return settle(withCloudbedsRequestBudget(async()=>{await before?.();return confirmBirthdayMembership(guests,date,Object.fromEntries(guests.map(g=>['g:'+g.guestID,'DOB_PRESENT'])),[])},options));}
it('deduplicates multiple birthday candidates and concurrent consumers within one reservation and producer',async()=>{
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{confirmBirthdayMembership}=await import('@/server/cloudbeds-birthday-membership');
 const g=[guest(),guest('second'),guest()],e={'g:target':'DOB_PRESENT','g:second':'DOB_PRESENT'} as const;
 const results=await settle(withCloudbedsRequestBudget(()=>Promise.all([confirmBirthdayMembership(g,date,e,[]),confirmBirthdayMembership(g,date,e,[])])));
 expect(fetch).toHaveBeenCalledTimes(1);for(const r of results){expect(new Set(r.verified).size).toBe(2);expect(r.unresolved).toEqual([]);}
});
it('reuses an existing detail observation with its original timestamp',async()=>{
 const {cloudbedsOperationalRequest,cloudbedsObservationTime}=await import('@/server/cloudbeds-operational-request');let at:string|undefined;
 const r=await run(undefined,{},async()=>{const payload=await cloudbedsOperationalRequest('getReservation',{propertyID:property,reservationID:'R',includeGuestRequirements:false},true);at=cloudbedsObservationTime(payload);vi.setSystemTime(now+300000)});
 expect(fetch).toHaveBeenCalledTimes(1);expect(Object.values(r.observedAt)).toEqual([at]);expect(r.guests[0].status).toBe('in_house');
});
it.each([600001,-1])('does not activate an expired/future observation after %i ms',async elapsed=>{
 const {cloudbedsOperationalRequest}=await import('@/server/cloudbeds-operational-request');const r=await run(undefined,{},async()=>{await cloudbedsOperationalRequest('getReservation',{propertyID:property,reservationID:'R',includeGuestRequirements:false},true);vi.setSystemTime(now+elapsed)});expect(r.verified).toEqual([]);expect(r.unresolved).toHaveLength(1);expect(fetch).toHaveBeenCalledTimes(1);
});
it('does not create a request outside the scheduled producer',async()=>{
 const {confirmBirthdayMembership}=await import('@/server/cloudbeds-birthday-membership');const r=await confirmBirthdayMembership([guest()],date,{'g:target':'DOB_PRESENT'},[]);expect(fetch).not.toHaveBeenCalled();expect(r.unresolved).toHaveLength(1);
});
it.each([{runtimeMs:25000},{maxAttempts:1}])('keeps deferred evidence unknown within budget %j',async options=>{
 const before=options.maxAttempts?async()=>{const {cloudbedsOperationalRequest}=await import('@/server/cloudbeds-operational-request');await cloudbedsOperationalRequest('getGuest',{propertyID:property,guestID:'target',includeGuestRequirements:false},true)}:undefined;
 const r=await run(undefined,options,before);expect(r.unresolved).toHaveLength(1);expect(r.verified).toEqual([]);expect(fetch).toHaveBeenCalledTimes(options.maxAttempts?1:0);
});
it.each(['guest-alias','dictionary-key','child-reservation','parent-alias','property-alias','duplicate-status','unknown-parent','missing-parent'])('rejects ambiguous identity/status %s without a positive',async change=>{
 const value:any=detail(),d=value.data;
 if(change==='guest-alias')d.guestList[0].guestId='different';if(change==='dictionary-key')d.guestList={different:row()};if(change==='child-reservation')d.guestList[0].reservationID='other';if(change==='parent-alias')d.reservationId='other';if(change==='property-alias')d.propertyId='other';if(change==='duplicate-status')d.guestList.push({...row(),guestStatus:'checked_out'});if(change==='unknown-parent')d.status='unknown';if(change==='missing-parent')delete d.reservationID;
 vi.mocked(fetch).mockResolvedValue(Response.json(value));const r=await run();expect(r.verified).toEqual([]);expect(r.unresolved).toHaveLength(1);expect(fetch).toHaveBeenCalledTimes(1);
});
it.each([401,403,429,503])('keeps HTTP %i unavailable and within the existing request budget',async code=>{
 vi.mocked(fetch).mockImplementation(async()=>Response.json({success:false},{status:code,headers:code===429?{'retry-after':'300'}:{}}));const r=await run();expect(r.unresolved).toHaveLength(1);expect(r.verified).toEqual([]);expect(fetch).toHaveBeenCalledTimes(1);
});
it('does not replay a rejected detail for later consumers in the same producer',async()=>{
 vi.mocked(fetch).mockRejectedValue(Error('Synthetic transport failure'));const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request'),{confirmBirthdayMembership}=await import('@/server/cloudbeds-birthday-membership');const r=await settle(withCloudbedsRequestBudget(async()=>{await confirmBirthdayMembership([guest()],date,{'g:target':'DOB_PRESENT'},[]);return confirmBirthdayMembership([guest('second')],date,{'g:second':'DOB_PRESENT'},[])}));expect(fetch).toHaveBeenCalledTimes(1);expect(r.unresolved).toHaveLength(1);
});
it('never reads a DOB from detail or revives an explicit profile removal',async()=>{
 const g=guest(),{confirmBirthdayMembership}=await import('@/server/cloudbeds-birthday-membership');const r=await confirmBirthdayMembership([g],date,{'g:target':'DOB_ABSENT_CONFIRMED'},[]);expect(fetch).not.toHaveBeenCalled();expect(r.verified).toEqual([]);
});
