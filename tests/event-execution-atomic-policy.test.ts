import {afterEach,expect,it,vi} from 'vitest';
import {managedExecutionFixture} from './fixtures/event-execution-managed';
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session-only'})})}));
import {GET,PATCH} from '@/app/api/events/[id]/execution/route';
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()});

it.each([
 {permissions:'ROLE_DEFAULT',properties:'ALL',status:200},
 {permissions:['EVENT_EDIT'],properties:'ALL',status:403},
 {permissions:['EVENT_EDIT','EVENT_PUBLISH'],properties:['8335835769864192'],status:200},
 {permissions:'ALL',properties:[],status:403},
 {permissions:['EVENT_CHECKLIST_EXECUTE'],properties:'ALL',status:403},
 {permissions:[],properties:'ALL',status:403},
 {permissions:[null],properties:'ALL',status:503},
] as const)('uses the current canonical permission/property assignment without widening published Event access: %j',async test=>{
 const h=managedExecutionFixture(),fetcher=globalThis.fetch;
 vi.stubGlobal('fetch',async(input:string,init?:RequestInit)=>{const r=await fetcher(input,init);if(String(input).includes('/houseos_get_event_execution')){const p=await r.json();p.assignment={permissions:test.permissions,properties:test.properties};return Response.json(p);}return r;});
 const response=await GET(new Request('https://synthetic.invalid/'),{params:Promise.resolve({id:h.eventId})});expect(response.status).toBe(test.status);expect(h.writes()).toBe(0);expect(h.toolsReads()).toBe(0);
 if(test.status===200)expect(Object.keys(await response.json()).sort()).toEqual(['event','ok','plan','revision']);
});

it('fails closed rather than falling back to full-document writes when the new storage contract is unavailable',async()=>{
 const h=managedExecutionFixture(),fetcher=globalThis.fetch;
 vi.stubGlobal('fetch',async(input:string,init?:RequestInit)=>{if(String(input).includes('/houseos_get_event_execution'))throw new TypeError('Synthetic missing/unavailable execution storage');return fetcher(input,init)});
 const response=await PATCH(new Request('https://synthetic.invalid/',{method:'PATCH',body:JSON.stringify({actionId:h.action.id,expectedAction:h.action,patch:{status:'DONE'}})}),{params:Promise.resolve({id:h.eventId})});
 expect(response.status).toBe(503);expect(h.writes()).toBe(0);expect(h.toolsReads()).toBe(0);expect(h.state()).toEqual(h.before);
});
