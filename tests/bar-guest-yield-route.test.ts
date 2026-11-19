import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({session:vi.fn(),profile:vi.fn(),week:vi.fn(),read:vi.fn(),sync:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:f.session}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:f.profile,permissionDenied:()=>Response.json({error:'Forbidden'},{status:403})}));
vi.mock('@/server/canonical-data',()=>({readCanonicalData:f.read}));
vi.mock('@/server/parrot-week-fast',()=>({getFastParrotWeekSnapshot:f.week}));
vi.mock('@/server/bar-revenue-three-s',()=>({syncBarRevenueThreeSIfActivated:f.sync}));
import {GET} from '@/app/api/integrations/parrot/week/route';
const property='8335835769864192',date='2026-11-18',stamp='2026-11-18T22:00:00Z';
const saved=()=>({data:{date,asOf:stamp,property:{id:property},counts:{inHouseGuests:30},inHouse:[{reservationID:'synthetic-stay',guestName:'PRIVATE SYNTHETIC NAME',status:'in_house',guestCount:30,guestCountEstimated:false}]},sync:{domain:'pms-today',source:'CLOUDBEDS_PMS',scope:`canonical:${property}:pms-today`,serviceDate:date,syncedAt:stamp,freshness:'LIVE'}});
const week=()=>({ok:true,asOf:stamp,days:[{date,status:'LIVE',sourceState:'LIVE',revenue:9000,grossSales:10000,discounts:1000}],summary:{revenue:9000,grossSales:10000,discounts:1000},coverage:{truncated:false}});
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(stamp);vi.clearAllMocks();f.session.mockResolvedValue({id:'synthetic-owner'});f.profile.mockResolvedValue({id:'owner',permissions:'ALL',properties:[property]});f.week.mockResolvedValue(week());f.read.mockResolvedValue(saved());vi.stubGlobal('fetch',vi.fn(()=>{throw Error('Provider request forbidden')}));});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()});
it('opening and retrying return the same derived aggregate from saved data without provider requests',async()=>{
 for(let i=0;i<2;i++){const response=await GET(),body=await response.json();expect(response.status).toBe(200);expect(response.headers.get('cache-control')).toBe('no-store');expect(body.guestYield).toMatchObject({value:300,state:'PROVISIONAL',population:{count:30,asOf:stamp}});const {guestYield,...original}=body;expect(original).toEqual(week());expect(JSON.stringify(body)).not.toMatch(/PRIVATE|reservationID|guestName|synthetic-stay/);}
 expect(f.read).toHaveBeenCalledTimes(2);expect(f.read).toHaveBeenCalledWith('pms-today',property);expect(fetch).not.toHaveBeenCalled();expect(f.sync).toHaveBeenCalledTimes(2);
});
it.each(['signed-out','no-bar','wrong-property'])('denies %s before any source access',async kind=>{if(kind==='signed-out')f.session.mockResolvedValue(null);if(kind==='no-bar')f.profile.mockResolvedValue({permissions:['STAFF_OVERVIEW_VIEW'],properties:[property]});if(kind==='wrong-property')f.profile.mockResolvedValue({permissions:'ALL',properties:['other']});expect((await GET()).status).toBe(kind==='signed-out'?401:403);expect(f.read).not.toHaveBeenCalled();expect(f.week).not.toHaveBeenCalled();expect(f.sync).not.toHaveBeenCalled();expect(fetch).not.toHaveBeenCalled();});
it('does not expand custom BAR_VIEW permission to population evidence',async()=>{f.profile.mockResolvedValue({permissions:['BAR_VIEW'],properties:[property]});const response=await GET(),body=await response.json();expect(response.status).toBe(200);expect(body.summary).toEqual(week().summary);expect(body.guestYield).toMatchObject({value:null,state:'RESTRICTED',population:{count:null}});expect(f.read).not.toHaveBeenCalled();});
it('keeps original sales when the saved population read fails',async()=>{f.read.mockRejectedValue(Error('Synthetic source unavailable'));const body=await (await GET()).json();expect(body.summary).toEqual(week().summary);expect(body.guestYield.value).toBeNull();expect(body.guestYield.population.state).toBe('UNAVAILABLE');expect(fetch).not.toHaveBeenCalled();});
it('does not claim a current ratio from retained sales',async()=>{f.week.mockResolvedValue({...week(),asOf:'2026-11-18T21:54:59Z'});const body=await (await GET()).json();expect(body.guestYield.value).toBeNull();expect(body.summary.revenue).toBe(9000);});
it('preserves the existing weekly source failure outcome without a fallback refresh',async()=>{f.week.mockRejectedValue(Error('Saved weekly source unavailable'));expect((await GET()).status).toBe(502);expect(fetch).not.toHaveBeenCalled();});
