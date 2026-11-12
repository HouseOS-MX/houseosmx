import {afterEach,expect,it,vi} from 'vitest';
import {resultsFixture,resultEventIds} from './fixtures/recurring-results';
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session-only'})})}));
import {GET,PATCH} from '@/app/api/events/[id]/execution/route';

afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()});

it('shares the in-flight Tools read with authenticated attribution while retaining CAS and independent readback',async()=>{
 vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic_not_a_credential');
 const actor={id:'synthetic-editor',user_code:'81',display_name:'Synthetic Editor',role:'Owner',active:true,created_at:'2026-01-01',pin_hash:'synthetic',pin_salt:'synthetic'};
 let state=resultsFixture(),revision=10;
 state.people=[{id:'synthetic-person',authUserId:actor.id,userCode:'81',name:actor.display_name,active:true,primaryFunction:'Activities',functions:[],phone:'',availability:'',notes:''}];
 const eventId=resultEventIds[1],before=structuredClone(state),action=state.eventPlans[1].departmentWork![0];
 const calls:string[]=[];let toolsReads=0,writes=0;
 vi.stubGlobal('fetch',async(input:string,init?:RequestInit)=>{
  const url=new URL(input),resource=url.pathname.split('/').at(-1)!;calls.push(resource);
  // A real asynchronous boundary exercises the existing in-flight read coalescer.
  await new Promise(resolve=>setTimeout(resolve,15));
  if(resource==='houseos_sessions')return Response.json([{expires_at:'2099-01-01',user:actor}]);
  if(resource==='houseos_users')return Response.json([actor]);
  if(resource==='houseos_shared_documents'){
   const scope=url.searchParams.get('scope');
   if(scope==='eq.access')return Response.json([]);
   expect(scope).toBe('eq.tools');toolsReads++;
   return Response.json([{scope:'tools',state_json:state,revision,updated_at:'2026-01-01',updated_by:'Synthetic'}]);
  }
  expect(resource).toBe('houseos_save_shared_document');writes++;
  const body=JSON.parse(String(init!.body));expect(body.p_expected_revision).toBe(revision);
  state=body.p_state;revision++;
  return Response.json({ok:true,document:{scope:'tools',state,revision,updatedAt:'2026-01-01',updatedBy:actor.display_name}});
 });
 const context={params:Promise.resolve({id:eventId})};
 const response=await PATCH(new Request('https://synthetic.invalid/',{method:'PATCH',body:JSON.stringify({actionId:action.id,expectedAction:action,patch:{status:'DONE',observation:'Synthetic completed setup'}})}),context);
 expect(response.status).toBe(200);const receipt=await response.json();
 expect(writes).toBe(1);expect(toolsReads).toBe(2);
 expect(calls).toHaveLength(6); // session, access, shared Tools/identity, users, CAS preflight, CAS
 const confirmed=await (await GET(new Request('https://synthetic.invalid/'),context)).json();
 expect(confirmed.plan).toEqual(receipt.plan);expect(confirmed.revision).toBe(11);
 expect(confirmed.plan.departmentWork[0]).toMatchObject({status:'DONE',observation:'Synthetic completed setup',observedBy:actor.display_name,humanAttribution:{observedBy:{actorUserId:actor.id,actorPersonId:'synthetic-person'}}});
 expect(state.eventPlans[0]).toEqual(before.eventPlans[0]);expect(state.people).toEqual(before.people);
 expect(state.eventPlans[1].performance).toEqual(before.eventPlans[1].performance);expect(state.eventPlans[1].debrief).toEqual(before.eventPlans[1].debrief);
 expect(writes).toBe(1);expect(toolsReads).toBe(3);expect(calls).toHaveLength(9);
});
