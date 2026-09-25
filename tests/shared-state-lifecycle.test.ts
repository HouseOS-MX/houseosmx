import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {createElement} from "react";
import {act,create,ReactTestRenderer} from "react-test-renderer";
import {useSharedState} from "@/lib/use-shared-state";

type Value={count:number};
let current:ReturnType<typeof useSharedState<Value>>,renderer:ReactTestRenderer;
let fetchMock:ReturnType<typeof vi.fn>,storage:Map<string,string>;
const envelope=(count=1,revision=1)=>({scope:"synthetic",state:{count},revision,updatedAt:`2026-09-15T00:00:0${revision}Z`,updatedBy:"synthetic"});
const ok=(count=1,revision=1)=>Response.json(envelope(count,revision));
const deferred=()=>{let resolve!:(r:Response)=>void,reject!:(e:Error)=>void;const promise=new Promise<Response>((a,b)=>{resolve=a;reject=b});return{promise,resolve,reject};};
function Probe(){current=useSharedState<Value>("synthetic",{count:0},"synthetic",{normalize:v=>v as Value});return null;}
async function mount(){await act(async()=>{renderer=create(createElement(Probe));});}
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
 it("records exact-candidate five-minute polling pressure and recovery without hosted claims",async()=>{
  vi.setSystemTime(0);await mount();const attempts:number[]=[];let concurrent=0,maxConcurrent=0;
  fetchMock.mockImplementation(async()=>{attempts.push(Date.now());concurrent++;maxConcurrent=Math.max(maxConcurrent,concurrent);try{return new Response("",{status:522});}finally{concurrent--;}});
  await advance(300000);const lastOutageStatus=current.sync.status;
  expect(attempts).toEqual([10000,20000,40000,80000,160000]);expect(maxConcurrent).toBe(1);
  fetchMock.mockImplementation(async()=>{attempts.push(Date.now());return ok(2,2);});await advance(30000);
  expect(current.sync.status).toBe("SYNCED");expect(attempts.slice(5)).toEqual([320000,320000,330000]);expect(writes()).toHaveLength(0);
  console.log(JSON.stringify({evidence:"LOCAL_FAKE_CLOCK_ACTUAL_HOOK",outageSeconds:300,pollAttempts:5,priorFixedPollAttempts:30,reductionPercent:83.3333333333,attemptTimesMs:attempts.slice(0,5),maxConcurrent,lastOutageStatus,recoveryTimesMs:attempts.slice(5),authProviderCalls:"NOT MEASURED — transport mocked",automaticWrites:writes().length}));
 });
 it.each(["522","504","503","network"])("healthy -> %s -> backoff -> recovery preserves last-known timestamp",async kind=>{
  await mount();const stamp=current.sync.updatedAt,setter=current.setState;
  fetchMock.mockImplementation(async()=>{if(kind==="network")throw new TypeError("offline");return new Response("",{status:Number(kind)});});
  await advance(10000);expect(current.sync.status).toBe("OFFLINE");expect(current.sync.message).toContain("Freshness is not confirmed");expect(current.state.count).toBe(1);expect(current.sync.updatedAt).toBe(stamp);
  await advance(10000);expect(fetchMock).toHaveBeenCalledTimes(3);await advance(10000);expect(fetchMock).toHaveBeenCalledTimes(3);expect(current.sync.status).toBe("OFFLINE");
  fetchMock.mockImplementation(async()=>ok(2,2));await advance(10000);expect(current.sync.status).toBe("SYNCED");expect(current.state.count).toBe(2);expect(current.sync.updatedAt).not.toBe(stamp);expect(current.sync.message).toBeUndefined();
  await advance(10000);expect(fetchMock).toHaveBeenCalledTimes(6);expect(writes()).toHaveLength(0);expect(current.setState).toBe(setter);
 });
 it("uses revision metadata for unchanged polling and fetches canonical state only after a newer revision",async()=>{
  await mount();
  fetchMock.mockClear();
  fetchMock.mockImplementation(async(url:string)=>String(url).includes("metadata=1")?Response.json({scope:"synthetic",revision:1,updatedAt:"2026-09-15T00:00:01Z",updatedBy:"synthetic"}):ok(2,2));
  await advance(10000);
  expect(fetchMock.mock.calls.map(([url])=>url)).toEqual(["/api/shared/synthetic?metadata=1"]);
  fetchMock.mockImplementation(async(url:string)=>String(url).includes("metadata=1")?Response.json({scope:"synthetic",revision:2,updatedAt:"2026-09-15T00:00:02Z",updatedBy:"synthetic"}):ok(2,2));
  await advance(10000);
  expect(fetchMock.mock.calls.slice(1).map(([url])=>url)).toEqual(["/api/shared/synthetic?metadata=1","/api/shared/synthetic"]);
  expect(current.state.count).toBe(2);expect(current.sync.revision).toBe(2);expect(writes()).toHaveLength(0);
 });
 it("does not overlap pending polls or apply an old read after a completed write",async()=>{
  await mount();const pending=deferred();fetchMock.mockImplementationOnce(()=>pending.promise);await advance(10000);await advance(20000);expect(fetchMock).toHaveBeenCalledTimes(2);
  fetchMock.mockImplementation(async()=>ok(2,2));await act(async()=>{await current.commit(v=>({count:v.count+1}));});
  await act(async()=>pending.resolve(ok(1,1)));expect(current.state.count).toBe(2);expect(current.sync.revision).toBe(2);expect(writes()).toHaveLength(1);
 });
});

describe("actual shared-state hook write lifecycle",()=>{
 it.each(["522","504","503","network"])("rolls back %s, never replays, then accepts one deliberate fresh mutation",async kind=>{
  await mount();const pending=deferred();fetchMock.mockImplementation((_:string,init?:RequestInit)=>init?.method==="PUT"?pending.promise:Promise.resolve(ok()));
  let failed:Promise<unknown>;await act(async()=>{failed=current.commit(v=>({count:v.count+1})).catch(e=>e);});expect(current.state.count).toBe(2);expect(current.sync.status).toBe("SAVING");
  await act(async()=>{if(kind!=="network")pending.resolve(Response.json({error:"unavailable"},{status:Number(kind)}));else pending.reject(new TypeError("offline"));await failed;});
  expect(current.state.count).toBe(1);expect(current.sync.message).toContain("not saved");expect(current.sync.pendingOffline).toBe(false);
  fetchMock.mockImplementation(async()=>ok(5,5));await advance(60000);expect(current.state.count).toBe(5);expect(writes()).toHaveLength(1);expect(storage.has("synthetic:pending:synthetic")).toBe(false);
  fetchMock.mockImplementation(async()=>ok(6,6));await act(async()=>{await current.commit(v=>({count:v.count+1}));});await advance(1000);
  expect(current.state.count).toBe(6);expect(writes()).toHaveLength(2);expect(JSON.parse(writes()[1][1].body).state.count).toBe(6);expect(JSON.parse(writes()[1][1].body).expectedRevision).toBe(5);
 });
 it("serializes debounced writes against edits and explicit commits, then rolls back without replay",async()=>{
  await mount();const pending:Array<ReturnType<typeof deferred>>=[];
  fetchMock.mockImplementation((_:string,init?:RequestInit)=>{if(init?.method!=="PUT")return Promise.resolve(ok());const request=deferred();pending.push(request);return request.promise;});
  await act(async()=>current.setState({count:2}));await advance(300);expect(writes()).toHaveLength(1);
  let explicit:Promise<unknown>;await act(async()=>{explicit=current.commit(()=>({count:4})).catch(error=>error);});
  const simultaneousWrites=pending.length;
  await act(async()=>{for(const request of pending)request.resolve(Response.json({error:"unavailable"},{status:522}));await explicit;});
  console.log(JSON.stringify({evidence:"LOCAL_ACTUAL_HOOK_WRITE_ORDER",simultaneousWrites}));
  expect(simultaneousWrites).toBe(1);expect(current.state.count).toBe(1);await advance(30000);expect(writes()).toHaveLength(1);
 });
 it("returns a revision conflict without replaying the mutation",async()=>{
  await mount();fetchMock.mockImplementationOnce(async()=>Response.json({current:envelope(10,2)},{status:409})).mockImplementation(async()=>ok(10,2));
  await act(async()=>{await expect(current.commit(v=>({count:v.count+1}))).rejects.toThrow("retry explicitly");});
  expect(writes()).toHaveLength(1);expect(current.state.count).toBe(10);expect(current.sync.message).toContain("not saved");await advance(1000);expect(writes()).toHaveLength(1);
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
