import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {GET} from '@/app/api/operations/house-bar-goal/route';

const mocks=vi.hoisted(()=>({user:vi.fn(),profile:vi.fn(),snapshot:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'session'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:mocks.user}));
vi.mock('@/server/access-control',()=>({
 resolvedAccessProfileForUser:mocks.profile,permissionDenied:()=>Response.json({ok:false},{status:403})
}));
vi.mock('@/server/parrot-week-fast',()=>({getFastParrotWeekSnapshot:mocks.snapshot}));

const date='2026-12-22',asOf=date+'T23:00:00Z',property='8335835769864192';
const week=(revenue:number|null)=>({asOf,freshness:'CURRENT',
 days:[{date,status:'LIVE',sourceState:'LIVE',revenue,orders:42}],
 paceModel:{bands:[16,17].map(hour=>({hour,medianShare:.2,lowerQuartileShare:.1}))}});

describe('shared House Condition daily Bar goal',()=>{
 beforeEach(()=>{
  vi.useFakeTimers().setSystemTime(new Date(asOf));
  vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);
  mocks.user.mockResolvedValue({id:'reception'});
  mocks.profile.mockResolvedValue({permissions:['HOUSE_STATE_VIEW'],properties:[property]});
  mocks.snapshot.mockResolvedValue(week(2250));
 });
 afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();vi.clearAllMocks()});

 it.each([[0,0,'BEHIND'],[2250,15,'BEHIND'],[3000,20,'ON_PACE'],[16000,106.7,'ON_PACE']] as const)(
  'returns only rounded progress and pace for %i in sales',async(revenue,percent,pace)=>{
   mocks.snapshot.mockResolvedValue(week(revenue));
   const response=await GET();
   expect(response.headers.get('cache-control')).toContain('no-store');
   expect(await response.json()).toEqual({ok:true,date,asOf,percent,pace});
  });
 it('checks session, property and House Condition permission before reading sales',async()=>{
  mocks.user.mockResolvedValueOnce(null);
  expect((await GET()).status).toBe(401);
  for(const profile of [{permissions:[],properties:[property]},{permissions:['HOUSE_STATE_VIEW'],properties:['other']}]){
   mocks.profile.mockResolvedValueOnce(profile);
   expect((await GET()).status).toBe(403);
  }
  expect(mocks.snapshot).not.toHaveBeenCalled();
 });
 it('never promotes stale or unestablished pace to current',async()=>{
  mocks.snapshot.mockResolvedValueOnce({...week(2250),paceModel:null});
  expect((await (await GET()).json()).pace).toBe('UNKNOWN');
  vi.advanceTimersByTime(6*60000);
  expect((await (await GET()).json()).pace).toBe('STALE');
  vi.advanceTimersByTime(10*60000);
  expect((await GET()).status).toBe(503);
 });
 it('rejects missing data and provider errors without leaking raw values or inventing zero',async()=>{
  mocks.snapshot.mockResolvedValueOnce(week(null)).mockRejectedValueOnce(new Error('private data'));
  for(let i=0;i<2;i++){
   const response=await GET();
   expect(response.status).toBe(503);
   expect(await response.json()).toEqual({ok:false});
  }
 });
 it('expires the prior Mexico City day at midnight even with a recent snapshot',async()=>{
  vi.setSystemTime(new Date('2026-12-23T06:01:00Z'));
  mocks.snapshot.mockResolvedValue({...week(2250),asOf:'2026-12-23T05:59:00Z'});
  expect((await GET()).status).toBe(503);
 });
});
