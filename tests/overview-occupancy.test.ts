import {beforeEach,describe,expect,it,vi} from 'vitest';
import {occupancyDays,occupancyIndicator,canReadOverviewOccupancy} from '@/domain/overview-occupancy';
import {rolePermissions,type AccessProfile} from '@/config/access/permissions';
import {readOverviewOccupancy} from '@/server/overview-occupancy';
import {GET} from '@/app/api/operations/overview-occupancy/route';

const mocks=vi.hoisted(()=>({doc:vi.fn(),session:vi.fn(),profile:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:mocks.session,getSharedDocumentRaw:mocks.doc}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:mocks.profile}));

const propertyId='8335835769864192',scope='canonical:'+propertyId+':management';
const profile=(role:keyof typeof rolePermissions):AccessProfile=>({id:'test',mode:'ROLE',label:'test',properties:[propertyId],permissions:rolePermissions[role]});
function snapshot(){
 const asOf='2026-12-26T06:30:00Z',source='CLOUDBEDS_MANAGEMENT';
 const data={ok:true,asOf,source,livePhysicalUnits:116,configuredCapacity:122,
  yesterday:{date:'2026-12-25',status:'LIVE',occupancyPct:89.5},
  today:{date:'2026-12-26',status:'LIVE',bookedUnits:100,roomRevenue:22000},
  forward14:[{date:'2026-12-29',status:'LIVE',bookedUnits:0,livePhysicalUnits:null},
    {date:'2026-12-27',status:'LIVE',bookedUnits:80,livePhysicalUnits:100},
    {date:'2026-12-28',status:'UNAVAILABLE',bookedUnits:0,livePhysicalUnits:null}]};
 return {scope,state:{propertyId,domain:'management',source,schemaVersion:1,syncedAt:asOf,serviceDate:data.today.date,data}};
}
beforeEach(()=>{vi.clearAllMocks();mocks.doc.mockResolvedValue(snapshot());mocks.session.mockResolvedValue({active:true});mocks.profile.mockResolvedValue(profile('Owner'))});

describe('House Overview occupancy',()=>{
 it.each([['2026-12-22',75],['2026-12-23',75],['2026-12-24',75],['2026-12-25',65],['2026-12-28',65],['2026-12-31',75]] as const)('uses the stay weekday from %s',(from,target)=>{
  expect(occupancyDays(from).map(row=>row.target)).toEqual([90,85,80,target]);
 });
 it('counts whole live units to target and distinguishes a five point shortfall',()=>{
  const row={date:'2026-12-29',percent:75,capacity:116,booked:87};
  expect(occupancyIndicator(row,80)).toEqual({short:6,tone:'watch'});
  expect(occupancyIndicator(row,75)).toEqual({short:0,tone:'met'});
  expect(occupancyIndicator(row,85).tone).toBe('risk');
 });
 it('rolls at 07:00 CDMX, respects date keys and retains real zeroes without manufacturing missing days',async()=>{
  const before=await readOverviewOccupancy(new Date('2026-12-26T12:59:00Z'));
  expect(before?.days[0]).toEqual({date:'2026-12-25',percent:89.5,booked:null,capacity:null});
  const after=await readOverviewOccupancy(new Date('2026-12-26T13:00:00Z'));
  expect(after).toEqual({ok:true,asOf:'2026-12-26T06:30:00.000Z',days:[
   {date:'2026-12-26',percent:86.21,capacity:116,booked:100},
   {date:'2026-12-27',percent:80,capacity:100,booked:80},
   {date:'2026-12-29',percent:0,capacity:116,booked:0}
  ]});
  expect(mocks.doc).toHaveBeenCalledWith(scope);
 });
 it('rejects out-of-scope and future snapshots',async()=>{
  const doc=snapshot();doc.state.propertyId='other';mocks.doc.mockResolvedValueOnce(doc);
  expect(await readOverviewOccupancy(new Date('2026-12-26T15:00:00Z'))).toBeNull();
  expect(await readOverviewOccupancy(new Date('2026-12-26T06:00:00Z'))).toBeNull();
 });
 it('permits management at this property only',()=>{
  for(const role of ['Owner','General Manager','Operations Manager'] as const)expect(canReadOverviewOccupancy(profile(role))).toBe(true);
  for(const role of ['Reception','Front Desk Lead','Bar','Volunteer'] as const)expect(canReadOverviewOccupancy(profile(role))).toBe(false);
  expect(canReadOverviewOccupancy({...profile('Owner'),properties:['other']})).toBe(false);
  expect(canReadOverviewOccupancy({...profile('Owner'),frontDeskOnly:true})).toBe(false);
 });
 it('checks access before reading a snapshot',async()=>{
  mocks.session.mockResolvedValueOnce(null);
  expect((await GET()).status).toBe(401);
  mocks.profile.mockResolvedValueOnce(profile('Reception'));
  expect((await GET()).status).toBe(403);
  expect(mocks.doc).not.toHaveBeenCalled();
 });
 it('returns an unavailable state if storage fails',async()=>{
  mocks.doc.mockRejectedValueOnce(Error('read failed'));
  expect((await GET()).status).toBe(503);
 });
});
