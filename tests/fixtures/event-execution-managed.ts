import {vi,expect} from 'vitest';
import {resultsFixture,resultEventIds} from './recurring-results';
import {sameEventResults} from '@/domain/event-results-draft';
export type ManagedExecutionFault='other-action'|'same-action'|'lost-response'|'malformed-receipt'|'denied-write';
/** Transport fault fixture. Actual SQL/RLS/concurrency is separately tested on real PostgreSQL/PostgREST. */
export function managedExecutionFixture(fault?:ManagedExecutionFault){
 vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic_not_a_credential');
 const actor={id:'synthetic-editor',user_code:'81',display_name:'Synthetic Editor',role:'Owner',active:true,created_at:'2026-01-01',pin_hash:'synthetic',pin_salt:'synthetic'};
 let state=resultsFixture(),revision=10,writes=0,projectionReads=0,toolsReads=0;
 state.people=[{id:'synthetic-person',authUserId:actor.id,userCode:'81',name:actor.display_name,active:true,primaryFunction:'Activities',functions:[],phone:'',availability:'',notes:''}];
 const eventId=resultEventIds[1],before=structuredClone(state),action=structuredClone(state.eventPlans[1].departmentWork![0]),calls:string[]=[];
 vi.stubGlobal('fetch',async(input:string,init?:RequestInit)=>{
  const url=new URL(input),resource=url.pathname.split('/').at(-1)!;expect(url.hostname).toBe('synthetic.invalid');calls.push(resource);await new Promise(resolve=>setTimeout(resolve,1));
  if(resource==='houseos_sessions')return Response.json([{expires_at:'2099-01-01',user:actor}]);
  if(resource==='houseos_users')return Response.json([actor]);
  if(resource==='houseos_shared_documents'){
   if(url.searchParams.get('scope')==='eq.access')return Response.json([]);
   expect(url.searchParams.get('scope')).toBe('eq.tools');toolsReads++;return Response.json([{scope:'tools',state_json:state,revision,updated_at:'2026-01-01',updated_by:'Synthetic'}]);
  }
  if(resource==='houseos_get_event_execution'){
   projectionReads++;return Response.json({scope:'tools',revision,event:state.calendarEvents[1],plan:state.eventPlans[1],people:state.people,user:{id:actor.id,userCode:actor.user_code,displayName:actor.display_name,role:actor.role,active:actor.active,createdAt:actor.created_at},assignment:null,authority:{userVersion:'1',accessRevision:0}});
  }
  expect(resource).toBe('houseos_commit_event_action');writes++;const body=JSON.parse(String(init!.body));expect(body.p_event_id).toBe(eventId);expect(body.p_user_id).toBe(actor.id);
  if(writes===1&&(fault==='other-action'||fault==='same-action')){if(fault==='other-action')state.eventPlans[0].departmentWork![0].observation='Other confirmed work';else state.eventPlans[1].departmentWork![0].observation='Newer same-action work';revision++;}
  if(!sameEventResults(body.p_expected_action,state.eventPlans[1].departmentWork![0]))return Response.json({ok:false,kind:'ACTION_CONFLICT'});
  if(fault==='denied-write')return Response.json({message:'Synthetic write unavailable'},{status:403});
  const changed=!sameEventResults(body.p_expected_action,body.p_attributed_action);
  state={...state,...(changed?{humanAttribution:{updated:body.p_actor}}:{}),eventPlans:state.eventPlans.map((p,i)=>i===1?{...p,...(changed?{humanAttribution:{...p.humanAttribution,updated:body.p_actor}}:{}),departmentWork:p.departmentWork!.map(a=>a.id===body.p_expected_action.id?body.p_attributed_action:a)}:p)};
  revision++;if(fault==='lost-response')throw new TypeError('Synthetic lost response after commit');
  return Response.json({ok:true,event:state.calendarEvents[1],plan:state.eventPlans[1],revision:fault==='malformed-receipt'?10:revision});
 });
 return{actor,eventId,before,action,calls,state:()=>state,revision:()=>revision,writes:()=>writes,projectionReads:()=>projectionReads,toolsReads:()=>toolsReads};
}
