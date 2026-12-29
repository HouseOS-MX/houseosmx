import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {rolePermissions,type AccessProfile} from '@/config/access/permissions';
import {houseDayScore,type HouseScoreInput} from '@/domain/house-day-score';
import {STAFF_OVERVIEW_PROPERTY as property} from '@/domain/staff-overview';
import {grace,scoreScope,scoreWriter,storedScoreRecord} from '@/server/house-score-record';

const f=vi.hoisted(()=>({user:vi.fn(),profile:vi.fn(),read:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:(key:string)=>key==='houseos_session'?{value:'synthetic'}:null})}));
vi.mock('@/server/house-store',()=>({sessionUser:f.user,getSharedDocumentRaw:f.read}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:f.profile}));
import {GET} from '@/app/api/operations/house-score/route';

const date='2026-12-28',asOf='2026-12-29T12:59:54.000Z',now=Date.parse(asOf);
const profile=(permissions:AccessProfile['permissions']='ALL'):AccessProfile=>({id:'synthetic',mode:'USER',label:'Synthetic',permissions,properties:[property]});
function record(){
 const checks:Record<HouseScoreInput['area'],string[]>={
  Rooms:['occupancy'],Bar:['sales','opening','closing'],'Front Desk':['dob','followUp','birthday'],
  Activities:['preflight','execution'],
  Operations:['walkthrough','morningHuddle','afternoonHuddle','housekeeping','handover','inspections','maintenance','exceptions']
 };
 const inputs=Object.entries(checks).flatMap(([area,keys])=>keys.map((key):HouseScoreInput=>({
  area:area as HouseScoreInput['area'],key,label:key+' test label',detail:key+' test detail',
  credit:['sales','preflight','inspections','handover'].includes(key)?0:1
 })));
 return {scope:scoreScope(date),updatedBy:scoreWriter,state:{version:1,property,privateReceipt:'secret receipt',score:houseDayScore(date,asOf,'LIVE',inputs)}};
}
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(now);vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);
 f.user.mockReset().mockResolvedValue({id:'synthetic'});
 f.profile.mockReset().mockResolvedValue(profile());
 f.read.mockReset().mockImplementation(async()=>record());
});
afterEach(()=>{vi.unstubAllEnvs();vi.useRealTimers()});
async function unavailable(status:number){
 const result=await GET();
 expect(result.status).toBe(status);
 expect(result.headers.get('cache-control')).toContain('no-store');
 expect(await result.json()).toEqual({ok:false});
}

describe('daily House score access',()=>{
 it('requires an authenticated session and matching property and permission before reading anything',async()=>{
  f.user.mockResolvedValueOnce(null);await unavailable(401);
  expect(f.profile).not.toHaveBeenCalled();
  for(const p of [null,profile(['STAFF_OVERVIEW_VIEW']),{...profile(),properties:['different']}]){
   f.profile.mockResolvedValueOnce(p);await unavailable(403);
  }
  vi.stubEnv('CLOUDBEDS_PROPERTY_ID','different');await unavailable(403);
  expect(f.read).not.toHaveBeenCalled();
 });
 it('serves the live operating date even after midnight and returns no extra record content',async()=>{
  const result=await GET();
  expect(f.user).toHaveBeenCalledWith('synthetic');
  expect(f.read).toHaveBeenCalledExactlyOnceWith(scoreScope(date));
  expect(result.headers.get('cache-control')).toBe('private, no-store');
  expect(result.headers.get('vary')).toBe('Cookie');
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({ok:true,score:record().state.score});
 });
 it('aggregates all losses into one restricted row for a score-only reader',async()=>{
  f.profile.mockResolvedValue(profile(['HOUSE_STATE_VIEW']));
  const {score}=await (await GET()).json();
  const original=record().state.score;
  expect(score.percent).toBe(original.percent);
  expect(score.items).toHaveLength(1);
  expect(score.items[0].key).toBe('restricted');
  expect(score.items[0].lost).toBeCloseTo(original.items.reduce((sum,item)=>sum+item.lost,0));
  expect(JSON.stringify(score)).not.toMatch(/test detail|test label|receipt/);
 });
 it.each([profile(rolePermissions.Reception),{...profile(),frontDeskOnly:true}])('keeps Rooms and Bar data private at Front Desk while preserving the total',async reader=>{
  f.profile.mockResolvedValue(reader);
  const {score}=await (await GET()).json();
  expect(score.percent).toBe(record().state.score.percent);
  expect(JSON.stringify(score)).not.toMatch(/Rooms|Bar|sales|occupancy|opening|closing/);
  expect(score.items).toContainEqual(expect.objectContaining({key:'inspections'}));
  expect(score.items).toContainEqual(expect.objectContaining({key:'restricted'}));
  expect(score.items.reduce((n:number,i:{lost:number})=>n+i.lost,0)).toBeCloseTo(record().state.score.items.reduce((n,i)=>n+i.lost,0));
 });
 it('discloses counts only for authorized preflights and rejects misplaced counts',async()=>{
  const doc=record(),items=doc.state.score.items;
  items.find(i=>i.key==='birthday')!.preflightCount=2;
  items.find(i=>i.key==='preflight')!.preflightCount=1;
  f.read.mockResolvedValue(doc);
  f.profile.mockResolvedValue(profile(['HOUSE_STATE_VIEW','EVENTS_VIEW']));
  const {score}=await (await GET()).json();
  expect(score.items.map((i:{preflightCount?:number})=>i.preflightCount).filter(Boolean)).toEqual([1]);
  items.find(i=>i.key==='birthday')!.preflightCount=-1;
  await unavailable(503);
  items.find(i=>i.key==='birthday')!.preflightCount=2;
  items.find(i=>i.key==='sales')!.preflightCount=1;
  await unavailable(503);
 });
 it('reveals only authorized event details and keeps the remaining losses grouped',async()=>{
  f.profile.mockResolvedValue(profile(['HOUSE_STATE_VIEW','EVENTS_VIEW']));
  const {score}=await (await GET()).json();
  expect(score.items.map((item:{key:string})=>item.key)).toEqual(['preflight','execution','restricted']);
  expect(score.items[0].detail).toBe('preflight test detail');
 });
});

describe('daily House score confirmation',()=>{
 it('does not present a missing or failed read as zero or a perfect score',async()=>{
  f.read.mockResolvedValueOnce(null).mockRejectedValueOnce(Error('private error'));
  await unavailable(503);await unavailable(503);
 });
 it('accepts the freshness boundary but rejects stale and future readings',async()=>{
  for(const offset of [-grace,-grace-1,1]){
   const doc=record();doc.state.score.asOf=new Date(now+offset).toISOString();
   f.read.mockResolvedValueOnce(doc);
   if(offset===-grace)expect((await GET()).status).toBe(200);
   else await unavailable(503);
  }
 });
 it('rejects closed, tampered, duplicate or untrusted readings',async()=>{
  const doc=record();
  for(const change of [
    (d:typeof doc)=>{d.state.score.status='CLOSED'},
    (d:typeof doc)=>{d.state.score.percent=100},
    (d:typeof doc)=>{d.state.score.items[1]=d.state.score.items[2]},
    (d:typeof doc)=>{d.state.score.items.pop()},
    (d:typeof doc)=>{d.updatedBy='someone'},
    (d:typeof doc)=>{d.scope=scoreScope('2026-12-27')},
    (d:typeof doc)=>{d.state.property='different'},
  ]){
   const bad=structuredClone(doc);change(bad);f.read.mockResolvedValueOnce(bad);await unavailable(503);
  }
 });
 it('rejects a response crossing the 07:00 CDMX operating boundary',async()=>{
  f.read.mockImplementationOnce(async()=>{vi.setSystemTime(now+6_000);return record()});
  await unavailable(503);
 });
});

it('preserves the service-day totals across roles while keeping occupancy details private',async()=>{
 const doc=record();
 const inputs=doc.state.score.items.map(i=>i.key==='inspections'?{...i,credit:0,units:{missed:1}}:{...i,credit:i.key==='occupancy'?80/90:1,...(i.key==='preflight'?{preflightCount:1,units:{missed:0,due:1}}:{})});
 const full=houseDayScore(date,asOf,'LIVE',inputs,4);
 f.read.mockResolvedValue({...doc,state:storedScoreRecord({version:4,property,score:full})});
 expect((await (await GET()).json()).score).toEqual(full);
 f.profile.mockResolvedValue(profile(rolePermissions.Reception));
 const {score}=await (await GET()).json();
 expect(score).toMatchObject({formula:4,checksAssessed:17,percent:full.percent});
 expect(score.items).toContainEqual(expect.objectContaining({key:'restricted',lost:10}));
 expect(score.items).toContainEqual(expect.objectContaining({key:'inspections',lost:0.5}));
 expect(JSON.stringify(score)).not.toMatch(/occupancy|Rooms|sales/);
});

it('links the overdue queue only for authorized team readers, preserving all readers’ totals',async()=>{
 const doc=record();
 const inputs=doc.state.score.items.map(item=>({...item,credit:1,
   ...(item.key==='preflight'?{preflightCount:1,units:{missed:0,due:1}}:{})}));
 const legacyMaintenance=inputs.find(item=>item.key==='maintenance')!;
 const full=houseDayScore(date,asOf,'LIVE',inputs.map(item=>item===legacyMaintenance?
  {...item,credit:0,label:'Overdue repairs',detail:'1 normal',units:{missed:0,critical:0,normal:1}}:item),4);
 f.read.mockResolvedValue({...doc,state:storedScoreRecord({version:4,property,score:full,legacyMaintenance})});
 for(const [reader,link,restricted] of [
   [profile(),true,false],
   [profile(['HOUSE_STATE_VIEW','HOUSE_MANAGER_DAILY','MAINTENANCE_VERIFY']),true,false],
   [profile(['HOUSE_STATE_VIEW','HOUSE_MANAGER_DAILY','MAINTENANCE_VIEW']),false,false],
   [profile(['HOUSE_STATE_VIEW','MAINTENANCE_ASSIGN']),false,true]
 ] as const){
   f.profile.mockResolvedValue(reader);
   const {score}=await (await GET()).json();
   expect(score.percent).toBe(full.percent);
   const loss=score.items.find((item:{lost:number})=>item.lost>0);
   expect(loss).toMatchObject({key:restricted?'restricted':'maintenance',lost:.5});
   expect(!!loss.canViewRepairs).toBe(link);
   expect(JSON.stringify(score)).not.toMatch(/legacyMaintenance|repairRule/);
 }
});
