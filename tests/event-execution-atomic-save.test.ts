import {afterEach,describe,expect,it,vi} from 'vitest';
import {resultsFixture,resultEventIds} from './fixtures/recurring-results';
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session-only'})})}));
import {GET,PATCH} from '@/app/api/events/[id]/execution/route';
import {attributeHumanWrite} from '@/server/human-attribution-writer';
import {getSharedDocument} from '@/server/house-store';
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()});

function setup(fault?:'other-action'|'same-action'|'lost-response'|'malformed-receipt'|'denied-write'){
 vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic_not_a_credential');
 const actor={id:'synthetic-editor',user_code:'81',display_name:'Synthetic Editor',role:'Owner',active:true,created_at:'2026-01-01',pin_hash:'synthetic',pin_salt:'synthetic'};
 let state=resultsFixture(),revision=10,writes=0;
 const eventId=resultEventIds[1],action=structuredClone(state.eventPlans[1].departmentWork![0]);
 state.people=[{id:'synthetic-person',authUserId:actor.id,userCode:'81',name:actor.display_name,active:true,primaryFunction:'Activities',functions:[],phone:'',availability:'',notes:''}];
 const before=structuredClone(state);
 vi.stubGlobal('fetch',async(input:string,init?:RequestInit)=>{
  const url=new URL(input),resource=url.pathname.split('/').at(-1)!;
  await Promise.resolve();
  if(resource==='houseos_sessions')return Response.json([{expires_at:'2099-01-01',user:actor}]);
  if(resource==='houseos_users')return Response.json([actor]);
  if(resource==='houseos_shared_documents')return Response.json(url.searchParams.get('scope')==='eq.access'?[]:[{scope:'tools',state_json:state,revision,updated_at:'2026-01-01',updated_by:'Synthetic'}]);
  expect(resource).toBe('houseos_save_shared_document');writes++;
  const body=JSON.parse(String(init!.body));expect(body.p_scope).toBe('tools');
  if(writes===1&&(fault==='other-action'||fault==='same-action')){
   if(fault==='other-action')state.eventPlans[0].departmentWork![0].observation='Other confirmed work';
   else state.eventPlans[1].departmentWork![0].observation='Newer same-action work';
   revision++;
  }
  if(body.p_expected_revision!==revision)return Response.json({ok:false,current:{scope:'tools',state,revision}});
  if(fault==='denied-write')return Response.json({message:'Synthetic write unavailable'},{status:403});
  state=body.p_state;revision++;
  if(fault==='lost-response')throw new TypeError('Synthetic lost response after commit');
  return Response.json(fault==='malformed-receipt'?{ok:true,document:{scope:'tools',state,revision:revision-1}}:{ok:true,document:{scope:'tools',state,revision,updatedAt:'2026-01-01',updatedBy:actor.display_name}});
 });
 const context=()=>({params:Promise.resolve({id:eventId})});
 const save=()=>PATCH(new Request('https://synthetic.invalid/',{method:'PATCH',body:JSON.stringify({actionId:action.id,expectedAction:action,patch:{status:'DONE',observation:'Synthetic confirmed completion'}})}),context());
 const read=async()=>{const response=await GET(new Request('https://synthetic.invalid/'),context());expect(response.status).toBe(200);return response.json()};
 return{save,read,before,state:()=>state,revision:()=>revision,writes:()=>writes};
}

describe('Event checklist targeted atomic writer',()=>{
 it('retries only a confirmed CAS conflict and retains independently saved work',async()=>{
  const h=setup('other-action'),canonical=(await getSharedDocument('tools'))!.state as typeof h.before;expect((await h.save()).status).toBe(200);expect(h.writes()).toBe(2);
  const saved=await h.read();expect(saved.plan.departmentWork[0].status).toBe('DONE');
  expect(h.state().eventPlans[0].departmentWork![0].observation).toBe('Other confirmed work');
  expect(h.state().people).toEqual(h.before.people);expect(h.state().standards).toEqual(canonical.standards);
  expect(h.state().eventPlans[1].performance).toEqual(h.before.eventPlans[1].performance);
 });
 it('does not overwrite a newer same-action edit after an atomic conflict',async()=>{
  const h=setup('same-action');expect((await h.save()).status).toBe(409);expect(h.writes()).toBe(1);
  expect((await h.read()).plan.departmentWork[0].observation).toBe('Newer same-action work');
 });
 it('does not replay a duplicate original action or create another revision',async()=>{
  const h=setup();expect((await h.save()).status).toBe(200);expect((await h.save()).status).toBe(409);
  expect(h.writes()).toBe(1);expect(h.revision()).toBe(11);expect((await h.read()).plan.departmentWork[0].status).toBe('DONE');
 });
 it.each(['lost-response','malformed-receipt'] as const)('leaves %s unconfirmed without automatic write replay; canonical reopening reveals the committed truth',async fault=>{
  const h=setup(fault);if(fault==='lost-response')expect((await h.save()).status).toBe(503);
  else await expect(h.save()).rejects.toThrow('Canonical checklist save receipt is unconfirmed.');
  expect(h.writes()).toBe(1);
  expect((await h.read()).plan.departmentWork[0].status).toBe('DONE');expect(h.revision()).toBe(11);
  expect((await h.save()).status).toBe(409);expect(h.writes()).toBe(1);
 });
 it('does not claim a successful save or replay when managed storage refuses the write',async()=>{
  const h=setup('denied-write');await expect(h.save()).rejects.toThrow('Synthetic write unavailable');expect(h.writes()).toBe(1);
  expect(h.state()).toEqual(h.before);expect(h.revision()).toBe(10);
 });
});

it('indexed checklist attribution is byte-identical to the existing writer, including duplicate IDs and historical actors',()=>{
 const actor={actorUserId:'new',actorName:'New actor',actorUserCode:'81',actorRole:'Owner'};
 const old={...actor,actorUserId:'old',actorName:'Original actor'};
 const before={...resultsFixture(),exportHistory:[{id:'duplicate',generatedBy:'Original actor',humanAttribution:{generatedBy:old}},{id:'duplicate',generatedBy:'Second record'}],mixed:[null,'legacy',{id:0,actor:'Zero'},{recordedBy:'Original actor',recordedAt:'2026-01-01'}]};
 const submitted=structuredClone(before);submitted.eventPlans[1].departmentWork![0].status='DONE';
 submitted.exportHistory.reverse();submitted.exportHistory[0].humanAttribution={generatedBy:actor};
 expect(JSON.stringify(attributeHumanWrite('tools',before,submitted,actor,true))).toBe(JSON.stringify(attributeHumanWrite('tools',before,submitted,actor)));
});
