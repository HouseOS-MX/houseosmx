import {beforeEach,expect,it,vi} from 'vitest';
import {resultsFixture,resultEventIds} from './fixtures/recurring-results';
const source=vi.hoisted(()=>({read:vi.fn(),queue:vi.fn(),history:vi.fn(),bar:vi.fn(),user:null as any,profile:null as any}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session'})})}));
vi.mock('@/server/house-store',()=>({getSharedDocument:source.read,readSharedDocumentFields:vi.fn(),sessionUser:async()=>source.user}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>source.profile}));
vi.mock('@/server/requirement-engine',()=>({getRequirementQueue:source.queue}));
vi.mock('@/server/binding-store',()=>({listOperationalEvents:source.history}));
vi.mock('@/server/event-night-bar-revenue',()=>({getEventNightBarRevenue:source.bar}));
import {GET} from '@/app/api/events/[id]/command/route';
let state:ReturnType<typeof resultsFixture>;
const id=resultEventIds[0],params=()=>({params:Promise.resolve({id})});
const read=(query='')=>GET(new Request('https://synthetic.invalid/api/events/'+id+'/command'+query),params());
const deferred=<T,>()=>{let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>{resolve=r});return{resolve,promise}};
beforeEach(()=>{
 vi.clearAllMocks();state=resultsFixture();source.user={id:'synthetic-owner',userCode:'81',displayName:'Synthetic Owner',role:'Owner',active:true};source.profile={permissions:'ALL',properties:['8335835769864192']};
 source.read.mockImplementation(async()=>({scope:'tools',revision:20,updatedAt:'2026-11-27T10:00:00Z',state}));source.queue.mockResolvedValue([]);source.history.mockResolvedValue([]);source.bar.mockImplementation(async(event:any)=>({state:'UNKNOWN',basis:'NET_FINISHED_ORDER_SALES',serviceDate:event.date,explanation:'Synthetic canonical report unavailable'}));
});
it('hard-gates the editable brief at ONE Tools read and zero supporting-source/history reads',async()=>{
 const forever=new Promise(()=>{});source.queue.mockReturnValue(forever);source.history.mockReturnValue(forever);source.bar.mockReturnValue(forever);
 const response=await read('?view=brief'),core=await response.json();expect(response.status).toBe(200);expect(source.read).toHaveBeenCalledExactlyOnceWith('tools');for(const dep of [source.queue,source.history,source.bar])expect(dep).not.toHaveBeenCalled();expect(core.plan).toEqual(state.eventPlans[0]);expect(core.event).toEqual(state.calendarEvents[0]);expect(core).not.toHaveProperty('history');expect(core).not.toHaveProperty('requirements');expect(core).not.toHaveProperty('nightBarRevenue');expect(new TextEncoder().encode(JSON.stringify(core)).byteLength).toBeLessThan(8192);
});
it('keeps the legacy full API and its late access recheck, while demonstrating its held-source critical path',async()=>{
 const held=deferred<any[]>();source.history.mockReturnValue(held.promise);let completed=false;const full=read().then(response=>{completed=true;return response});await vi.waitFor(()=>expect(source.history).toHaveBeenCalledTimes(1));expect(completed).toBe(false);expect(source.read).toHaveBeenCalledTimes(2);held.resolve([]);const response=await full;expect(response.status).toBe(200);expect(await response.json()).toMatchObject({plan:state.eventPlans[0],history:[],requirements:[],requirementsState:'AVAILABLE'});
 source.read.mockClear();source.read.mockImplementationOnce(async()=>({revision:20,state})).mockImplementationOnce(async()=>({revision:20,state:{...state,calendarEvents:state.calendarEvents.map(event=>({...event,eventLeadPersonId:'other'})),people:[]}}));source.profile={permissions:['EVENT_CHECKLIST_EXECUTE'],properties:['8335835769864192']};state.people=[{id:'lead',authUserId:source.user.id,userCode:'81',name:'Synthetic Lead',active:true,primaryFunction:'Activities',functions:[],phone:''}];state.calendarEvents[0].eventLeadPersonId='lead';expect((await read()).status).toBe(403);
});
it('starts supporting readers together AFTER core, with one additional Tools read and no implicit history',async()=>{
 const core=await(await read('?view=brief')).json(),heldRequirements=deferred<any[]>(),heldBar=deferred<any>();source.queue.mockReturnValue(heldRequirements.promise);source.bar.mockReturnValue(heldBar.promise);
 const pending=read('?view=brief-context&contextVersion='+core.contextVersion);await vi.waitFor(()=>{expect(source.queue).toHaveBeenCalledTimes(1);expect(source.bar).toHaveBeenCalledTimes(1)});expect(source.read).toHaveBeenCalledTimes(2);expect(source.history).not.toHaveBeenCalled();heldRequirements.resolve([]);heldBar.resolve({state:'UNKNOWN',basis:'NET_FINISHED_ORDER_SALES',serviceDate:core.event.date,explanation:'Synthetic unavailable'});expect(await(await pending).json()).toMatchObject({contextVersion:core.contextVersion,eventId:id,planId:core.plan.id,date:core.event.date,requirements:[],requirementCounts:{open:0}});
});
it('reads history only for the explicitly selected current occurrence, without Bar or Requirements work',async()=>{
 const query='?view=history&date='+state.calendarEvents[0].date+'&planId='+state.eventPlans[0].id+'&minimumRevision=20';const response=await read(query);expect(response.status).toBe(200);expect(source.history).toHaveBeenCalledExactlyOnceWith({entityType:'EVENT',entityId:id,limit:250});expect(source.read).toHaveBeenCalledTimes(1);expect(source.queue).not.toHaveBeenCalled();expect(source.bar).not.toHaveBeenCalled();
});
it.each(['actor','date','plan','permission'] as const)('rejects a mixed supporting reference after %s changes, before reading any supporting source',async change=>{
 const core=await(await read('?view=brief')).json();if(change==='actor')source.user={...source.user,id:'synthetic-other-owner'};if(change==='date')state.calendarEvents[0].date='2026-10-09';if(change==='plan')state.eventPlans[0].notes='Newer confirmed work';if(change==='permission')source.profile={...source.profile,permissions:['EVENTS_VIEW']};
 expect((await read('?view=brief-context&contextVersion='+core.contextVersion)).status).toBe(409);expect(source.queue).not.toHaveBeenCalled();expect(source.bar).not.toHaveBeenCalled();
});
it('does not invalidate an unchanged selected brief merely because unrelated Tools work advanced',async()=>{
 const core=await(await read('?view=brief')).json();state.eventPlans[1].notes='Independent saved change';source.read.mockImplementation(async()=>({scope:'tools',revision:21,state}));expect((await read('?view=brief-context&contextVersion='+core.contextVersion)).status).toBe(200);
});
it('uses the same canonical explicit lead binding for access, editing and execution without names or codes granting authority',async()=>{
 source.profile={permissions:['EVENT_CHECKLIST_EXECUTE'],properties:['8335835769864192']};state.people=[{id:'lead',authUserId:source.user.id,userCode:'81',name:'Synthetic Lead',active:true,primaryFunction:'Activities',functions:[],phone:''}];state.calendarEvents[0].eventLeadPersonId='lead';expect(await(await read('?view=brief')).json()).toMatchObject({canEditDebrief:true,canExecuteAssignedActions:true});
 state.people[0].authUserId=undefined;expect((await read('?view=brief')).status).toBe(403);
});
it.each(['unauthenticated','property','inactive-lead'] as const)('does not disclose a new brief when %s',async cause=>{
 if(cause==='unauthenticated')source.user=null;if(cause==='property')source.profile={...source.profile,properties:['other']};if(cause==='inactive-lead'){source.profile={permissions:[],properties:['8335835769864192']};state.people=[{id:'lead',authUserId:source.user.id,name:'Synthetic Lead',active:false,primaryFunction:'Activities',functions:[],phone:''}];state.calendarEvents[0].eventLeadPersonId='lead';}
 const response=await read('?view=brief');expect(response.status).toBe(cause==='unauthenticated'?401:403);expect(source.queue).not.toHaveBeenCalled();expect(source.history).not.toHaveBeenCalled();if(cause!=='inactive-lead')expect(source.read).not.toHaveBeenCalled();
});
it.each(['duplicate-event','duplicate-plan','foreign-plan-id','invalid-date','missing-plans'] as const)('fails closed on malformed selected source: %s',async cause=>{
 if(cause==='duplicate-event')state.calendarEvents.push(structuredClone(state.calendarEvents[0]));if(cause==='duplicate-plan')state.eventPlans.push(structuredClone(state.eventPlans[0]));if(cause==='foreign-plan-id')state.eventPlans[1].id=state.eventPlans[0].id;if(cause==='invalid-date')state.calendarEvents[0].date='2026-02-30';if(cause==='missing-plans')(state as any).eventPlans=null;expect((await read('?view=brief')).status).toBe(503);expect(source.history).not.toHaveBeenCalled();
});
it('keeps supporting sources unavailable rather than inventing empty/ready or a Bar amount',async()=>{
 const core=await(await read('?view=brief')).json();source.queue.mockRejectedValue(Error('Synthetic source unavailable'));source.bar.mockRejectedValue(Error('Synthetic report unavailable'));const response=await read('?view=brief-context&contextVersion='+core.contextVersion),body=await response.json();expect(response.status).toBe(200);expect(body).toMatchObject({requirements:null,requirementsState:'UNAVAILABLE',requirementCounts:null,nightBarRevenue:{state:'UNKNOWN'}});expect(body.nightBarRevenue.fact).toBeUndefined();
});
it.each(['?view=brief&extra=true','?view=brief&view=history','?view=brief-context&contextVersion=bad','?view=history&date=2026-10-08&planId=x&minimumRevision=0'] as const)('rejects invalid query before a Tools read: %s',async query=>{expect((await read(query)).status).toBe(400);expect(source.read).not.toHaveBeenCalled()});
