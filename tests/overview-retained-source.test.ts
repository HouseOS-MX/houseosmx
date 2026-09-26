import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {createElement} from "react";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {useOverviewSource} from "@/lib/use-overview-source";
import type {OverviewSourceResult} from "@/domain/overview-source-result";
const validate=(v:unknown)=>v as {amount:number;asOf:string};
const deferred=()=>{let resolve!:(r:Response)=>void;const promise=new Promise<Response>(r=>resolve=r);return{promise,resolve}};
const response=(amount:number)=>Response.json({amount,asOf:"2026-09-26T17:00:00Z"});
let latest:OverviewSourceResult<{amount:number;asOf:string}>,renderer:ReactTestRenderer;
function Probe(){latest=useOverviewSource({key:"retained-test",url:"/fresh",retainedUrl:"/retained",refreshMs:600000,validate});return createElement("span",null,latest.value?.amount??"unavailable")}
describe("retained-first request races",()=>{
 beforeEach(()=>{vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);vi.stubGlobal("window",{setInterval:()=>1,clearInterval:()=>{}})});
 afterEach(async()=>{if(renderer)await act(async()=>renderer.unmount());vi.unstubAllGlobals()});
 it("shows retained financial truth during a pending refresh then replaces it",async()=>{const fresh=deferred();vi.stubGlobal("fetch",vi.fn((url:string)=>url==="/fresh"?fresh.promise:Promise.resolve(response(25))));await act(async()=>{renderer=create(createElement(Probe))});expect(latest!).toMatchObject({state:"LAST_CONFIRMED",value:{amount:25}});await act(async()=>fresh.resolve(response(30)));expect(latest!).toMatchObject({state:"CURRENT",value:{amount:30}})});
 it("cannot let a slow retained response overwrite fresh success",async()=>{const retained=deferred();vi.stubGlobal("fetch",vi.fn((url:string)=>url==="/retained"?retained.promise:Promise.resolve(response(30))));await act(async()=>{renderer=create(createElement(Probe))});await act(async()=>retained.resolve(response(25)));expect(latest!).toMatchObject({state:"CURRENT",value:{amount:30}})});
 it("retains value after failure without presenting zero or current",async()=>{const fresh=deferred();vi.stubGlobal("fetch",vi.fn((url:string)=>url==="/fresh"?fresh.promise:Promise.resolve(response(25))));await act(async()=>{renderer=create(createElement(Probe))});await act(async()=>fresh.resolve(Response.json({error:"provider timeout"},{status:503})));expect(latest!).toMatchObject({state:"LAST_CONFIRMED",value:{amount:25},latestAttempt:"FAILED"})});
 it("late retained data keeps the failed refresh explanation",async()=>{const retained=deferred();vi.stubGlobal("fetch",vi.fn((url:string)=>url==="/retained"?retained.promise:Promise.resolve(Response.json({error:"provider timeout"},{status:503}))));await act(async()=>{renderer=create(createElement(Probe))});await act(async()=>retained.resolve(response(25)));expect(latest!).toMatchObject({state:"LAST_CONFIRMED",value:{amount:25},error:"provider timeout"})});
});
