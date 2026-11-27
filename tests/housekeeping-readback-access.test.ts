import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {rolePermissions,hasPermission,type AccessProfile} from '@/config/access/permissions';
import {getSharedDocument} from '@/server/house-store';
import {expandPermissionCompatibility} from '@/config/access/permission-compat';
const f=vi.hoisted(()=>({user:{id:'synthetic-cleaner',role:'Cleaning',displayName:'Synthetic Cleaner',userCode:'98'} as any,profile:null as AccessProfile|null,reads:0,stopped:0,emit:null as any,sourceDate:'2026-11-03'}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session'})})}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>f.profile,permissionDenied:()=>Response.json({error:'denied'},{status:403})}));
vi.mock('@/server/house-store',()=>({sessionUser:async()=>f.user,getSharedDocument:async()=>{f.reads++;return{scope:'housekeeping-2026-11-03',revision:7,state:{A:{status:'SUBMITTED',evidence:[],updatedBy:'Synthetic Cleaner'},B:{status:'VERIFIED',evidence:[],verifier:'Synthetic Inspector'}},updatedAt:'2026-11-03T15:00:00Z',updatedBy:'Synthetic Cleaner'}}}));
vi.mock('@/server/housekeeping-work-readback',()=>({readHousekeepingWorkRecords:()=>getSharedDocument('housekeeping-2026-11-03')}));
vi.mock('@/server/housekeeping-changes',()=>({watchHousekeeping:(_date:string,listener:any)=>{f.emit=listener;return()=>{f.stopped++}}}));
vi.mock('@/server/canonical-data',()=>({readCanonicalData:async()=>({data:{property:{id:'8335835769864192'},date:f.sourceDate}})}));
import {GET as record} from '@/app/api/housekeeping/work/route';
import {GET as stream} from '@/app/api/housekeeping/changes/route';
const url='https://synthetic.invalid/api/housekeeping/work?date=2026-11-03&revision=7&id=A';
const profile=(role:keyof typeof rolePermissions):AccessProfile=>({id:'synthetic-'+role,label:role,mode:'ROLE',properties:['8335835769864192'],permissions:expandPermissionCompatibility(rolePermissions[role])});
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-03T15:00:00Z'));f.user={id:'synthetic',role:'Cleaning',displayName:'Synthetic Cleaner',userCode:'98'};f.profile=profile('Cleaning');f.reads=0;f.stopped=0;f.emit=null;f.sourceDate='2026-11-03'});
afterEach(()=>vi.useRealTimers());
it.each(['Owner','General Manager','Operations Manager','Cleaning','Reception','Bar','Volunteer'] as const)('preserves %s authority with only the current Front Desk verifier read exception',async role=>{
 f.user.role=role;f.profile=profile(role);const permitted=hasPermission(f.profile,'HOUSEKEEPING_VIEW')||hasPermission(f.profile,'FRONT_DESK_VIEW')&&hasPermission(f.profile,'BED_READY_VERIFY');
 const r=await record(new Request(url));expect(r.status).toBe(permitted?200:403);
 const controller=new AbortController(),s=await stream(new Request('https://synthetic.invalid/api/housekeeping/changes?date=2026-11-03',{signal:controller.signal}));expect(s.status).toBe(permitted?200:403);controller.abort();
});
it('rejects historical Reception reads and closes a subscription when its canonical date changes',async()=>{
 f.user.role='Reception';f.profile=profile('Reception');
 expect((await record(new Request(url.replace('date=2026-11-03','date=2026-11-02')))).status).toBe(403);
 const controller=new AbortController(),response=await stream(new Request('https://synthetic.invalid/api/housekeeping/changes?date=2026-11-03',{signal:controller.signal})),reader=response.body!.getReader();expect(response.status).toBe(200);
 f.sourceDate='2026-11-04';f.emit.change({scope:'housekeeping-2026-11-03',revision:8,keys:['private-work-id']});const text=new TextDecoder().decode((await reader.read()).value);expect(text).toContain('restricted');expect(text).not.toContain('private-work-id');controller.abort();
});
it('returns only affected canonical records and retains attribution without unrelated state',async()=>{
 const response=await record(new Request(url)),data=await response.json();expect(data.revision).toBe(7);expect(Object.keys(data.state)).toEqual(['A']);expect(data.state.A.updatedBy).toBe('Synthetic Cleaner');expect(JSON.stringify(data)).not.toContain('Synthetic Inspector');expect(data.state.A.status).toBe('SUBMITTED');
});
it('requires exact revision, so a newer concurrent edit forces full recovery rather than skipping another record',async()=>{
 const r=await record(new Request(url.replace('revision=7','revision=6')));expect(r.status).toBe(409);expect(await r.json()).toEqual({revision:7,reset:true});
});
it('denies a wrong property, anonymous session, excess IDs and missing revision',async()=>{
 f.profile!.properties=['another-property'];expect((await record(new Request(url))).status).toBe(403);expect(f.reads).toBe(0);f.profile=profile('Cleaning');
 expect((await record(new Request(url+'&propertyId=another-property'))).status).toBe(403);
 f.user=null;expect((await record(new Request(url))).status).toBe(401);f.user={id:'synthetic',role:'Cleaning'};
 expect((await record(new Request(url+'&'+Array.from({length:33},(_,i)=>'id=X'+i).join('&')))).status).toBe(400);
 expect((await record(new Request(url.replace('revision=7&','')))).status).toBe(400);
});
it('reauthorizes before each notice and closes on identity or grant changes without sending record keys',async()=>{
 const controller=new AbortController(),response=await stream(new Request('https://synthetic.invalid/api/housekeeping/changes?date=2026-11-03',{signal:controller.signal}));
 const reader=response.body!.getReader();f.user={id:'different-user',role:'Cleaning'};f.emit.change({scope:'housekeeping-2026-11-03',fromRevision:6,revision:7,keys:['private-work-id']});
 const message=new TextDecoder().decode((await reader.read()).value);expect(message).toContain('event: restricted');expect(message).not.toContain('private-work-id');expect(f.stopped).toBe(1);controller.abort();
});
it('marks metadata failures unavailable without starting a rapid reconnect loop',async()=>{
 const controller=new AbortController(),response=await stream(new Request('https://synthetic.invalid/api/housekeeping/changes?date=2026-11-03',{signal:controller.signal})),reader=response.body!.getReader();
 f.emit.error();expect(new TextDecoder().decode((await reader.read()).value)).toContain('event: unavailable');expect(f.stopped).toBe(0);controller.abort();expect(f.stopped).toBe(1);
});
