import {afterEach,beforeEach,expect,it,vi} from "vitest";
import React,{createElement} from "react";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {HouseRuntimeProvider,useHouseRuntime} from "@/components/HouseRuntime";
import {seedRuntime} from "@/simulator/seed";
import {applyHouseDelta} from '@/domain/house-write';
import {establishClientSecurity} from '@/lib/client-security-context';

vi.mock("@/components/AccessGate",()=>({useAccessSession:()=>({user:{role:"Reception"},profile:{permissions:"ALL"}})}));
let current:ReturnType<typeof useHouseRuntime>,renderer:ReactTestRenderer;
let requests:ReturnType<typeof vi.fn>;
function Probe(){current=useHouseRuntime();return null;}
const canonical={...seedRuntime,simulation:{...seedRuntime.simulation,playing:false}};
const response=(state=canonical,revision=5)=>Response.json({scope:"house",state,revision,updatedAt:"2026-09-16T00:00:00Z",updatedBy:"synthetic"});
beforeEach(()=>{
 establishClientSecurity({id:'synthetic-role-owner',role:'Owner'},{id:'synthetic-role-owner',label:'Synthetic Owner',mode:'USER',properties:['8335835769864192'],permissions:'ALL'});
 vi.useFakeTimers();vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);vi.stubGlobal("React",React);
 vi.stubGlobal("window",Object.assign(new EventTarget(),{setInterval,clearInterval,localStorage:{getItem:()=>null,setItem:()=>{},removeItem:()=>{}}}));
 vi.stubGlobal("document",Object.assign(new EventTarget(),{visibilityState:"visible"}));
 requests=vi.fn(async(_url:string,_init?:RequestInit)=>response());vi.stubGlobal("fetch",requests);
});
afterEach(async()=>{if(renderer)await act(async()=>renderer.unmount());vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});

it('does not create House PUTs during read-only hydration, role selection, focus or unchanged polling',async()=>{
 await act(async()=>{renderer=create(createElement(HouseRuntimeProvider,null,createElement(Probe)));});
 await act(async()=>current.setRole('General Manager'));
 await act(async()=>{window.dispatchEvent(new Event('focus'));await vi.advanceTimersByTimeAsync(60_000)});
 expect(current.sync.revision).toBe(5);expect(current.state.operatingDate).toBe(canonical.operatingDate);
 expect(requests.mock.calls.filter(([,init])=>(init as RequestInit|undefined)?.method==='PUT')).toHaveLength(0);
});

it.each([true,false])("keeps local role changes safe during an operational write (success=%s)",async success=>{
 await act(async()=>{renderer=create(createElement(HouseRuntimeProvider,null,createElement(Probe)));});
 await act(async()=>current.setRole("Reception"));
 expect(current.state.role).toBe("Reception");
 const stableSetter=current.setRole;
 let finish!:(value:Response)=>void;
 requests.mockImplementation((...args:unknown[])=>{
  const init=args[1] as RequestInit|undefined;
  return init?.method==="PUT"?new Promise<Response>(resolve=>{finish=resolve;}):Promise.resolve(response());
 });
 await act(async()=>current.addAudit("SYNTHETIC","Role concurrency test"));
 expect(current.sync.status).toBe("SAVING");
 await act(async()=>current.setRole("General Manager"));
 expect(current.state.role).toBe("General Manager");expect(current.setRole).toBe(stableSetter);
 const writes=requests.mock.calls.filter(([,init])=>(init as RequestInit|undefined)?.method==="PUT");
 expect(writes).toHaveLength(1);
 const payload=JSON.parse((writes[0][1] as RequestInit).body as string);
 expect(payload.houseDelta.fields.role).toBeUndefined();expect(payload).not.toHaveProperty('state');expect(payload.expectedRevision).toBe(5);
 await act(async()=>{finish(success?response(applyHouseDelta(canonical,payload.houseDelta) as typeof canonical,6):Response.json({error:"Synthetic rejection"},{status:409}));});
 await act(async()=>{await vi.advanceTimersByTimeAsync(1000);});
 expect(current.state.role).toBe("General Manager");expect(current.sync.status).toBe("SYNCED");
 expect(current.sync.revision).toBe(success?6:5);
 expect(requests.mock.calls.filter(([,init])=>(init as RequestInit|undefined)?.method==="PUT")).toHaveLength(1);
 expect(current.state.auditTrail.some(row=>row.record==="Role concurrency test")).toBe(success);
});
