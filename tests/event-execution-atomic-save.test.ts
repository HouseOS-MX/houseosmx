import {afterEach,describe,expect,it,vi} from 'vitest';
import {resultsFixture} from './fixtures/recurring-results';
import {managedExecutionFixture,type ManagedExecutionFault} from './fixtures/event-execution-managed';
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session-only'})})}));
import {GET,PATCH} from '@/app/api/events/[id]/execution/route';
import {attributeHumanWrite} from '@/server/human-attribution-writer';
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()});

function setup(fault?:ManagedExecutionFault){
 const h=managedExecutionFixture(fault),context=()=>({params:Promise.resolve({id:h.eventId})});
 const save=()=>PATCH(new Request('https://synthetic.invalid/',{method:'PATCH',body:JSON.stringify({actionId:h.action.id,expectedAction:h.action,patch:{status:'DONE',observation:'Synthetic confirmed completion'}})}),context());
 const read=async()=>{const response=await GET(new Request('https://synthetic.invalid/'),context());expect(response.status).toBe(200);return response.json()};
 return{...h,save,read};
}

describe('Event checklist targeted atomic writer',()=>{
 it('merges independently saved work without retrying a complete document write',async()=>{
  const h=setup('other-action');expect((await h.save()).status).toBe(200);expect(h.writes()).toBe(1);
  const saved=await h.read();expect(saved.plan.departmentWork[0].status).toBe('DONE');
  expect(h.state().eventPlans[0].departmentWork![0].observation).toBe('Other confirmed work');
  expect(h.state().people).toEqual(h.before.people);expect(h.state().standards).toEqual(h.before.standards);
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
