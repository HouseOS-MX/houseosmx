import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {captureMembership,observeMembership,membershipReservationRef} from '@/server/membership-evidence';
const propertyID='8335835769864192',at='2026-11-04T04:31:36.262Z',selection=new Set([membershipReservationRef('synthetic-r')]);
const reservation=()=>({reservationID:'synthetic-r',status:'checked_in',startDate:'2026-11-01',endDate:'2026-11-05',numberOfGuests:2,guestList:{'synthetic-a':{guestName:'PRIVATE NAME',birthDate:'1990-04-05',email:'private@example.invalid',notes:'PRIVATE NOTE'},'synthetic-b':{guestID:'synthetic-b',guestStatus:'checked_out',guestCheckOut:'2026-11-03',status:null,checkIn:''}}});
beforeEach(()=>{vi.stubEnv('CLOUDBEDS_API_KEY','fixture-secret');vi.stubEnv('CLOUDBEDS_PROPERTY_ID',propertyID);vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(at);});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();});
it('captures source fields separately from inheritance without mutating the payload',async()=>{
 const payload={success:true,total:1,data:[reservation()]},before=structuredClone(payload);
 const r=await captureMembership(async()=>{observeMembership('getReservations',{propertyID,pageNumber:1,pageSize:100,datesQueryMode:'rooms'},payload,at,'PMS');return payload;},selection);
 expect(r.value).toBe(payload);expect(payload).toEqual(before);
 const page=r.evidence.pages[0] as any,rows=page.selected[0].guestList.entries;
 expect(page.observedAt).toBe(at);expect(page.datesQueryMode).toBe('rooms');expect(rows[0].fields.status.presence).toBe('MISSING');expect(rows[1].fields.status.presence).toBe('NULL');expect(rows[1].fields.checkIn.presence).toBe('EMPTY');expect(rows[1].fields.guestStatus.value).toBe('checked_out');
 expect(rows[1].keyRef).toBe(rows[1].guestRef);
 for(const forbidden of ['PRIVATE','1990-04-05','private@example.invalid','fixture-secret','synthetic-a','synthetic-b','synthetic-r','https://'])expect(JSON.stringify(r.evidence)).not.toContain(forbidden);
});
it('retains duplicate page copies and fallback missing fields without merging or inferring',async()=>{
 const r=await captureMembership(async()=>{
  for(const pageNumber of [1,2])observeMembership('getReservations',{propertyID,pageNumber},{data:[reservation()],total:100,hasMore:pageNumber===1},at,'OPERATIONAL');
  observeMembership('getReservation',{propertyID,reservationID:'synthetic-r'},{data:{guestList:[]}},at,'OPERATIONAL');
 },selection);
 const pages=r.evidence.pages as any[];expect(pages).toHaveLength(3);expect(pages[0].selected[0].reservationRef).toBe(pages[2].selected[0].reservationRef);expect(pages[2].selected[0].fields.status.presence).toBe('MISSING');expect(pages[2].selected[0].guestList).toMatchObject({shape:'ARRAY',length:0});
});
it('bounds capture and excludes other properties, endpoints, unknown text and non-target records',async()=>{
 const r=await captureMembership(async()=>{for(let i=0;i<65;i++)observeMembership('getReservations',{propertyID},{data:[reservation(),{reservationID:'other',guestName:'PRIVATE'}]},at,'PMS');observeMembership('getGuest',{propertyID},{data:reservation()},at,'PMS');observeMembership('getReservations',{propertyID:'wrong'},{data:[reservation()]},at,'PMS');},selection);
 expect(r.evidence.pages).toHaveLength(60);expect(r.evidence.truncated).toBe(true);expect((r.evidence.pages[0] as any).selected).toHaveLength(1);
 const invalid=await captureMembership(async()=>observeMembership('getReservations',{propertyID},{data:[{...reservation(),status:'PRIVATE message',endDate:'https://secret.invalid'}]},at,'PMS'),selection);
 expect(JSON.stringify(invalid.evidence)).not.toMatch(/PRIVATE|https:/);
});
it('makes no additional requests and preserves actual roster decisions and original observation timestamps',async()=>{
 const {getCloudbedsReservationRoster}=await import('@/server/cloudbeds-reservation-roster');
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request');
 const calls:any[]=[];vi.stubGlobal('fetch',vi.fn(async(u:URL,init:RequestInit)=>{calls.push({url:String(u),headers:init.headers});return Response.json({success:true,data:u.pathname.endsWith('getReservation')?reservation():[reservation()]});}));
 const plain=await withCloudbedsRequestBudget(()=>getCloudbedsReservationRoster());const first=structuredClone(calls);calls.length=0;
 const captured=await captureMembership(()=>withCloudbedsRequestBudget(()=>getCloudbedsReservationRoster()),selection);
 expect(captured.value).toEqual(plain);expect(calls).toEqual(first);expect(captured.evidence.pages.length).toBeGreaterThan(0);expect(captured.value.observedAt).toBe(at);
});
it('preserves thrown failures and isolates simultaneous capture contexts',async()=>{
 const error=new Error('fixture failure');await expect(captureMembership(async()=>{throw error})).rejects.toBe(error);
 const work=async(selected:ReadonlySet<string>)=>captureMembership(async()=>{await Promise.resolve();observeMembership('getReservations',{propertyID},{data:[reservation()]},at,'PMS');},selected);
 const [a,b]=await Promise.all([work(selection),work(new Set())]);expect((a.evidence.pages[0] as any).selected).toHaveLength(1);expect((b.evidence.pages[0] as any).selected).toHaveLength(0);
});

