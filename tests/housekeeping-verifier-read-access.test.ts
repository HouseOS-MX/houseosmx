import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {rolePermissions,type AccessProfile} from '@/config/access/permissions';
import {expandPermissionCompatibility} from '@/config/access/permission-compat';
import {scopePermission} from '@/server/shared-state-policy';
const f=vi.hoisted(()=>({profile:null as AccessProfile|null,user:{id:'synthetic-reception',displayName:'Synthetic Reception',role:'Reception',userCode:'92',active:true} as any,date:'2026-11-12',property:'8335835769864192',sourceFailed:false,sourceReads:0,reads:0,saves:0}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session'})})}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>f.profile,permissionDenied:(p:string)=>Response.json({error:'Permission required: '+p},{status:403})}));
vi.mock('@/server/canonical-data',()=>({readCanonicalData:async()=>{f.sourceReads++;if(f.sourceFailed)throw Error('Unavailable');return{data:{property:{id:f.property},date:f.date}};}}));
vi.mock('@/server/house-store',()=>({sessionUser:async()=>f.user,getSharedDocument:async(scope:string)=>{f.reads++;return{scope,revision:7,state:{A:{status:'SUBMITTED',evidence:[],updatedBy:'Synthetic Cleaner'}},updatedAt:'2026-11-12T16:00:00Z',updatedBy:'Synthetic Cleaner'};},getSharedDocumentMetadata:async(scope:string)=>{f.reads++;return{scope,revision:7,updatedAt:'2026-11-12T16:00:00Z',updatedBy:'Synthetic Cleaner'};},saveSharedDocument:async()=>{f.saves++;throw Error('Write must not execute');}}));
import {canReadHousekeepingWork} from '@/server/housekeeping-read-access';
import {GET,PUT,PATCH} from '@/app/api/shared/[scope]/route';
const profile=(role:keyof typeof rolePermissions):AccessProfile=>({id:'synthetic-'+role,label:role,mode:'ROLE',properties:['8335835769864192'],permissions:expandPermissionCompatibility(rolePermissions[role])});
const context=(date=f.date)=>({params:Promise.resolve({scope:'housekeeping-'+date})});
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-12T16:00:00Z'));f.profile=profile('Reception');f.user={id:'synthetic-reception',displayName:'Synthetic Reception',role:'Reception',userCode:'92',active:true};f.date='2026-11-12';f.property='8335835769864192';f.sourceFailed=false;f.sourceReads=0;f.reads=0;f.saves=0;});afterEach(()=>vi.useRealTimers());
it.each(['','?metadata=1'])('admits default Reception initial shared read %s without granting Cleaning page or writes',async suffix=>{
 expect(f.profile!.permissions).not.toContain('HOUSEKEEPING_VIEW');expect(scopePermission('housekeeping-'+f.date,'WRITE')).toBe('HOUSEKEEPING_VIEW');
 const r=await GET(new Request('https://synthetic.invalid/api/shared/housekeeping-'+f.date+suffix),context());expect(r.status).toBe(200);expect(await r.json()).toMatchObject({revision:7});expect(f.sourceReads).toBe(1);expect(f.saves).toBe(0);
});
it.each(['PUT','PATCH'])('keeps generic %s denied for the verifier-only reader',async method=>{
 const r=await (method==='PUT'?PUT:PATCH)(new Request('https://synthetic.invalid/api/shared/housekeeping-'+f.date,{method,body:JSON.stringify({state:{A:{status:'VERIFIED'}},expectedRevision:7})}),context());expect(r.status).toBe(403);expect(f.saves).toBe(0);expect(f.reads).toBe(0);
});
it.each(['front-desk-only','verify-only','wrong-property','anonymous','history','future','wrong-source-property','source-failed'])('denies %s before reading protected work',async kind=>{
 let date=f.date;if(kind==='front-desk-only')f.profile!.permissions=['FRONT_DESK_VIEW'];if(kind==='verify-only')f.profile!.permissions=['BED_READY_VERIFY'];if(kind==='wrong-property')f.profile!.properties=['other'];if(kind==='anonymous')f.user=null;if(kind==='history')date='2026-11-11';if(kind==='future')date='2026-11-13';if(kind==='wrong-source-property')f.property='other';if(kind==='source-failed')f.sourceFailed=true;
 const r=await GET(new Request('https://synthetic.invalid/api/shared/housekeeping-'+date),context(date));expect(r.status).toBe(kind==='anonymous'?401:403);expect(f.reads).toBe(0);
});
it('preserves existing Cleaning historical reads without introducing a new source dependency',async()=>{f.profile=profile('Cleaning');f.sourceFailed=true;expect(await canReadHousekeepingWork(f.profile,'2026-01-01')).toBe(true);expect(f.sourceReads).toBe(0);});
it.each(['2026-11-11','2026-11-12'])('permits only the matching canonical %s date before 07:00',async date=>{
 vi.setSystemTime(new Date('2026-11-12T06:00:00-06:00'));f.date=date;expect(await canReadHousekeepingWork(f.profile!,date)).toBe(true);expect(await canReadHousekeepingWork(f.profile!,date==='2026-11-11'?'2026-11-12':'2026-11-11')).toBe(false);
});
