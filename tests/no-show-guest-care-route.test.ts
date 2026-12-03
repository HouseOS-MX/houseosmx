import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({allowed:true,property:true,cases:[] as any[],requirements:[] as any[],house:vi.fn(),saved:vi.fn(),readRequirements:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'SYNTHETIC'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:async()=>({id:'SYNTHETIC',active:true}),getSharedDocument:m.house}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>({permissions:m.allowed?'ALL':[],properties:m.property?'ALL':[]}),permissionDenied:()=>Response.json({ok:false},{status:403})}));
vi.mock('@/server/binding-store',()=>({listAllRequirements:m.readRequirements}));
vi.mock('@/server/guest-case-service',()=>({listGuestCases:async()=>m.cases}));
vi.mock('@/server/canonical-data',()=>({readCanonicalData:m.saved}));
vi.mock('@/server/action-timing',()=>({withActionTiming:(f:any)=>f()}));
vi.mock('@/server/human-attribution-context',()=>({withHumanAttribution:(f:any)=>f}));
import {GET as getCaseQueue} from '@/app/api/guest-care/route';
const GET=()=>getCaseQueue(new Request('http://localhost/api/guest-care'));
beforeEach(()=>{m.allowed=true;m.property=true;m.cases=[];m.requirements=[];m.readRequirements.mockReset().mockImplementation(async()=>m.requirements);m.house.mockReset();m.saved.mockReset();m.house.mockResolvedValue({state:{operatingDate:'2026-11-25'}});m.saved.mockResolvedValue(null);});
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

it('opens one linked case and independently preserves ordinary receipt reads',async()=>{
 const target={id:'SYN-TARGET',category:'Service',status:'RESOLVED'};
 m.cases=[{id:'UNRELATED',category:'No-show'},target];
 m.requirements=[{sourceRef:'other',guestCaseId:target.id,status:'ASSIGNED'}];
 const response=await getCaseQueue(new Request('http://localhost/api/guest-care?caseId=SYN-TARGET&view=detail'));
 const body=await response.json();
 expect(response.status).toBe(200);
 expect(body).toMatchObject({caseRecord:target,queueEntry:{sourceRef:target.id,treatment:'ACTIVE'},conductCapabilities:{level1:true}});
 expect(body).not.toHaveProperty('cases');expect(body).not.toHaveProperty('queue');
 expect(m.readRequirements).toHaveBeenCalledExactlyOnceWith({propertyId:'8335835769864192',linkedGuestCaseId:target.id});
 expect(m.saved).not.toHaveBeenCalled();
 m.readRequirements.mockClear();
 const receipt=await (await getCaseQueue(new Request('http://localhost/api/guest-care?caseId=SYN-TARGET'))).json();
 expect(receipt).toEqual({ok:true,propertyId:'8335835769864192',caseRecord:target});expect(m.readRequirements).not.toHaveBeenCalled();
});
it('keeps linked obligation failures distinct from a missing or ambiguous identity',async()=>{
 const url=new Request('http://localhost/api/guest-care?caseId=SYN&view=detail');
 const target={id:'SYN',category:'Service',status:'RESOLVED'};
 expect((await getCaseQueue(url)).status).toBe(404);
 m.cases=[target,target];expect((await getCaseQueue(url)).status).toBe(409);expect(m.readRequirements).not.toHaveBeenCalled();
 m.cases=[target];m.readRequirements.mockRejectedValueOnce(new Error('Unavailable'));expect((await getCaseQueue(url)).status).toBe(503);
 m.allowed=false;expect((await getCaseQueue(url)).status).toBe(403);expect(m.readRequirements).toHaveBeenCalledTimes(1);
});
