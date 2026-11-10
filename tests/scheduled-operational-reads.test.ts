import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({docs:new Map<string,unknown>(),allowed:true,day:'2026-11-09',house:vi.fn(),brief:vi.fn(),morning:vi.fn(),reconcile:vi.fn(),writes:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async(scope:string)=>f.docs.get(scope)??null,saveSharedDocument:f.writes,readSharedDocumentFields:f.house,sessionUser:async()=>f.allowed?{id:'synthetic-user'}:null}));
vi.mock('@/server/data-access',()=>({authorizeDataAccess:async()=>f.allowed?{}:{response:Response.json({error:'Denied'},{status:403})}}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-only'})})}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>({permissions:'ALL',properties:'ALL'})}));
vi.mock('@/server/published-daily-house-brief',()=>({readPublishedDailyBrief:f.brief}));
vi.mock('@/server/morning-cycle',()=>({runMorningCycle:f.morning}));
vi.mock('@/domain/operating-day',()=>({operatingDateFor:()=>f.day}));
vi.mock('@/server/live-core-readiness',()=>({liveCalendarDate:()=>f.day}));
import {readScheduledOperationalReceipt} from '@/server/scheduled-operational-status';
import {GET as frontDesk,POST as legacyFrontDesk} from '@/app/api/front-desk/automation/route';
import {GET as operatingDay} from '@/app/api/system/operating-day/route';
const scope='live-refresh-cadence-v2:8335835769864192:CLOUDBEDS';
const receipt=(at:string,date=f.day)=>({schemaVersion:1,kind:'FRONT_DESK',date,confirmedAt:at,value:{ok:true,readiness:'INCOMPLETE',issues:[],message:'Source not ready'}});
const attempt=(at:string,date=f.day,status='CONFIRMED')=>({interval:1,status,phases:[{name:'front-desk-controls',ok:true,receipt:receipt(at,date)}]});
const seed=(attempts:unknown[])=>f.docs.set(scope,{revision:1,state:{attempts}});
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-09T20:00:00Z'));f.docs.clear();f.allowed=true;vi.clearAllMocks();f.house.mockResolvedValue({state:{operatingDate:f.day}});f.brief.mockResolvedValue({generatedAt:'2026-11-09T12:00:00Z'});});
afterEach(()=>vi.useRealTimers());
it('qualifies current, retained and unavailable receipts without changing their source timestamp',async()=>{
 seed([attempt('2026-11-09T19:59:00Z')]);expect(await readScheduledOperationalReceipt('FRONT_DESK',f.day)).toMatchObject({state:'CURRENT',confirmedAt:'2026-11-09T19:59:00Z'});
 seed([attempt('2026-11-09T19:54:00Z')]);expect(await readScheduledOperationalReceipt('FRONT_DESK',f.day)).toMatchObject({state:'LAST_CONFIRMED',confirmedAt:'2026-11-09T19:54:00Z'});
 seed([attempt('2026-11-09T19:44:59Z')]);expect(await readScheduledOperationalReceipt('FRONT_DESK',f.day)).toBeNull();
 expect(f.writes).not.toHaveBeenCalled();
});
it.each(['2026-11-08','2026-11-10'])('rejects a receipt from %s instead of relabelling it today',async date=>{seed([attempt('2026-11-09T19:59:00Z',date)]);expect((await frontDesk()).status).toBe(503);});
it.each(['invalid','2026-11-09T20:01:00Z'])('rejects invalid/future timestamp %s',async at=>{seed([attempt(at)]);expect(await readScheduledOperationalReceipt('FRONT_DESK',f.day)).toBeNull();});
it('uses only a successfully confirmed phase and qualifies the previous saved receipt',async()=>{
 seed([{interval:2,status:'FAILED',phases:[{name:'front-desk-controls',ok:false,receipt:receipt('2026-11-09T20:00:00Z')}]},attempt('2026-11-09T19:56:00Z')]);
 const response=await frontDesk();expect(response.status).toBe(200);expect(await response.json()).toMatchObject({readiness:'INCOMPLETE',sourceState:'LAST_CONFIRMED',confirmedAt:'2026-11-09T19:56:00Z'});
});
it('legacy POST and operating-day status remain non-mutating saved reads',async()=>{
 seed([attempt('2026-11-09T19:59:00Z')]);expect((await legacyFrontDesk()).status).toBe(200);const day=await operatingDay();expect(day.status).toBe(200);expect(await day.json()).toMatchObject({operatingDateConfirmed:true,publishedAt:'2026-11-09T12:00:00Z'});expect(f.morning).not.toHaveBeenCalled();expect(f.writes).not.toHaveBeenCalled();
});
it('does not fabricate success when saved operating date or storage is unavailable',async()=>{
 f.house.mockResolvedValue({state:{operatingDate:'2026-11-08'}});expect((await operatingDay()).status).toBe(503);f.house.mockRejectedValue(Error('Synthetic storage failure'));expect((await operatingDay()).status).toBe(503);expect(f.morning).not.toHaveBeenCalled();
});
it('denies access before any saved read',async()=>{
 f.allowed=false;expect((await frontDesk()).status).toBe(403);expect((await operatingDay()).status).toBe(401);expect(f.house).not.toHaveBeenCalled();expect(f.brief).not.toHaveBeenCalled();expect(f.writes).not.toHaveBeenCalled();
});
