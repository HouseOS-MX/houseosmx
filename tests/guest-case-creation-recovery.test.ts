import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({read:vi.fn(),save:vi.fn(),reconcile:vi.fn(),event:vi.fn(),source:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:(scope:string)=>scope==='house'?m.read(scope):Promise.resolve(null),saveSharedDocument:m.save,
 commitGuestSafety:(before:{revision:number},state:unknown,alert:{state:{active:unknown[]}},user:{displayName:string})=>{
  expect(alert.state.active).toHaveLength(1);
  return m.save('house',state,before.revision,user.displayName);
 }}));
vi.mock('@/server/requirement-engine',()=>({reconcileRequirements:m.reconcile}));
vi.mock('@/server/binding-store',()=>({appendOperationalEvent:m.event,appendOperationalEventOnce:m.event}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsToday:m.source}));
import {createGuestCase,createGuestConductCase,GuestCaseFollowUpPending} from '@/server/guest-case-service';
import type {GuestCase} from '@/domain/types';
const user={id:'synthetic-author',displayName:'Synthetic operator'} as never;
const conduct={reservationID:'SYN-R',offense:'AGGRESSION_OR_THREATS' as const,detail:'Synthetic observable facts',occurredAt:'2026-11-11T19:55:00Z'};
const request={requestId:'11111111-1111-4111-8111-111111111111',guest:'Synthetic Guest',reservationID:'SYN-R',category:'Request',severity:'medium' as const,detail:'Synthetic request',guestOwner:'Reception',opsOwner:'Reception'};
let doc:{revision:number;state:{operatingDate:string;guestCases:GuestCase[]}},events:Map<string,unknown>;
beforeEach(()=>{vi.resetAllMocks();events=new Map();doc={revision:2,state:{operatingDate:'2026-11-11',guestCases:[]}};m.read.mockImplementation(async()=>structuredClone(doc));m.save.mockImplementation(async(_scope,state,revision)=>{if(doc.revision!==revision)return{ok:false};doc={revision:revision+1,state};return{ok:true};});m.reconcile.mockResolvedValue([]);m.event.mockImplementation(async e=>{if(!events.has(e.id))events.set(e.id,e);return events.get(e.id)});m.source.mockResolvedValue({data:{inHouse:[{reservationID:'SYN-R',guestName:'Synthetic canonical guest',status:'checked_in'}]}});});
it.each(['conduct','request'])('explicitly reports saved %s plus pending reconciliation; identical retry repairs it without another case',async kind=>{
 const create=()=>kind==='conduct'?createGuestConductCase(conduct,user):createGuestCase(request,user);
 m.reconcile.mockRejectedValueOnce(new Error('Synthetic unavailable follow-up'));
 const error=await create().catch(e=>e);expect(error).toBeInstanceOf(GuestCaseFollowUpPending);expect(error.caseRecord.id).toBe(doc.state.guestCases[0].id);expect(doc.state.guestCases).toHaveLength(1);expect(events.size).toBe(0);
 const original=structuredClone(doc.state.guestCases[0]),saved=await create();expect(saved).toEqual(original);expect(doc.state.guestCases).toEqual([original]);expect(m.save).toHaveBeenCalledOnce();expect(events.size).toBe(kind==='conduct'?2:1);
 await create();expect(events.size).toBe(kind==='conduct'?2:1);expect(doc.state.guestCases).toHaveLength(1);
});
it('repairs a missing creation audit on the existing Conduct duplicate path and preserves both original clocks',async()=>{
 m.event.mockRejectedValueOnce(new Error('Synthetic audit unavailable'));const error=await createGuestConductCase(conduct,user).catch(e=>e);expect(error).toBeInstanceOf(GuestCaseFollowUpPending);
 const original=structuredClone(doc.state.guestCases[0]);await createGuestConductCase(conduct,user);expect(doc.state.guestCases).toEqual([original]);expect(original.conduct?.occurredAt).toBe('2026-11-11T19:55:00.000Z');expect(events.size).toBe(2);
});
it('completes missing management audit after creation receipt succeeded without duplicating that receipt',async()=>{
 m.event.mockImplementationOnce(async e=>{events.set(e.id,e);return e}).mockRejectedValueOnce(new Error('Synthetic management audit failed'));
 await expect(createGuestConductCase(conduct,user)).rejects.toBeInstanceOf(GuestCaseFollowUpPending);expect(events.size).toBe(1);await createGuestConductCase(conduct,user);expect(events.size).toBe(2);expect(doc.state.guestCases).toHaveLength(1);
});
it('retries a lost House response using the same request identity and canonical saved record',async()=>{
 m.save.mockImplementationOnce(async(_scope,state,revision)=>{doc={revision:revision+1,state};throw new Error('Synthetic lost response')});await expect(createGuestCase(request,user)).rejects.toThrow('lost response');const original=structuredClone(doc.state.guestCases[0]);expect(await createGuestCase(request,user)).toEqual(original);expect(doc.state.guestCases).toHaveLength(1);expect(m.save).toHaveBeenCalledOnce();
});
it('does not collapse distinct occurrence times or distinct generic requests',async()=>{
 const a=await createGuestConductCase(conduct,user),b=await createGuestConductCase({...conduct,occurredAt:'2026-11-11T20:59:00Z'},user);expect(a.id).not.toBe(b.id);await createGuestCase(request,user);await createGuestCase({...request,requestId:'22222222-2222-4222-8222-222222222222'},user);expect(doc.state.guestCases).toHaveLength(4);
});
it('an authorized retry by another operator preserves the reporter and attributes the late audit to the actual retrying operator',async()=>{m.reconcile.mockRejectedValueOnce(new Error('Synthetic unavailable'));await expect(createGuestConductCase(conduct,user)).rejects.toBeInstanceOf(GuestCaseFollowUpPending);const original=structuredClone(doc.state.guestCases[0]),other={id:'synthetic-other',displayName:'Other authorized operator'} as never;await createGuestConductCase(conduct,other);expect(doc.state.guestCases).toEqual([original]);expect([...events.values()][0]).toMatchObject({actor:'Other authorized operator',personId:'synthetic-other',payload:{reportingActor:{id:'synthetic-author',displayName:'Synthetic operator'},occurredAt:original.conduct?.occurredAt}});});
it('same generic request identity cannot be reused with altered facts',async()=>{await createGuestCase(request,user);await expect(createGuestCase({...request,detail:'Different facts'},user)).rejects.toThrow('different facts');expect(doc.state.guestCases).toHaveLength(1);});
it('concurrent matching submissions converge, retaining unrelated case and House fields',async()=>{
 doc.state={...doc.state,guestCases:[{id:'SYN-EXISTING',detail:'Unchanged'} as GuestCase],...{sentinel:{history:'preserved'}}};const original=structuredClone(doc.state.guestCases[0]);const[a,b]=await Promise.all([createGuestCase(request,user),createGuestCase(request,user)]);expect(a.id).toBe(b.id);expect(doc.state.guestCases).toHaveLength(2);expect(doc.state.guestCases[1]).toEqual(original);expect((doc.state as any).sentinel).toEqual({history:'preserved'});
});
it('no durable House save is never described as persisted or followed by an audit',async()=>{m.save.mockRejectedValue(new Error('Synthetic write denied'));await expect(createGuestConductCase(conduct,user)).rejects.toThrow('write denied');expect(doc.state.guestCases).toHaveLength(0);expect(events.size).toBe(0);expect(m.reconcile).not.toHaveBeenCalled();});
