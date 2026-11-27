import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
const session=vi.hoisted(()=>({actor:null as any}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'isolated-session'})})}));
vi.mock('@/server/house-store',async original=>({...await original<any>(),sessionUser:async()=>session.actor}));
let requests:Array<{resource:string;scope:string|null;bytes:number}>,users:any[],state:any,inFlight:number,queue:Array<()=>void>,assignments:Record<string,unknown>;
const profileAssignment={permissions:['USER_VIEW'],properties:['8335835769864192']};
beforeEach(()=>{
 vi.resetModules();requests=[];inFlight=0;queue=[];assignments={'auth-2':profileAssignment};
 for(const name of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','HOUSEOS_REQUIRE_MANAGED_DB','VERCEL'])vi.stubEnv(name,'');
 vi.stubEnv('SUPABASE_URL','https://database.synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_isolated_fixture_only');
 users=Array.from({length:65},(_,i)=>({id:`auth-${i+1}`,user_code:String(i+1).padStart(2,'0'),display_name:`Synthetic ${i+1}`,role:i===0?'Owner':i%2?'Reception':'Bar',active:i!==1,pin_salt:'synthetic',pin_hash:'synthetic',created_at:'2026-11-10T00:00:00Z'}));
 session.actor={id:'auth-1',userCode:'01',displayName:'Synthetic 1',role:'Owner',active:true,createdAt:'2026-11-10T00:00:00Z'};
 const people=users.filter(u=>u.id!=='auth-6').map(u=>({id:`person-${u.id}`,name:u.display_name,userCode:u.id==='auth-5'?'99':u.user_code,authUserId:u.id,active:u.active,primaryFunction:'Front Desk',functions:['Front Desk'],phone:''}));people.push({...people[3],id:'duplicate-historical-binding',active:false});
 state={people,scheduleAssignments:[{id:'prior-shift',personId:'person-auth-2'}],trainingProgress:[{id:'prior-training',personId:'person-auth-2'}],retiredUserCodes:[],pendingUserCodeReleases:[],recyclableUserCodes:[]};
 vi.stubGlobal('fetch',vi.fn(async(input:string|URL|Request,init?:RequestInit)=>{
  const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url);if(url.origin!=='https://database.synthetic.invalid'||(init?.method||'GET')!=='GET')throw Error('Fixture forbids provider calls and writes');
  if(inFlight>=4)await new Promise<void>(resolve=>queue.push(resolve));inFlight++;
  try{await new Promise(resolve=>setTimeout(resolve,10));const resource=url.pathname.split('/').pop()!,scope=url.searchParams.get('scope')?.replace(/^eq\./,'')??null;let data:unknown;
   if(resource==='houseos_users')data=users;
   else if(resource==='houseos_shared_documents'&&scope==='tools'){
    const row:Record<string,unknown>={scope,revision:71,updated_at:'2026-11-10T00:00:00Z',updated_by:'Synthetic fixture'};
    const select=url.searchParams.get('select')!;
    if(select==='*')row.state_json=state;
    for(const item of select.split(',')){const match=item.match(/^(field\d+):state_json->(.+)$/);if(match)row[match[1]]=state[match[2]]??null;}
    data=[row];
   }
   else if(resource==='houseos_shared_documents'&&scope==='access')data=[{scope,revision:3,state_json:{assignments},updated_at:'2026-11-10T00:00:00Z',updated_by:'Synthetic fixture'}];
   else throw Error('Unexpected isolated database resource');
   const body=JSON.stringify(data);requests.push({resource,scope,bytes:Buffer.byteLength(body)});return new Response(body,{status:200});
  }finally{inFlight--;queue.shift()?.();}
 }));
});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
describe('People access read used before Enable and after canonical creation',()=>{
 it('resolves the population once without per-login complete user-list reads',async()=>{
  const {GET}=await import('@/app/api/auth/users/route'),start=performance.now(),response=await GET(),payload=await response.json(),elapsedMs=performance.now()-start;
  expect(response.status).toBe(200);expect(payload.users).toHaveLength(65);expect(payload.nextUserCode).toBe('66');expect(payload.assignments['auth-2']).toEqual(profileAssignment);
  expect(payload.users.find((r:any)=>r.user.id==='auth-2')).toMatchObject({user:{active:false},person:{id:'person-auth-2',active:false,scheduleAssignmentIds:['prior-shift'],trainingProgressIds:['prior-training']}});
  for(const id of ['auth-4','auth-5','auth-6'])expect(payload.users.find((r:any)=>r.user.id===id).person).toBeNull();
  expect(payload.users.find((r:any)=>r.user.id==='auth-2').profile.permissions).toContain('USER_VIEW');
  const metrics={elapsedMs,users:65,requests:requests.length,userListReads:requests.filter(x=>x.resource==='houseos_users').length,toolsReads:requests.filter(x=>x.scope==='tools').length,accessReads:requests.filter(x=>x.scope==='access').length,databaseResponseBytes:requests.reduce((n,x)=>n+x.bytes,0),responseBytes:Buffer.byteLength(JSON.stringify(payload)),responseSha256:createHash('sha256').update(JSON.stringify(payload)).digest('hex'),fixture:'Actual GET and store/person/profile logic; mocked session and managed transport, 10ms per response, max four concurrent requests; not Production timing'};
  if(process.env.PEOPLE_ENABLE_METRICS)writeFileSync(process.env.PEOPLE_ENABLE_METRICS,JSON.stringify(metrics,null,2));
  expect(metrics.userListReads).toBeLessThanOrEqual(2);expect(metrics.requests).toBeLessThanOrEqual(10);
 });
 it('still denies an unsigned-in or restricted reader before disclosing access records',async()=>{const {GET}=await import('@/app/api/auth/users/route');session.actor=null;expect((await GET()).status).toBe(401);expect(requests).toHaveLength(0);session.actor={id:'auth-3',userCode:'03',displayName:'Synthetic Restricted',role:'Bar',active:true};expect((await GET()).status).toBe(403);expect(requests.some(r=>r.resource==='houseos_users')).toBe(false);});
 it('retains the property boundary even when USER_VIEW is explicitly granted',async()=>{const {GET}=await import('@/app/api/auth/users/route');session.actor={id:'auth-3',userCode:'03',displayName:'Synthetic Other Property',role:'Reception',active:true};assignments['auth-3']={permissions:['USER_VIEW'],properties:['other-property']};expect((await GET()).status).toBe(403);expect(requests.some(r=>r.resource==='houseos_users')).toBe(false);});
 it('uses a new canonical population on the next request rather than caching access or membership',async()=>{const {GET}=await import('@/app/api/auth/users/route');expect((await(await GET()).json()).users).toHaveLength(65);users.push({...users[0],id:'auth-66',user_code:'66',display_name:'Synthetic Later',role:'Reception'});state.people.push({id:'person-auth-66',name:'Synthetic Later',userCode:'66',authUserId:'auth-66',active:true,primaryFunction:'Front Desk',functions:['Front Desk']});const payload=await(await GET()).json();expect(payload.users).toHaveLength(66);expect(payload.nextUserCode).toBe('67');expect(payload.users.find((r:any)=>r.user.id==='auth-66').person.id).toBe('person-auth-66');});
 it('does not convert a persistent failed population read into a successful empty directory',async()=>{const {GET}=await import('@/app/api/auth/users/route'),original=vi.mocked(fetch).getMockImplementation()!;vi.mocked(fetch).mockImplementation((input,init)=>String(input).includes('/houseos_users?')?Promise.resolve(new Response(JSON.stringify({message:'Synthetic population unavailable'}),{status:503})):original(input,init));await expect(GET()).rejects.toThrow('Synthetic population unavailable');});
});
