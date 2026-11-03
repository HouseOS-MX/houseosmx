import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';

beforeEach(()=>{vi.resetModules();vi.stubEnv('CLOUDBEDS_API_KEY','synthetic-secret');});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});

describe('bounded current roster source evidence',()=>{
 it('preserves primary/companion identities and keyed guest IDs without altering their source fields',async()=>{
  const {rosterSourceIdentities,reservationGuestSignals}=await import('@/server/cloudbeds-inhouse-guest-roster');
  const reservation={reservationID:'synthetic-reservation',status:'checked_in',adults:2,guestList:{'synthetic-primary':{guestFirstName:'Synthetic',guestLastName:'Primary'},'synthetic-companion':{guestFirstName:'Synthetic',guestLastName:'Companion',guestStatus:'checked_in'}}};
  expect(rosterSourceIdentities({data:{reservation}})).toMatchObject([{mapKey:'synthetic-primary',guestID:null,guestName:'Synthetic Primary'},{mapKey:'synthetic-companion',guestID:null,guestName:'Synthetic Companion',status:'checked_in'}]);
  // Explicit dictionary guest IDs now feed the shared reservation roster.
  expect(reservationGuestSignals(reservation).map(guest=>guest.guestID)).toEqual(['synthetic-primary','synthetic-companion']);
 });
 it('never exposes source DOB, contact, notes, document, or credential values',async()=>{
  const {rosterSourceIdentities}=await import('@/server/cloudbeds-inhouse-guest-roster');
  const result=rosterSourceIdentities({data:{guestID:'synthetic-id',guestFirstName:'Synthetic',birthDate:'private-dob',email:'private-email',passport:'private-document',notes:'private-note',apiKey:'private-secret',customFields:{guestName:'private-custom'}}});
  const output=JSON.stringify(result);
  for(const value of ['private-dob','private-email','private-document','private-note','private-secret','private-custom'])expect(output).not.toContain(value);
  expect(result).toMatchObject([{guestID:'synthetic-id',guestName:'Synthetic'}]);
 });
 it('compares all three actual source reads only for the bounded current gaps',async()=>{
  const fetch=vi.fn(async(input:URL,options:RequestInit)=>{
   const url=new URL(String(input));expect(options.method??'GET').toBe('GET');
   if(url.pathname.endsWith('getGuestsByFilter')){expect(url.searchParams.get('reservationID')).toBe('synthetic-reservation');return Response.json({success:true,data:[{guestID:'synthetic-primary',guestName:'Synthetic Primary',reservationID:'synthetic-reservation'},{guestID:'unrelated',guestName:'Other synthetic',reservationID:'unrelated'}]});}
   if(url.pathname.endsWith('getReservations')){expect(url.searchParams.get('includeGuestsDetails')).toBe('true');return Response.json({success:true,data:[{reservationID:'synthetic-reservation',status:'checked_in',adults:2,children:0,guestList:{'synthetic-primary':{guestName:'Synthetic Primary'}}}]});}
   expect(url.pathname.endsWith('getReservation')).toBe(true);expect(url.searchParams.get('reservationID')).toBe('synthetic-reservation');
   return Response.json({success:true,data:{reservationID:'synthetic-reservation',status:'checked_in',guestList:{'synthetic-primary':{guestName:'Synthetic Primary'},'synthetic-companion':{guestName:'Synthetic Companion',guestID:'synthetic-companion'}}}});
  });vi.stubGlobal('fetch',fetch);
  const {getCloudbedsCurrentRosterAudit}=await import('@/server/cloudbeds-inhouse-guest-roster');
  const result=await getCloudbedsCurrentRosterAudit([{reservationID:'synthetic-reservation',pmsGuests:2,identifiedGuests:1}]);
  expect(fetch).toHaveBeenCalledTimes(3);expect(result.reservations).toHaveLength(1);
  expect(result.reservations[0].getGuestsByFilter.identities).toMatchObject([{guestID:'synthetic-primary'}]);
  expect(result.reservations[0].getReservation.identities.at(-1)).toMatchObject({guestID:'synthetic-companion',mapKey:'synthetic-companion'});
  expect(JSON.stringify(result)).not.toContain('unrelated');expect(JSON.stringify(result)).not.toContain('synthetic-secret');
  expect(result.guarantees).toMatchObject({houseOsWrites:false,providerWrites:false,rosterBehaviorChanged:false});
 });
 it('reads the full unpaginated filter and every reservation page while preserving duplicate source evidence',async()=>{
  const fetch=vi.fn(async(input:URL)=>{const url=new URL(String(input)),page=Number(url.searchParams.get('pageNumber'));if(url.pathname.endsWith('getReservation'))return Response.json({success:true,data:{reservationID:'synthetic-reservation'}});const first=Array.from({length:100},()=>({guestID:'duplicate',guestName:'Synthetic',reservationID:'synthetic-reservation'})),last={guestID:'last-page',guestName:'Synthetic Companion',reservationID:'synthetic-reservation'};if(url.pathname.endsWith('getGuestsByFilter')){expect(url.searchParams.has('pageNumber')).toBe(false);expect(url.searchParams.has('pageSize')).toBe(false);return Response.json({success:true,data:[...first,last]});}return Response.json({success:true,data:page===1?first:[last]});});vi.stubGlobal('fetch',fetch);
  const {getCloudbedsCurrentRosterAudit}=await import('@/server/cloudbeds-inhouse-guest-roster');
  const result=await getCloudbedsCurrentRosterAudit([{reservationID:'synthetic-reservation',pmsGuests:2,identifiedGuests:1}]);
  expect(result.pagination.getGuestsByFilter).toMatchObject([{pageNumber:1,rows:101}]);
  expect(result.pagination.getReservations).toMatchObject([{pageNumber:1,rows:100},{pageNumber:2,rows:1}]);
  expect(result.reservations[0].getGuestsByFilter.identities).toHaveLength(101);
  expect(result.reservations[0].getGuestsByFilter.identities.at(-1)).toMatchObject({guestID:'last-page'});
 });
 it('rejects unbounded, repeated, and non-gap targets before reading the provider',async()=>{
  const fetch=vi.fn();vi.stubGlobal('fetch',fetch);const {getCloudbedsCurrentRosterAudit}=await import('@/server/cloudbeds-inhouse-guest-roster');
  const gap={reservationID:'synthetic',pmsGuests:2,identifiedGuests:1};
  await expect(getCloudbedsCurrentRosterAudit(Array.from({length:6},(_,i)=>({...gap,reservationID:String(i)})))).rejects.toThrow('at most five');
  await expect(getCloudbedsCurrentRosterAudit([gap,gap])).rejects.toThrow();
  await expect(getCloudbedsCurrentRosterAudit([{...gap,identifiedGuests:2}])).rejects.toThrow();expect(fetch).not.toHaveBeenCalled();
 });
 it('reports a failed detail lookup as unavailable without fabricating identities',async()=>{
  vi.stubGlobal('fetch',vi.fn(async(input:URL)=>new URL(String(input)).pathname.endsWith('getReservation')?Response.json({success:false,message:'private-upstream-error'}):Response.json({success:true,data:[]})));
  const {getCloudbedsCurrentRosterAudit}=await import('@/server/cloudbeds-inhouse-guest-roster');const result=await getCloudbedsCurrentRosterAudit([{reservationID:'synthetic',pmsGuests:1,identifiedGuests:0}]);
  expect(result.reservations[0].getReservation).toMatchObject({status:'UNAVAILABLE',identities:[]});expect(JSON.stringify(result)).not.toContain('private-upstream-error');
 });
 it('shows the same stable source guest on another membership without deduplicating the evidence',async()=>{
  vi.stubGlobal('fetch',vi.fn(async(input:URL)=>{const url=new URL(String(input));if(url.pathname.endsWith('getGuestsByFilter'))return Response.json({data:[{guestID:'shared-profile',guestName:'Synthetic',reservationID:'other-current-reservation'}]});if(url.pathname.endsWith('getReservation'))return Response.json({data:{reservationID:'gap',guestList:{'shared-profile':{guestID:'shared-profile',guestName:'Synthetic'}}}});return Response.json({data:[{reservationID:'gap',status:'checked_in',adults:1,guestList:{'shared-profile':{guestID:'shared-profile',guestName:'Synthetic'}}}]});}));
  const {getCloudbedsCurrentRosterAudit}=await import('@/server/cloudbeds-inhouse-guest-roster');const result=await getCloudbedsCurrentRosterAudit([{reservationID:'gap',pmsGuests:1,identifiedGuests:0}]);
  expect(result.reservations[0].getGuestsByFilter.identities).toEqual([]);
  expect(result.reservations[0].getGuestsByFilter.sameGuestOtherMemberships).toMatchObject([{guestID:'shared-profile',reservationID:'other-current-reservation'}]);
 });
 it('fails on source-declared failure and incomplete pagination',async()=>{
  const {getCloudbedsCurrentRosterAudit}=await import('@/server/cloudbeds-inhouse-guest-roster');
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:false,message:'private-error'})));
  await expect(getCloudbedsCurrentRosterAudit([])).rejects.toThrow('source failure');
  vi.stubGlobal('fetch',vi.fn(async(input:URL)=>Response.json({success:true,data:new URL(String(input)).pathname.endsWith('getReservations')?Array.from({length:100},()=>({guestID:'synthetic',guestName:'Synthetic'})):[]})));
  await expect(getCloudbedsCurrentRosterAudit([])).rejects.toThrow('pagination did not complete');
 });
});
