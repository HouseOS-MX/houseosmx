import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {masterAccessProfile,type AccessProfile} from '@/config/access/permissions';
import {ProviderUnavailableError} from '@/server/provider-errors';
const f=vi.hoisted(()=>({user:{id:'auth',userCode:'21',displayName:'Synthetic',role:'Cleaning',active:true,createdAt:'2026-01-01T00:00:00Z'} as any,profile:null as AccessProfile|null,fields:[] as Array<{scope:string;fields:readonly string[]}>,full:[] as string[],fail:false}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session'})})}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>f.profile,permissionDenied:(permission:string)=>Response.json({error:permission},{status:403})}));
vi.mock('@/server/house-store',async original=>({...await original<any>(),sessionUser:async()=>f.user,listAllUsers:async()=>[f.user],getSharedDocument:async(scope:string)=>{f.full.push(scope);return{scope,revision:8,state:scope==='house'?{operatingDate:'2026-11-27',auditTrail:['history']}:{people:[],eventPlans:['private-results']},updatedAt:'2026-11-27T16:00:00Z',updatedBy:'Synthetic'}},getSharedDocumentMetadata:async(scope:string)=>({scope,revision:8,updatedAt:'2026-11-27T16:00:00Z',updatedBy:'Synthetic'}),readSharedDocumentFields:async(scope:string,fields:readonly string[])=>{f.fields.push({scope,fields});if(f.fail)throw new ProviderUnavailableError({code:'SUPABASE_ORIGIN_UNAVAILABLE',message:'Projection unavailable',status:503,requestId:'synthetic',durationMs:1});const source:Record<string,unknown>=scope==='house'?{operatingDate:'2026-11-27',tasks:[],rooms:{},guestCases:[],auditTrail:['history']}:{people:[],scheduleAssignments:[],scheduleStatus:'PUBLISHED',schedulePublications:{},trainingProgress:[],eventPlans:['private-results']};return{scope,revision:8,state:Object.fromEntries(fields.map(field=>[field,source[field]??null])),updatedAt:'2026-11-27T16:00:00Z',updatedBy:'Synthetic'};}}));
import {GET} from '@/app/api/shared/[scope]/route';
const read=(scope:string,query='')=>GET(new Request('https://synthetic.invalid/api/shared/'+scope+query),{params:Promise.resolve({scope})});
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-27T17:00:00Z'));f.user={id:'auth',userCode:'21',displayName:'Synthetic',role:'Cleaning',active:true,createdAt:'2026-01-01T00:00:00Z'};f.profile={...masterAccessProfile,permissions:['SCHEDULE_OWN_VIEW','SHIFT_EXECUTION','HOUSEKEEPING_VIEW']};f.fields=[];f.full=[];f.fail=false;});
afterEach(()=>{vi.useRealTimers();});
it('authorized Schedule GET fetches only scoped source collections and retains canonical metadata',async()=>{
 const response=await read('tools'),body=await response.json();expect(response.status).toBe(200);
 expect(body).toMatchObject({scope:'tools',revision:8,updatedAt:'2026-11-27T16:00:00Z',updatedBy:'Synthetic'});
 expect(body.state).not.toHaveProperty('eventPlans');expect(body.state).not.toHaveProperty('auditTrail');
 expect(f.full).toEqual([]);expect(f.fields).toHaveLength(1);expect(f.fields[0].fields).toContain('scheduleAssignments');expect(f.fields[0].fields).not.toContain('eventPlans');
});
it('House metadata requires authorization but performs no Person/Tools/body read',async()=>{
 expect((await read('house','?metadata=1')).status).toBe(200);expect(f.fields).toEqual([]);expect(f.full).toEqual([]);
});
it('scoped House GET resolves identity and projects tasks without transporting audit history',async()=>{
 const response=await read('house'),body=await response.json();expect(response.status).toBe(200);expect(body.state.tasks).toEqual([]);
 expect(f.full).toEqual([]);expect(f.fields.map(r=>r.scope)).toEqual(['tools','house']);expect(f.fields[1].fields).not.toContain('auditTrail');
});
it('projection failure returns unavailable without silently downloading the large source',async()=>{
 f.fail=true;expect((await read('tools')).status).toBe(503);expect(f.full).toEqual([]);
});
it('existing full Tools authority and old URL retain complete canonical behavior',async()=>{
 f.profile=masterAccessProfile;const response=await read('tools'),body=await response.json();expect(response.status).toBe(200);expect(body.state.eventPlans).toEqual(['private-results']);expect(f.full).toEqual(['tools']);
});
it.each(['signed-out','wrong-property','no-permission'])('%s cannot initiate source reads',async kind=>{
 if(kind==='signed-out')f.user=null;
 else f.profile={...masterAccessProfile,properties:kind==='wrong-property'?[]:'ALL',permissions:kind==='no-permission'?[]:'ALL'};
 const response=await read('tools');expect([401,403]).toContain(response.status);expect(f.fields).toEqual([]);expect(f.full).toEqual([]);
});
it('metadata and body bind the same authorized actor/projection, with stable permission/property ordering',async()=>{
 f.profile={...f.profile!,properties:['8335835769864192','another-property']};
 const body=await(await read('tools')).json(),metadata=await(await read('tools','?metadata=1')).json();
 expect(body.readScope).toMatch(/^[a-f0-9]{64}$/);expect(metadata.readScope).toBe(body.readScope);
 f.profile={...f.profile!,permissions:[...f.profile!.permissions as any].reverse(),properties:['another-property','8335835769864192']};
 expect((await(await read('tools','?metadata=1')).json()).readScope).toBe(body.readScope);
});
it.each(['actor','code','role','permissions'])('changing %s without a Tools revision changes the projection identity',async field=>{
 const before=await(await read('tools','?metadata=1')).json();
 if(field==='permissions')f.profile={...f.profile!,permissions:['SCHEDULE_OWN_VIEW']};else f.user={...f.user,[field==='actor'?'id':field==='code'?'userCode':'role']:'changed'};
 const after=await(await read('tools','?metadata=1&readScope='+before.readScope)).json();expect(after.revision).toBe(before.revision);expect(after.readScope).not.toBe(before.readScope);
 expect(f.fields).toEqual([]);expect(f.full).toEqual([]);
});
