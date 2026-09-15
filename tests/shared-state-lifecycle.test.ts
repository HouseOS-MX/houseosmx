import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {createElement} from "react";
import {act,create,ReactTestRenderer} from "react-test-renderer";
import {useSharedState} from "@/lib/use-shared-state";

type Value={count:number;role?:string};
let current:ReturnType<typeof useSharedState<Value>>,renderer:ReactTestRenderer;
let fetchMock:ReturnType<typeof vi.fn>,storage:Map<string,string>;
const envelope=(count=1,revision=1)=>({scope:"synthetic",state:{count},revision,updatedAt:`2026-09-15T00:00:0${revision}Z`,updatedBy:"synthetic"});
const ok=(count=1,revision=1)=>Response.json(envelope(count,revision));
const deferred=()=>{let resolve!:(r:Response)=>void,reject!:(e:Error)=>void;const promise=new Promise<Response>((a,b)=>{resolve=a;reject=b});return{promise,resolve,reject};};
function Probe({localContext=false}:{localContext?:boolean}){current=useSharedState<Value>("synthetic",{count:0},"synthetic",{normalize:v=>v as Value,...(localContext?{localKeys:["role"] as const,prepareRemote:(v:Value)=>({count:v.count})}:{})});return null;}
async function mount(localContext=false){await act(async()=>{renderer=create(createElement(Probe,{localContext}));});}
async function advance(ms:number){await act(async()=>{await vi.advanceTimersByTimeAsync(ms);});}
const writes=()=>fetchMock.mock.calls.filter(([,init])=>init?.method==="PUT");
beforeEach(()=>{
 vi.useFakeTimers();vi.spyOn(Math,"random").mockReturnValue(0);
 storage=new Map();const win=new EventTarget();Object.assign(win,{setInterval,clearInterval,localStorage:{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)}});
 vi.stubGlobal("window",win);vi.stubGlobal("document",Object.assign(new EventTarget(),{visibilityState:"visible"}));vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
 fetchMock=vi.fn().mockImplementation(async()=>ok());vi.stubGlobal("fetch",fetchMock);
});
afterEach(async()=>{if(renderer)await act(async()=>renderer.unmount());vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});

describe("actual shared-state hook provider lifecycle",()=>{
 it.each(["522","network"])("healthy -> %s -> backoff -> recovery preserves last-known timestamp",async kind=>{
  await mount();const stamp=current.sync.updatedAt,setter=current.setState;
  fetchMock.mockImplementation(async()=>{if(kind==="network")throw new TypeError("offline");return new Response("",{status:522});});
  await advance(10000);expect(current.sync.status).toBe("OFFLINE");expect(current.sync.message).toContain("Freshness is not confirmed");expect(current.state.count).toBe(1);expect(current.sync.updatedAt).toBe(stamp);
  await advance(10000);expect(fetchMock).toHaveBeenCalledTimes(3);await advance(10000);expect(fetchMock).toHaveBeenCalledTimes(3);expect(current.sync.status).toBe("OFFLINE");
  fetchMock.mockImplementation(async()=>ok(2,2));await advance(10000);expect(current.sync.status).toBe("SYNCED");expect(current.state.count).toBe(2);expect(current.sync.updatedAt).not.toBe(stamp);expect(current.sync.message).toBeUndefined();
  await advance(10000);expect(fetchMock).toHaveBeenCalledTimes(5);expect(writes()).toHaveLength(0);expect(current.setState).toBe(setter);
 });
 it("does not overlap pending polls or apply an old read after a completed write",async()=>{
  await mount();const pending=deferred();fetchMock.mockImplementationOnce(()=>pending.promise);await advance(10000);await advance(20000);expect(fetchMock).toHaveBeenCalledTimes(2);
  fetchMock.mockImplementation(async()=>ok(2,2));await act(async()=>{await current.commit(v=>({count:v.count+1}));});
  await act(async()=>pending.resolve(ok(1,1)));expect(current.state.count).toBe(2);expect(current.sync.revision).toBe(2);expect(writes()).toHaveLength(1);
 });
});

describe("actual shared-state hook write lifecycle",()=>{
 it.each(["522","network"])("rolls back %s, never replays, then accepts one deliberate fresh mutation",async kind=>{
  await mount();const pending=deferred();fetchMock.mockImplementation((_:string,init?:RequestInit)=>init?.method==="PUT"?pending.promise:Promise.resolve(ok()));
  let failed:Promise<unknown>;await act(async()=>{failed=current.commit(v=>({count:v.count+1})).catch(e=>e);});expect(current.state.count).toBe(2);expect(current.sync.status).toBe("SAVING");
  await act(async()=>{if(kind==="522")pending.resolve(Response.json({error:"unavailable"},{status:522}));else pending.reject(new TypeError("offline"));await failed;});
  expect(current.state.count).toBe(1);expect(current.sync.message).toContain("not saved");expect(current.sync.pendingOffline).toBe(false);
  fetchMock.mockImplementation(async()=>ok(5,5));await advance(60000);expect(current.state.count).toBe(5);expect(writes()).toHaveLength(1);expect(storage.has("synthetic:pending:synthetic")).toBe(false);
  fetchMock.mockImplementation(async()=>ok(6,6));await act(async()=>{await current.commit(v=>({count:v.count+1}));});await advance(1000);
  expect(current.state.count).toBe(6);expect(writes()).toHaveLength(2);expect(JSON.parse(writes()[1][1].body).state.count).toBe(6);expect(JSON.parse(writes()[1][1].body).expectedRevision).toBe(5);
 });
 it("serializes debounced writes against edits and explicit commits, then rolls back without replay",async()=>{
  await mount();const pending=deferred();fetchMock.mockImplementation((_:string,init?:RequestInit)=>init?.method==="PUT"?pending.promise:Promise.resolve(ok()));
  await act(async()=>current.setState({count:2}));await advance(300);expect(writes()).toHaveLength(1);
  expect(()=>current.setState({count:3})).toThrow("already saving");await expect(current.commit(()=>({count:4}))).rejects.toThrow("already saving");
  await act(async()=>pending.reject(new TypeError("offline")));expect(current.state.count).toBe(1);await advance(30000);expect(writes()).toHaveLength(1);
 });
 it("rebases only an explicit revision conflict onto the newer canonical value",async()=>{
  await mount();fetchMock.mockImplementationOnce(async()=>Response.json({current:envelope(10,2)},{status:409})).mockImplementationOnce(async()=>ok(11,3));
  await act(async()=>{await current.commit(v=>({count:v.count+1}));});expect(writes()).toHaveLength(2);expect(JSON.parse(writes()[1][1].body)).toEqual({state:{count:11},expectedRevision:2});expect(current.state.count).toBe(11);await advance(1000);expect(writes()).toHaveLength(2);
 });
 it("discarded pending payload is not replayed on remount",async()=>{
  storage.set("synthetic:pending:synthetic",JSON.stringify({count:99}));await mount();await advance(30000);expect(current.state.count).toBe(1);expect(writes()).toHaveLength(0);expect(storage.has("synthetic:pending:synthetic")).toBe(false);
 });
 it("refuses an older rollback read and preserves the newest accepted revision",async()=>{
  fetchMock.mockImplementation(async()=>ok(5,5));await mount();
  fetchMock.mockImplementationOnce(async()=>Response.json({error:"unavailable"},{status:522})).mockImplementationOnce(async()=>ok(1,1));
  await act(async()=>{await current.commit(v=>({count:v.count+1})).catch(()=>{});});
  expect(current.state.count).toBe(5);expect(current.sync.revision).toBe(5);expect(current.sync.status).toBe("OFFLINE");expect(()=>current.acceptCanonical(envelope(1,1))).toThrow("older");
  await advance(1000);expect(writes()).toHaveLength(1);
 });
});

describe("local context during canonical writes",()=>{
 it.each(["explicit success","explicit failure","debounced success","debounced failure"])("preserves role without another mutation: %s",async scenario=>{
  await mount(true);await act(async()=>current.setState(v=>({...v,role:"Owner"})));
  const pending=deferred();fetchMock.mockImplementation((_:string,init?:RequestInit)=>init?.method==="PUT"?pending.promise:Promise.resolve(ok()));
  let completion:Promise<unknown>|undefined;
  if(scenario.startsWith("explicit")){await act(async()=>{completion=current.commit(v=>({...v,count:2})).catch(e=>e);});}
  else{await act(async()=>current.setState(v=>({...v,count:2})));await advance(300);}
  expect(writes()).toHaveLength(1);
  await act(async()=>{expect(()=>current.setState(v=>({...v,role:"General Manager"}))).not.toThrow();});
  expect(current.sync.status).toBe("SAVING");expect(current.state.role).toBe("General Manager");
  expect(()=>current.setState(v=>({...v,count:99}))).toThrow("already saving");
  await act(async()=>{if(scenario.endsWith("failure"))pending.reject(new TypeError("offline"));else pending.resolve(ok(2,2));await completion;});
  expect(current.state.count).toBe(scenario.endsWith("failure")?1:2);expect(current.state.role).toBe("General Manager");
  await advance(1000);expect(writes()).toHaveLength(1);expect(JSON.parse(writes()[0][1].body).state).toEqual({count:2});
 });
});
