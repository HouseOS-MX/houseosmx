import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {createElement} from "react";
import {act,create,ReactTestRenderer} from "react-test-renderer";
import {useSharedState} from "@/lib/use-shared-state";
import {clearClientSecurity,establishClientSecurity,pauseClientSecurity} from '@/lib/client-security-context';
import {sessionReadGuard} from '@/lib/session-read-guard';

type Value={count:number};
let current:ReturnType<typeof useSharedState<Value>>,renderer:ReactTestRenderer;
let fetchMock:ReturnType<typeof vi.fn>,storage:Map<string,string>,scope='synthetic';
const envelope=(count=1,revision=1)=>({scope,state:{count},revision,updatedAt:`2026-09-15T00:00:0${revision}Z`,updatedBy:"synthetic"});
const ok=(count=1,revision=1)=>Response.json(envelope(count,revision));
const deferred=()=>{let resolve!:(r:Response)=>void,reject!:(e:Error)=>void;const promise=new Promise<Response>((a,b)=>{resolve=a;reject=b});return{promise,resolve,reject};};
function Probe(){current=useSharedState<Value>(scope,{count:0},"synthetic",{normalize:v=>v as Value});return null;}
async function mount(){await act(async()=>{renderer=create(createElement(Probe));});}
async function advance(ms:number){await act(async()=>{await vi.advanceTimersByTimeAsync(ms);});}
const writes=()=>fetchMock.mock.calls.filter(([,init])=>init?.method==="PUT");
beforeEach(()=>{
 scope='synthetic';
 vi.useFakeTimers();vi.spyOn(Math,"random").mockReturnValue(0);
 storage=new Map();const win=new EventTarget();Object.assign(win,{setInterval,clearInterval,localStorage:{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)}});
 vi.stubGlobal("window",win);vi.stubGlobal("document",Object.assign(new EventTarget(),{visibilityState:"visible"}));vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
 fetchMock=vi.fn().mockImplementation(async()=>ok());vi.stubGlobal("fetch",fetchMock);
});
afterEach(async()=>{if(renderer)await act(async()=>renderer.unmount());vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});

describe('same-identity verification interruptions',()=>{
  const user={id:'synthetic-owner',role:'Owner'},profile={id:'synthetic',label:'Synthetic',mode:'USER' as const,properties:['8335835769864192'],permissions:['HOUSE_OVERVIEW_VIEW' as const]};
  beforeEach(()=>{establishClientSecurity(user,profile);vi.stubGlobal('fetch',sessionReadGuard(fetchMock,'http://house.test'));});
  afterEach(()=>clearClientSecurity());
  it.each([false,true])('discards the interrupted read without erasing retained state (recovered=%s)',async recovered=>{
   await mount();const pending=deferred();fetchMock.mockImplementationOnce(()=>pending.promise);await advance(10000);
   await act(async()=>{pauseClientSecurity();if(recovered)establishClientSecurity(user,profile);pending.resolve(ok(99,99));});
   expect(current.state.count).toBe(1);expect(current.sync.status).toBe('OFFLINE');expect(current.sync.updatedAt).toBe(envelope().updatedAt);expect(writes()).toHaveLength(0);
   if(!recovered){const calls=fetchMock.mock.calls.length;await advance(10000);expect(current.state.count).toBe(1);expect(fetchMock).toHaveBeenCalledTimes(calls);establishClientSecurity(user,profile);}
   fetchMock.mockImplementation(async()=>ok(2,2));await advance(40000);expect(current.state.count).toBe(2);expect(current.sync.status).toBe('SYNCED');expect(writes()).toHaveLength(0);
  });
  it.each(['account','property','permission','denied','signed-out'])('still clears retained state after %s changes during the read',async kind=>{
   await mount();const pending=deferred();fetchMock.mockImplementationOnce(()=>pending.promise);await advance(10000);
   // A new scope cannot reuse the prior scope's read. Its own unauthorized
   // read is denied independently, rather than mocking old private data as new.
   fetchMock.mockImplementation(async()=>Response.json({error:'Access denied'},{status:403}));
   await act(async()=>{pauseClientSecurity();if(kind==='account')establishClientSecurity({...user,id:'other'},profile);if(kind==='property')establishClientSecurity(user,profile,'other');if(kind==='permission')establishClientSecurity(user,{...profile,permissions:[]});if(kind==='denied')pauseClientSecurity('authorization denied',true);if(kind==='signed-out')clearClientSecurity();pending.resolve(ok(99,99));});
   expect(current.state.count).toBe(0);expect(current.sync.status).toBe('RESTRICTED');expect(writes()).toHaveLength(0);
  });
  it('confirms one deliberate save under the recovered same-user verification, without replay',async()=>{
   scope='tools';await mount();pauseClientSecurity();establishClientSecurity(user,profile);
   fetchMock.mockImplementation(async()=>ok(2,2));
   await act(async()=>{await current.commit(()=>({count:2}));});
   expect(current.state.count).toBe(2);expect(current.sync.status).toBe('SYNCED');expect(writes()).toHaveLength(1);
   await advance(1000);expect(writes()).toHaveLength(1);
  });
  it('does not dispatch a deliberate save while verification is unavailable',async()=>{
   scope='tools';await mount();pauseClientSecurity();
   await act(async()=>{await expect(current.commit(()=>({count:2}))).rejects.toThrow('Access changed');});
   expect(current.state.count).toBe(1);expect(writes()).toHaveLength(0);
  });
  it.each(['reverification','another-account'])('does not accept or replay an in-flight save across %s',async kind=>{
   scope='tools';await mount();const pending=deferred();fetchMock.mockImplementationOnce(()=>pending.promise);
   let result:Promise<unknown>;await act(async()=>{result=current.commit(()=>({count:2}),{optimistic:false}).catch(error=>error);});
   await act(async()=>{pauseClientSecurity();establishClientSecurity(kind==='another-account'?{...user,id:'other'}:user,profile);pending.resolve(ok(99,99));expect(await result).toMatchObject({name:'ClientSecurityChangedError'});});
   expect(current.state.count).not.toBe(99);expect(writes()).toHaveLength(1);
   await advance(1000);expect(writes()).toHaveLength(1);
  });
 });
