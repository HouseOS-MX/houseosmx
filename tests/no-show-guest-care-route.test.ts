import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({allowed:true,property:true,cases:[] as any[],requirements:[] as any[],house:vi.fn(),saved:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'SYNTHETIC'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:async()=>({id:'SYNTHETIC',active:true}),getSharedDocument:m.house}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>({permissions:m.allowed?'ALL':[],properties:m.property?'ALL':[]}),permissionDenied:()=>Response.json({ok:false},{status:403})}));
vi.mock('@/server/binding-store',()=>({listAllRequirements:async()=>m.requirements}));
vi.mock('@/server/guest-case-service',()=>({listGuestCases:async()=>m.cases}));
vi.mock('@/server/canonical-data',()=>({readCanonicalData:m.saved}));
vi.mock('@/server/action-timing',()=>({withActionTiming:(f:any)=>f()}));
vi.mock('@/server/human-attribution-context',()=>({withHumanAttribution:(f:any)=>f}));
import {GET as getCaseQueue} from '@/app/api/guest-care/route';
const GET=()=>getCaseQueue(new Request('http://localhost/api/guest-care'));
beforeEach(()=>{m.allowed=true;m.property=true;m.cases=[];m.requirements=[];m.house.mockReset();m.saved.mockReset();m.house.mockResolvedValue({state:{operatingDate:'2026-11-25'}});m.saved.mockResolvedValue(null);});
it.each(['permission','property'])('denies %s before reading case or PMS evidence',async kind=>{m.allowed=kind!=='permission';m.property=kind!=='property';expect((await GET()).status).toBe(403);expect(m.house).not.toHaveBeenCalled();expect(m.saved).not.toHaveBeenCalled();});
it.each([{cases:[]},{cases:[{id:'SYNTHETIC-SERVICE',category:'Service',status:'OPEN'}]}])('keeps unrelated/empty care independent from arrival-only evidence',async({cases})=>{
 m.cases=cases;m.house.mockRejectedValue(new Error('Arrival-only source must not be needed'));m.saved.mockRejectedValue(new Error('Arrival-only source must not be needed'));const response=await GET(),body=await response.json();expect(response.status).toBe(200);expect(body.cases).toEqual(cases);expect(body.conductCapabilities).toMatchObject({report:true,evidence:true});expect(m.house).not.toHaveBeenCalled();expect(m.saved).not.toHaveBeenCalled();
});
it('uses only one saved canonical read, keeps cases on failure and returns no extra roster data',async()=>{
 m.cases=[{id:'SYN',guest:'Synthetic',category:'No-show',status:'OPEN',severity:'medium',noShow:{reservationID:'R',checkIn:'2026-11-24',checkOut:'2026-11-25',sourceStatus:'confirmed',lastObservedAt:'2026-11-25T13:00:00Z'}}];m.saved.mockRejectedValue(new Error('Saved PMS unavailable'));
 const response=await GET(),body=await response.json();expect(response.status).toBe(200);expect(body.cases).toEqual(m.cases);expect(body.queue[0]).toMatchObject({treatment:'ACTIVE',arrivalAssessment:{state:'UNCERTAIN'}});expect(m.saved).toHaveBeenCalledExactlyOnceWith('pms-today','8335835769864192');expect(body).not.toHaveProperty('source');expect(body).not.toHaveProperty('stays');
});
it('keeps authorized cases and original evidence when the optional House day read fails',async()=>{
 m.cases=[{id:'SYN',guest:'Synthetic',category:'No-show',status:'OPEN',severity:'medium',noShow:{reservationID:'R',checkIn:'2026-11-24',checkOut:'2026-11-25',sourceStatus:'confirmed',lastObservedAt:'2026-11-25T13:00:00Z'}}];m.house.mockRejectedValue(new Error('House day unavailable'));
 const response=await GET(),body=await response.json();expect(response.status).toBe(200);expect(body.cases).toEqual(m.cases);expect(body.queue[0]).toMatchObject({treatment:'ACTIVE',arrivalAssessment:{state:'UNCERTAIN',reason:expect.stringContaining('House operating date is unavailable')}});expect(m.saved).toHaveBeenCalledExactlyOnceWith('pms-today','8335835769864192');
});
