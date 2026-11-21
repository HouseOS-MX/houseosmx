import {afterEach,expect,it,vi} from 'vitest';
import {managedExecutionFixture} from './fixtures/event-execution-managed';
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session-only'})})}));
import {GET,PATCH} from '@/app/api/events/[id]/execution/route';
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()});

it('saves and independently reads one bounded occurrence without moving the complete Tools document',async()=>{
 const h=managedExecutionFixture(),context={params:Promise.resolve({id:h.eventId})};
 const response=await PATCH(new Request('https://synthetic.invalid/',{method:'PATCH',body:JSON.stringify({actionId:h.action.id,expectedAction:h.action,patch:{status:'DONE',observation:'Synthetic completed setup'}})}),context);
 expect(response.status).toBe(200);const receipt=await response.json();expect(h.writes()).toBe(1);expect(h.toolsReads()).toBe(0);expect(h.projectionReads()).toBe(1);expect(h.calls).toHaveLength(4);
 const confirmed=await (await GET(new Request('https://synthetic.invalid/'),context)).json();
 expect(confirmed.plan).toEqual(receipt.plan);expect(confirmed.revision).toBe(11);
 expect(confirmed.plan.departmentWork[0]).toMatchObject({status:'DONE',observation:'Synthetic completed setup',observedBy:h.actor.display_name,humanAttribution:{observedBy:{actorUserId:h.actor.id,actorPersonId:'synthetic-person'}}});
 expect(h.state().eventPlans[0]).toEqual(h.before.eventPlans[0]);expect(h.state().people).toEqual(h.before.people);expect(h.state().standards).toEqual(h.before.standards);
 expect(h.state().eventPlans[1].performance).toEqual(h.before.eventPlans[1].performance);expect(h.state().eventPlans[1].debrief).toEqual(h.before.eventPlans[1].debrief);
 expect(h.writes()).toBe(1);expect(h.projectionReads()).toBe(2);expect(h.toolsReads()).toBe(0);expect(h.calls).toHaveLength(7);
 expect(Object.keys(confirmed).sort()).toEqual(['event','ok','plan','revision']);
});
