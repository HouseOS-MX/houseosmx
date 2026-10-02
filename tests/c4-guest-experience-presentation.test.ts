import React,{createElement} from "react";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {HouseGuestExperiencePulse} from "@/components/HouseGuestExperiencePulse";
vi.mock("next/link",()=>({default:({children,...props}:any)=>createElement("a",props,children)}));
const reputation={ok:true,hostelworld:{rating:8.7,scale:10,reviewCount:432,asOf:"2026-09-25",sourceStatus:"AGING"},hostelworldStatus:"AGING",hostelworldReadState:"AVAILABLE"};
const signals={ok:true,signals:{sourceStatus:"CURRENT",active:0,attention:0,strongest:null}};
const failedReputation={ok:true,hostelworld:null,hostelworldReadState:"UNAVAILABLE",hostelworldStatus:"UNAVAILABLE"};
const failedSignals={ok:true,signals:{sourceStatus:"UNAVAILABLE",active:null,attention:null,strongest:null}};
let view:ReactTestRenderer|undefined,refreshes:Array<()=>void>,reputationBody:any,signalsBody:any;
const text=(node:any):string=>typeof node==="string"?node:(node?.children??[]).map(text).join("");
const mount=async()=>{await act(async()=>{view=create(createElement(HouseGuestExperiencePulse))})};
const refresh=async()=>{await act(async()=>{refreshes.forEach(fn=>fn())})};
const rendered=()=>text(view!.toJSON());
beforeEach(()=>{
 refreshes=[];reputationBody=reputation;signalsBody=signals;vi.stubGlobal("React",React);vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
 vi.stubGlobal("window",{setInterval:vi.fn((fn:()=>void)=>{refreshes.push(fn);return refreshes.length}),clearInterval:vi.fn()});
 vi.stubGlobal("fetch",vi.fn(async(url:string)=>Response.json(url.endsWith("=hostelworld")?reputationBody:signalsBody)));
});
afterEach(async()=>{if(view){await act(async()=>view!.unmount());view=undefined}vi.restoreAllMocks();vi.unstubAllGlobals()});
describe("C4 independent Guest Experience presentation",()=>{
 it("shows retained reputation, valid zero and explicit disconnected review integration",async()=>{
  await mount();expect(rendered()).toContain("8.7 / 10AGING · 2026-09-25 · 432 reviews");expect(rendered()).toContain("Guest signals0No active Guest Experience signal");expect(rendered()).toContain("New reviewsNOT CONNECTEDreview feed integration not connected");
 });
 it("preserves last confirmed rating after a failed refresh",async()=>{
  await mount();reputationBody=failedReputation;await refresh();expect(rendered()).toContain("8.7 / 10LAST CONFIRMED · AGING");expect(rendered()).not.toContain("NO SNAPSHOT");
 });
 it("preserves last confirmed rating after an HTTP failure",async()=>{
  await mount();vi.stubGlobal("fetch",vi.fn(async(url:string)=>url.endsWith("=hostelworld")?Response.json({ok:false},{status:502}):Response.json(signals)));await refresh();expect(rendered()).toContain("8.7 / 10LAST CONFIRMED");
 });
 it("shows canonical absence explicitly",async()=>{
  reputationBody={...failedReputation,hostelworldReadState:"NO_SNAPSHOT"};await mount();expect(rendered()).toContain("HostelworldNO SNAPSHOT");expect(rendered()).not.toContain("8.7 / 10");
 });
 it("does not claim NO SNAPSHOT when the initial canonical read fails",async()=>{
  reputationBody=failedReputation;await mount();expect(rendered()).toContain("HostelworldSOURCE UNAVAILABLE");expect(rendered()).not.toContain("NO SNAPSHOT");expect(rendered()).toContain("Guest signals0");
 });
 it("shows canonical active count and strongest signal",async()=>{
  signalsBody={ok:true,signals:{sourceStatus:"CURRENT",active:3,attention:1,strongest:{title:"Noise follow up",severity:"ATTENTION",status:"ACTIVE"}}};await mount();expect(rendered()).toContain("Guest signals3ATTENTION · Noise follow up");
 });
 it("does not blank Hostelworld when Signals fails",async()=>{
  signalsBody=failedSignals;await mount();expect(rendered()).toContain("Guest signalsSOURCE UNAVAILABLE");expect(rendered()).not.toContain("Reading Signals");expect(rendered()).toContain("8.7 / 10");
 });
 it("withdraws a previous signal count when refresh cannot establish current signals",async()=>{
  await mount();signalsBody=failedSignals;await refresh();expect(rendered()).toContain("Guest signalsSOURCE UNAVAILABLE");expect(rendered()).not.toContain("Guest signals0");
 });
 it("recovers successful zeros and snapshot reads on the next refresh",async()=>{
  reputationBody=failedReputation;signalsBody=failedSignals;await mount();reputationBody=reputation;signalsBody=signals;await refresh();expect(rendered()).toContain("8.7 / 10AGING");expect(rendered()).toContain("Guest signals0");expect(rendered()).not.toContain("SOURCE UNAVAILABLE");
 });
 it("lets successful reputation settle while Signals remains in flight",async()=>{
  let finishSignals:()=>void=()=>{};
  vi.stubGlobal("fetch",vi.fn(async(url:string)=>url.endsWith("=hostelworld")?Response.json(reputation):new Promise(resolve=>{finishSignals=()=>resolve(Response.json(signals))})));await mount();expect(rendered()).toContain("8.7 / 10");expect(rendered()).toContain("Reading Signals");await act(async()=>finishSignals());
 });
 it("ends initial reading state when the bounded request aborts",async()=>{
  const controller=new AbortController(),timeout=vi.spyOn(AbortSignal,"timeout").mockReturnValue(controller.signal);
  vi.stubGlobal("fetch",vi.fn(async(url:string,options:any)=>url.endsWith("=hostelworld")?Response.json(reputation):new Promise((_,reject)=>options.signal.addEventListener("abort",()=>reject(new Error("Source timeout"))))));
  await mount();expect(rendered()).toContain("Reading Signals");await act(async()=>controller.abort());expect(timeout).toHaveBeenCalledWith(45000);expect(rendered()).toContain("Guest signalsSOURCE UNAVAILABLE");expect(rendered()).not.toContain("Reading Signals");expect(rendered()).toContain("8.7 / 10");
 });
});
