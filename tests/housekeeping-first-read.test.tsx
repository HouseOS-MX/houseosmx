import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {useSharedState} from '@/lib/use-shared-state';
import {normalizeCloudbedsWorkRecord,type CloudbedsWorkState} from '@/domain/cloudbeds-work';
import {clearClientSecurity,establishClientSecurity,pauseClientSecurity,scopedClientCacheKey} from '@/lib/client-security-context';
import {sessionReadGuard} from '@/lib/session-read-guard';

vi.mock('@/lib/housekeeping-notifications',()=>({subscribeHousekeepingChanges:()=>()=>{}}));
const user={id:'synthetic-inspector',role:'Reception'},profile={id:'synthetic-inspector',label:'Synthetic inspector',mode:'USER' as const,permissions:['FRONT_DESK_VIEW' as const,'BED_READY_VERIFY' as const],properties:['8335835769864192']};
const day='2026-12-01',scope='housekeeping-'+day,at=day+'T19:31:00Z';
const absent=(name=scope)=>({scope:name,revision:0,state:null,updatedAt:null,updatedBy:null});
const recorded=(revision=3,name=scope)=>({scope:name,revision,state:{bed:{status:'VERIFIED',evidence:[],updatedAt:at,verifier:'Synthetic inspector'}},updatedAt:at,updatedBy:'Synthetic inspector'});
let current:ReturnType<typeof useSharedState<Record<string,CloudbedsWorkState>>>,view:ReactTestRenderer|undefined,storage:Map<string,string>,fetchMock:ReturnType<typeof vi.fn>;
function Probe({name=scope,optIn=true}:{name?:string;optIn?:boolean}){current=useSharedState(name,{},'first-use:'+name,{normalize:normalizeCloudbedsWorkRecord,...(optIn?{readOnlyMissingHousekeeping:true}:{})});return null;}
const mount=async(name=scope,optIn=true)=>{await act(async()=>{view=create(<Probe name={name} optIn={optIn}/>);});};
const focus=async()=>{await act(async()=>{vi.advanceTimersByTime(10000);window.dispatchEvent(new Event('focus'));});};
const writes=()=>fetchMock.mock.calls.filter(([,init])=>init?.method&&init.method!=='GET');
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(at));vi.spyOn(Math,'random').mockReturnValue(0);
 storage=new Map();const win=new EventTarget();Object.assign(win,{setInterval,clearInterval,localStorage:{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)}});
 vi.stubGlobal('window',win);vi.stubGlobal('document',Object.assign(new EventTarget(),{visibilityState:'visible'}));vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 establishClientSecurity(user,profile);fetchMock=vi.fn(async()=>Response.json(absent()));vi.stubGlobal('fetch',sessionReadGuard(fetchMock,'http://house.test'));
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;clearClientSecurity();vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});

it('confirms only absence of saved work at revision zero, with no initialization, actor or invented clock',async()=>{
 await mount();expect(current.state).toEqual({});expect(current.sync.status).toBe('SYNCED');expect(current.sync.revision).toBe(0);expect(current.sync.updatedAt).toBeUndefined();expect(current.sync.updatedBy).toBeUndefined();
 await focus();expect(current.sync.status).toBe('SYNCED');expect(writes()).toHaveLength(0);
});
it.each([
 {scope:'house'}, {revision:1}, {revision:-1}, {revision:0.5}, {updatedAt:at}, {updatedAt:undefined}, {updatedBy:'Synthetic'}, {updatedBy:undefined}, {state:undefined}, {state:[]}, {state:{}},
])('does not turn a malformed or mismatched absence into synchronized empty work: %j',async patch=>{
 fetchMock.mockImplementation(async()=>Response.json({...absent(),...patch}));await mount();expect(current.sync.status).not.toBe('SYNCED');expect(writes()).toHaveLength(0);
});
it.each([401,403,503])('does not initialize or confirm a %s response',async status=>{
 fetchMock.mockImplementation(async()=>Response.json({error:'Unavailable'},{status}));await mount();expect(current.sync.status).toBe(status===503?'OFFLINE':'RESTRICTED');expect(writes()).toHaveLength(0);
});
it.each(['cached','pending','both'])('does not synchronize nonempty %s work after a missing read or metadata-only poll',async kind=>{
 const key=scopedClientCacheKey('first-use:'+scope),retained=recorded().state,pending=JSON.stringify(retained);if(kind!=='pending')storage.set(key,pending);if(kind!=='cached')storage.set(key+':pending:'+scope,pending);
 await mount();expect(current.sync.status).toBe('OFFLINE');if(kind!=='pending')expect(current.state.bed.status).toBe('VERIFIED');if(kind!=='cached')expect(storage.get(key+':pending:'+scope)).toBe(pending);
 await focus();expect(current.sync.status).toBe('OFFLINE');if(kind!=='pending')expect(current.state.bed.status).toBe('VERIFIED');if(kind!=='cached')expect(storage.get(key+':pending:'+scope)).toBe(pending);expect(writes()).toHaveLength(0);
});
it('retains a proven positive work revision and original clock when metadata falls to missing',async()=>{
 fetchMock.mockImplementation(async()=>Response.json(recorded()));await mount();fetchMock.mockImplementation(async()=>Response.json(absent()));await focus();
 expect(current.sync.status).toBe('OFFLINE');expect(current.sync.revision).toBe(3);expect(current.sync.updatedAt).toBe(at);expect(current.state.bed.status).toBe('VERIFIED');expect(writes()).toHaveLength(0);
});
it('cannot recover observed positive metadata from an older missing body, then accepts the matching real work',async()=>{
 await mount();fetchMock.mockImplementation(async(url:string)=>Response.json(String(url).includes('metadata=1')?{scope,revision:1,updatedAt:at,updatedBy:'Synthetic inspector'}:absent()));await focus();expect(current.sync.status).toBe('OFFLINE');
 fetchMock.mockImplementation(async()=>Response.json(absent()));await focus();expect(current.sync.status).toBe('OFFLINE');expect(current.sync.revision).toBe(0);
 fetchMock.mockImplementation(async()=>Response.json(recorded(1)));await focus();expect(current.sync.status).toBe('SYNCED');expect(current.sync.revision).toBe(1);expect(current.state.bed.status).toBe('VERIFIED');expect(writes()).toHaveLength(0);
});
it('recovers a failed first read only from a new complete authorized envelope, not metadata alone',async()=>{
 fetchMock.mockImplementationOnce(async()=>Response.json({error:'Unavailable'},{status:503}));await mount();expect(current.sync.status).toBe('OFFLINE');
 fetchMock.mockImplementation(async()=>Response.json(absent()));await focus();expect(current.sync.status).toBe('SYNCED');expect(fetchMock.mock.calls.filter(([url])=>!String(url).includes('metadata=1'))).toHaveLength(2);expect(writes()).toHaveLength(0);
});
it('does not accept an absence across changed account or verification generation',async()=>{
 let finish!:(value:Response)=>void;fetchMock.mockImplementationOnce(()=>new Promise<Response>(resolve=>{finish=resolve;}));await mount();
 fetchMock.mockImplementation(async()=>Response.json({error:'New account independently denied'},{status:403}));
 await act(async()=>{pauseClientSecurity();establishClientSecurity({...user,id:'other-inspector'},profile);finish(Response.json(absent()));});expect(current.sync.status).toBe('RESTRICTED');expect(writes()).toHaveLength(0);
});
it('keeps a same-account interrupted read unconfirmed until a new full proof succeeds',async()=>{
 let finish!:(value:Response)=>void;fetchMock.mockImplementationOnce(()=>new Promise<Response>(resolve=>{finish=resolve;}));await mount();
 await act(async()=>{pauseClientSecurity();establishClientSecurity(user,profile);finish(Response.json(absent()));});expect(current.sync.status).toBe('OFFLINE');expect(writes()).toHaveLength(0);
 await focus();expect(current.sync.status).toBe('SYNCED');expect(current.sync.revision).toBe(0);expect(writes()).toHaveLength(0);
});
it('resets the dated source without carrying previous work or revision into a new absent day',async()=>{
 fetchMock.mockImplementation(async()=>Response.json(recorded()));await mount();const next='housekeeping-2026-12-02';fetchMock.mockImplementation(async()=>Response.json(absent(next)));
 await act(async()=>view!.update(<Probe name={next}/>));expect(current.state).toEqual({});expect(current.sync.status).toBe('SYNCED');expect(current.sync.revision).toBe(0);expect(current.sync.updatedAt).toBeUndefined();expect(writes()).toHaveLength(0);
});
it('cannot poison the new day rollback baseline with a cancelled previous-day hydration',async()=>{
 let finish!:(value:Response)=>void;fetchMock.mockImplementationOnce(()=>new Promise<Response>(resolve=>{finish=resolve;}));await mount();
 const next='housekeeping-2026-12-02';fetchMock.mockImplementation(async()=>Response.json(absent(next)));
 await act(async()=>view!.update(<Probe name={next}/>));expect(current.state).toEqual({});expect(current.sync.status).toBe('SYNCED');
 await act(async()=>finish(Response.json(recorded())));expect(current.state).toEqual({});expect(current.sync.revision).toBe(0);
 fetchMock.mockImplementation(async(_url:string,init?:RequestInit)=>init?.method==='PUT'?Response.json({error:'Synthetic failed new-day update'},{status:503}):Response.json(absent(next)));
 await act(async()=>{await expect(current.commit(()=>({draft:{status:'OPEN',evidence:[]}}),{optimistic:false})).rejects.toThrow();});
 expect(current.state).toEqual({});expect(current.sync.status).toBe('OFFLINE');expect(current.sync.revision).toBe(0);expect(writes()).toHaveLength(1);
 await focus();expect(current.state).toEqual({});expect(writes()).toHaveLength(1);
});
it('preserves the original initializer for consumers that did not opt in',async()=>{
 fetchMock.mockImplementation(async(_url:string,init?:RequestInit)=>Response.json(init?.method==='PUT'?{scope:'synthetic',revision:1,state:{},updatedAt:at,updatedBy:'Synthetic'}:absent('synthetic')));
 await mount('synthetic',false);expect(current.sync.status).toBe('SYNCED');expect(writes()).toHaveLength(1);
});
it('does not apply the opt-in to a different shared domain',async()=>{
 fetchMock.mockImplementation(async()=>Response.json(absent('house')));await mount('house');expect(current.sync.status).not.toBe('SYNCED');expect(writes()).toHaveLength(0);
});
