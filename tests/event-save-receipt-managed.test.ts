import {afterEach,expect,it,vi} from 'vitest';
import {randomUUID} from 'node:crypto';
import {resultsFixture,resultEventIds} from './fixtures/recurring-results';
import {eventResultsSnapshot} from '@/domain/event-results-draft';
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session'})})}));
import {PATCH} from '@/app/api/events/[id]/command/route';
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()});
it.each(['normal','lost-response','unrelated-conflict'] as const)('uses the existing managed atomic receipt transaction without blind replay: %s',async fault=>{
 vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic_not_a_credential');
 const actor={id:'synthetic-editor',user_code:'81',display_name:'Synthetic Editor',role:'Owner',active:true,created_at:'2026-01-01',pin_hash:'synthetic',pin_salt:'synthetic'};
 let state=resultsFixture(),revision=10,writes=0;const receipts:any[]=[];
 state.people=[{id:'synthetic-person',authUserId:actor.id,userCode:'81',name:actor.display_name,active:true,primaryFunction:'Activities',functions:[],phone:'',availability:'',notes:''}];
 const original=structuredClone(state),p=state.eventPlans[1],body={requestId:randomUUID(),occurrenceDate:state.calendarEvents[1].date,results:{...eventResultsSnapshot(p),debrief:{...p.debrief!,worked:'Synthetic managed saved learning'}},expectedResults:eventResultsSnapshot(p)};
 vi.stubGlobal('fetch',async(input:string,init?:RequestInit)=>{
  const url=new URL(input),resource=url.pathname.split('/').at(-1)!;expect(url.hostname).toBe('synthetic.invalid');
  if(resource==='houseos_sessions')return Response.json([{expires_at:'2099-01-01',user:actor}]);
  if(resource==='houseos_users')return Response.json([actor]);
  if(resource==='houseos_shared_documents')return Response.json(url.searchParams.get('scope')==='eq.access'?[]:[{scope:'tools',state_json:state,revision,updated_at:'2026-01-01',updated_by:'Synthetic'}]);
  if(resource==='houseos_operational_events'){expect(url.searchParams.get('entity_id')).toBe(`eq.${body.requestId}`);return Response.json(receipts)}
  if(resource==='houseos_audit_ledger')return Response.json(null);
  expect(resource).toBe('houseos_commit_shared_documents');writes++;const command=JSON.parse(String(init!.body));expect(command.p_events).toHaveLength(1);expect(command.p_writes).toHaveLength(1);expect(command.p_writes[0].scope).toBe('tools');expect(command.p_events[0].id).toBe(`event-save:${body.requestId}`);
  if(fault==='unrelated-conflict'&&writes===1){state.eventPlans[0].notes='Independent managed edit';revision++;return Response.json({ok:false})}
  expect(command.p_writes[0].expectedRevision).toBe(revision);state=command.p_writes[0].state;revision++;const event=command.p_events[0];receipts.push({id:event.id,occurred_at:event.occurredAt,property_id:event.propertyId,event_type:event.eventType,source:event.source,entity_type:event.entityType,entity_id:event.entityId,actor:event.actor,payload_json:event.payload});
  if(fault==='lost-response')throw new TypeError('Synthetic response lost after atomic commit');
  return Response.json({ok:true,documents:[{scope:'tools',state,revision,updatedAt:'2026-01-01',updatedBy:actor.display_name}]});
 });
 const save=()=>PATCH(new Request('https://synthetic.invalid/',{method:'PATCH',body:JSON.stringify(body)}),{params:Promise.resolve({id:resultEventIds[1]})});
 expect((await save()).status).toBe(fault==='lost-response'?503:200);expect(writes).toBe(fault==='unrelated-conflict'?2:1);const after=JSON.stringify(state),confirmedRevision=revision;
 expect((await save()).status).toBe(200);expect(writes).toBe(fault==='unrelated-conflict'?2:1);expect(JSON.stringify(state)).toBe(after);expect(revision).toBe(confirmedRevision);expect(receipts).toHaveLength(1);
 expect(state.eventPlans[1].debrief!.worked).toBe('Synthetic managed saved learning');expect(state.eventPlans[1].departmentWork).toEqual(original.eventPlans[1].departmentWork);expect(state.standards).toEqual(original.standards);if(fault==='unrelated-conflict')expect(state.eventPlans[0].notes).toBe('Independent managed edit');
});
