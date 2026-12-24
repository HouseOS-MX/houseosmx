import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {projectCurrentDobCoverage} from '@/server/cloudbeds-dob-coverage';
import {dobGuest,dobSnapshot,dobToday} from './fixtures/dob-population';
const mock=vi.hoisted(()=>({user:true,allowed:true,projection:vi.fn(),actors:vi.fn(),tracking:vi.fn(),requirement:vi.fn(),events:vi.fn(),history:vi.fn(),nationality:vi.fn(),refresh:vi.fn(),ensure:vi.fn(),sync:vi.fn(),write:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'isolated-session'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:async()=>mock.user?{id:'isolated-owner'}:null}));
vi.mock('@/server/access-control',()=>({userHasPermissionResolved:async()=>mock.allowed,permissionDenied:()=>Response.json({ok:false,error:'Denied'},{status:403})}));
vi.mock('@/server/cloudbeds-dob-coverage',async original=>({...await original<typeof import('@/server/cloudbeds-dob-coverage')>(),readCurrentDobCoverage:()=>mock.projection()}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsGuests:mock.history,getCanonicalCloudbedsNationalities:mock.nationality,getCanonicalCloudbedsToday:mock.refresh}));
vi.mock('@/server/cloudbeds-checkin-audit',()=>({getCloudbedsCheckInActors:mock.actors,readCloudbedsCheckInTracking:mock.tracking,ensureCloudbedsCheckInTracking:mock.ensure}));
vi.mock('@/server/dob-three-s',()=>({syncDobThreeSIfActivated:mock.sync}));
vi.mock('@/server/binding-store',()=>({getRequirementByKey:mock.requirement,listOperationalEvents:mock.events,upsertRequirement:mock.write,appendOperationalEvent:mock.write}));
import {GET} from '@/app/api/integrations/cloudbeds/dob-missing/route';
const date='2026-11-02',stamp='2026-11-02T14:00:00Z';
const request=(query='',signal?:AbortSignal)=>new Request('http://localhost/api/integrations/cloudbeds/dob-missing'+query,{signal});
const projection=()=>{
 const guests=[dobGuest('known','1990-01-01',{checkIn:date}),dobGuest('missing',null,{checkIn:date}),dobGuest('departed',null,{checkIn:date,status:'checked_out'})];
 return projectCurrentDobCoverage(dobToday(guests,1,stamp,date),dobSnapshot(guests,{complete:false,stamp,serviceDate:date}));
};
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date(stamp));vi.clearAllMocks();mock.user=true;mock.allowed=true;mock.projection.mockResolvedValue(projection());mock.actors.mockResolvedValue({'r-missing':{reservationID:'r-missing',checkedInAt:null,actorID:null,actorType:null,actorName:null,attribution:'HISTORY_NOT_CAPTURED'}});mock.tracking.mockResolvedValue({status:'ACTIVE'});mock.requirement.mockResolvedValue(null);mock.events.mockResolvedValue([]);for(const fn of [mock.history,mock.nationality,mock.refresh,mock.ensure,mock.sync,mock.write])fn.mockImplementation(()=>{throw Error('Forbidden dependency in a read-only detail request')})});
afterEach(()=>vi.useRealTimers());

describe('provider-independent, read-only DOB details',()=>{
 it('exposes saved shared party size even when every profile is identified and no unresolved row exists',async()=>{
  const rows=[dobGuest('a',null,{reservationID:'SYN-SHARED',checkIn:date}),dobGuest('b',null,{reservationID:'SYN-SHARED',checkIn:date})];
  mock.projection.mockResolvedValue(projectCurrentDobCoverage(dobToday(rows,0,stamp,date),dobSnapshot(rows,{stamp,serviceDate:date})));
  const response=await GET(request()),body=await response.json();expect(response.status).toBe(200);
  expect(body.unresolvedReservations.reservations).toEqual([]);expect(body.missingGuests).toHaveLength(2);
  for(const row of body.missingGuests)expect(row.reservationContext).toMatchObject({type:'SHARED',expectedGuests:2,matchedGuests:2,unresolvedGuests:0});
  for(const fn of [mock.history,mock.nationality,mock.refresh,mock.ensure,mock.sync,mock.write])expect(fn).not.toHaveBeenCalled();
 });
 it('returns current canonical named gaps without invoking history, nationality, refresh, setup or governance writes',async()=>{
  const response=await GET(request()),body=await response.json();
  expect(response.status).toBe(200);expect(body).toMatchObject({propertyId:'8335835769864192',date,identifiedMissingCount:1,unattributedMissingCount:1,attributionStatus:'PENDING',tracking:{status:'NOT_CHECKED'},governedRequirement:null,coverage:{expectedGuests:3,dobKnown:1,dobUnknown:2,dobIdentifiedMissing:1,dobUnresolved:1}});
  expect(body.missingGuests.map((g:{guestID:string})=>g.guestID)).toEqual(['missing']);expect(body.missingGuests[0].checkInAudit.attribution).toBe('UNAVAILABLE');
  expect(body.missingGuests[0].reservationContext).toMatchObject({type:'SINGLE',expectedGuests:1,matchedGuests:1,unresolvedGuests:0});
  for(const fn of [mock.history,mock.nationality,mock.refresh,mock.ensure,mock.sync,mock.write,mock.actors,mock.tracking,mock.requirement])expect(fn).not.toHaveBeenCalled();
 });
 it('does not wait even when unrelated providers never settle',async()=>{
  for(const fn of [mock.history,mock.nationality,mock.refresh])fn.mockImplementation(()=>new Promise(()=>{}));
  expect((await GET(request())).status).toBe(200);expect(mock.history).not.toHaveBeenCalled();expect(mock.nationality).not.toHaveBeenCalled();
 });
 it('preserves source timestamps instead of confirming them at response arrival',async()=>{
  vi.setSystemTime(new Date('2026-11-02T14:02:00Z'));const body=await(await GET(request())).json();expect(body.asOf).toBe('2026-11-02T14:02:00.000Z');expect(body.coverage.dobCoverage.populationAsOf).toBe(stamp);expect(body.coverage.dobCoverage.dobEvidenceAsOf).toBe(stamp);
 });
 it.each(['UNAVAILABLE','PARTIAL'])('does not turn %s population into an empty complete list',async status=>{
  const p=projection();p.coverage.dobCoverageStatus=status as 'UNAVAILABLE'|'PARTIAL';mock.projection.mockResolvedValue(p);
  const response=await GET(request()),body=await response.json();expect(response.status).toBe(502);expect(body.ok).toBe(false);expect(body.missingGuests).toBeUndefined();
 });
 it('rejects expired population while preserving the existing ten-minute boundary',async()=>{
  vi.setSystemTime(new Date(Date.parse(stamp)+600001));const response=await GET(request());expect(response.status).toBe(502);expect((await response.json()).error).toContain('expired');
 });
 it('retains Unknown positions and the same confirmed source when profiles are incomplete',async()=>{
  const p=projection();p.coverage.sourceStatus='UNAVAILABLE';mock.projection.mockResolvedValue(p);
  const body=await(await GET(request())).json();expect(body.coverage).toMatchObject({expectedGuests:3,profileMissing:1,populationComplete:false,dobUnknown:2,dobUnresolved:1,sourceStatus:'UNAVAILABLE'});expect(body.missingGuests).toHaveLength(1);
 });
 it('allows an authoritative empty house without confusing it with source absence',async()=>{
  mock.projection.mockResolvedValue(projectCurrentDobCoverage(dobToday([],0,stamp,date),dobSnapshot([],{stamp,serviceDate:date})));
  const response=await GET(request()),body=await response.json();expect(response.status).toBe(200);expect(body.coverage).toMatchObject({expectedGuests:0,dobKnown:0,dobUnknown:0,dobUnresolved:0,populationComplete:true});expect(body.missingGuests).toEqual([]);
 });
 it('bounds canonical storage failure and allows a later explicit retry',async()=>{
  mock.projection.mockImplementationOnce(()=>new Promise(()=>{}));const response=GET(request());
  await vi.advanceTimersByTimeAsync(12001);expect((await response).status).toBe(502);expect((await(await GET(request())).json()).ok).toBe(true);
 });
 it('cancels an obsolete request without completing a provider or governance action',async()=>{
  mock.projection.mockImplementationOnce(()=>new Promise(()=>{}));const controller=new AbortController(),response=GET(request('',controller.signal));
  await vi.advanceTimersByTimeAsync(0);controller.abort();expect((await response).status).toBe(499);expect(mock.write).not.toHaveBeenCalled();
 });
 it.each(['?date=2026-11-01','?date=2026-11-03','?view=other'])('rejects an invalid date/view boundary %s before reading canonical guests',async query=>{
  expect((await GET(request(query))).status).toBe(400);expect(mock.projection).not.toHaveBeenCalled();
 });
 it.each(['list','attribution'])('denies %s when the resolved user/property permission is absent',async view=>{
  mock.allowed=false;expect((await GET(request(view==='list'?'':'?view=attribution'))).status).toBe(403);expect(mock.projection).not.toHaveBeenCalled();expect(mock.actors).not.toHaveBeenCalled();
 });
 it('denies signed-out access before retrieving any identity',async()=>{
  mock.user=false;expect((await GET(request())).status).toBe(401);expect(mock.projection).not.toHaveBeenCalled();
 });
 it('reads existing attribution and configured tracking only in the optional view',async()=>{
  const response=await GET(request('?view=attribution&date='+date)),body=await response.json();expect(response.status).toBe(200);expect(body.tracking.status).toBe('ACTIVE');expect(body.actors['r-missing'].attribution).toBe('HISTORY_NOT_CAPTURED');expect(mock.actors.mock.calls[0][0]).toEqual(['r-missing']);expect(mock.actors.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);expect(mock.ensure).not.toHaveBeenCalled();expect(mock.sync).not.toHaveBeenCalled();expect(mock.write).not.toHaveBeenCalled();
 });
 it('bounds unavailable optional providers while keeping a successful canonical list',async()=>{
  mock.actors.mockImplementation(()=>new Promise(()=>{}));mock.tracking.mockImplementation(()=>new Promise(()=>{}));
  const main=await GET(request());expect(main.status).toBe(200);
  const extra=GET(request('?view=attribution'));await vi.advanceTimersByTimeAsync(4001);
  const response=await extra,body=await response.json();expect(response.status).toBe(200);expect(body).toMatchObject({attributionStatus:'UNAVAILABLE',tracking:{status:'UNAVAILABLE'}});expect(body.actors).toEqual({});expect(mock.actors.mock.calls[0][1].signal.aborted).toBe(true);expect(mock.write).not.toHaveBeenCalled();
 });
 it('shows only an existing, property-matching governance receipt without re-evaluation or persistence',async()=>{
  mock.requirement.mockResolvedValue({id:'existing-requirement',propertyId:'8335835769864192',status:'OPEN',updatedAt:stamp});
  mock.events.mockResolvedValue([{propertyId:'8335835769864192',eventType:'STANDARD_AUDIT_RECORDED',occurredAt:stamp,payload:{standardVersion:1,result:'NON_COMPLIANT',failedPopulation:2,unknownPopulation:1}}]);
  const body=await(await GET(request('?view=attribution'))).json();expect(body.governedRequirement).toMatchObject({id:'existing-requirement',status:'OPEN',auditResult:'NON_COMPLIANT',missing:2,unknown:1,freshness:'LAST_RECORDED',asOf:stamp});expect(mock.write).not.toHaveBeenCalled();expect(mock.sync).not.toHaveBeenCalled();
 });
});

it('keeps the original confirmation time and anonymous gap totals without exposing an expired roster',async()=>{
 vi.setSystemTime(new Date(Date.parse(stamp)+3600000));
 const response=await GET(request()),body=await response.json();
 expect(response.status).toBe(502);
 expect(body.ok).toBe(false);
 expect(body.error).toContain('STALE · 08:00 CDMX · 1/3 DOBs · 2 gaps');
 expect(body.missingGuests).toBeUndefined();
 expect(mock.actors).not.toHaveBeenCalled();
 expect(mock.refresh).not.toHaveBeenCalled();
});
