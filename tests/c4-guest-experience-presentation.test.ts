import React,{createElement} from "react";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {HouseGuestExperiencePulse} from "@/components/HouseGuestExperiencePulse";
const session=vi.hoisted(()=>({user:{id:"pulse-reader",role:"Owner"},profile:{permissions:"ALL" as string|string[],properties:"ALL" as string|string[]}}));
vi.mock("@/components/AccessGate",()=>({useAccessSession:()=>session}));
vi.mock("next/link",()=>({default:({children,...props}:any)=>createElement("a",props,children)}));
const reputation={ok:true,hostelworld:{rating:8.7,scale:10,reviewCount:432,asOf:"2026-09-25",sourceStatus:"AGING"},hostelworldStatus:"AGING",hostelworldReadState:"AVAILABLE",reviewCountChange:{state:"AVAILABLE",net:2,fromDate:"2026-09-18",toDate:"2026-09-25"}};
const signals={ok:true,signals:{sourceStatus:"CURRENT",active:0,attention:0,strongest:null}};
const failedReputation={ok:true,hostelworld:null,hostelworldReadState:"UNAVAILABLE",hostelworldStatus:"UNAVAILABLE"};
const failedSignals={ok:true,signals:{sourceStatus:"UNAVAILABLE",active:null,attention:null,strongest:null}};
let view:ReactTestRenderer|undefined,refreshes:Array<()=>void>,reputationBody:any,signalsBody:any;
const text=(node:any):string=>typeof node==="string"?node:(node?.children??[]).map(text).join("");
const mount=async()=>{await act(async()=>{view=create(createElement(HouseGuestExperiencePulse))})};
const refresh=async()=>{await act(async()=>{refreshes.forEach(fn=>fn())})};
const rendered=()=>text(view!.toJSON());
beforeEach(()=>{
 session.user={id:"pulse-reader",role:"Owner"};session.profile={permissions:"ALL",properties:"ALL"};refreshes=[];reputationBody=reputation;signalsBody=signals;vi.stubGlobal("React",React);vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
 vi.stubGlobal("window",{setInterval:vi.fn((fn:()=>void)=>{refreshes.push(fn);return refreshes.length}),clearInterval:vi.fn()});
 vi.stubGlobal("fetch",vi.fn(async(url:string)=>Response.json(url.endsWith("=hostelworld")?reputationBody:signalsBody)));
});
afterEach(async()=>{if(view){await act(async()=>view!.unmount());view=undefined}vi.restoreAllMocks();vi.unstubAllGlobals()});
describe("C4 independent Guest Experience presentation",()=>{
 it("shows retained reputation, valid zero and explicit disconnected review integration",async()=>{
  await mount();expect(rendered()).toContain("8.7 / 10AGING · 2026-09-25 · 432 reviews");expect(rendered()).toContain("Recorded guest signals0No active Three-S Guest Experience signals recorded");expect(rendered()).toContain("Review count change+2 net2026-09-18 → 2026-09-25 · AGING");expect(rendered()).toContain("Individual review text is not connected");expect(rendered()).toContain("Zero recorded signals does not mean zero complaints");expect(rendered()).not.toContain("New reviews");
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
  reputationBody=failedReputation;await mount();expect(rendered()).toContain("HostelworldSOURCE UNAVAILABLE");expect(rendered()).not.toContain("NO SNAPSHOT");expect(rendered()).toContain("Recorded guest signals0");expect(rendered()).toContain("Review count changeSOURCE UNAVAILABLE");
 });
 it("shows canonical active count and strongest signal",async()=>{
  signalsBody={ok:true,signals:{sourceStatus:"CURRENT",active:3,attention:1,strongest:{title:"Noise follow up",severity:"ATTENTION",status:"ACTIVE"}}};await mount();expect(rendered()).toContain("Recorded guest signals3ATTENTION · Noise follow up");
 });
 it("does not blank Hostelworld when Signals fails",async()=>{
  signalsBody=failedSignals;await mount();expect(rendered()).toContain("Recorded guest signalsSOURCE UNAVAILABLE");expect(rendered()).not.toContain("Reading Signals");expect(rendered()).toContain("8.7 / 10");
 });
 it("withdraws a previous signal count when refresh cannot establish current signals",async()=>{
  await mount();signalsBody=failedSignals;await refresh();expect(rendered()).toContain("Recorded guest signalsSOURCE UNAVAILABLE");expect(rendered()).not.toContain("Recorded guest signals0");
 });
 it("recovers successful zeros and snapshot reads on the next refresh",async()=>{
  reputationBody=failedReputation;signalsBody=failedSignals;await mount();reputationBody=reputation;signalsBody=signals;await refresh();expect(rendered()).toContain("8.7 / 10AGING");expect(rendered()).toContain("Recorded guest signals0");expect(rendered()).not.toContain("SOURCE UNAVAILABLE");
 });
 it("lets successful reputation settle while Signals remains in flight",async()=>{
  let finishSignals:()=>void=()=>{};
  vi.stubGlobal("fetch",vi.fn(async(url:string)=>url.endsWith("=hostelworld")?Response.json(reputation):new Promise(resolve=>{finishSignals=()=>resolve(Response.json(signals))})));await mount();expect(rendered()).toContain("8.7 / 10");expect(rendered()).toContain("Reading Signals");await act(async()=>finishSignals());
 });
 it("ends initial reading state when the bounded request aborts",async()=>{
  const controller=new AbortController(),timeout=vi.spyOn(AbortSignal,"timeout").mockReturnValue(controller.signal);
  vi.stubGlobal("fetch",vi.fn(async(url:string,options:any)=>url.endsWith("=hostelworld")?Response.json(reputation):new Promise((_,reject)=>options.signal.addEventListener("abort",()=>reject(new Error("Source timeout"))))));
  await mount();expect(rendered()).toContain("Reading Signals");await act(async()=>controller.abort());expect(timeout).toHaveBeenCalledWith(45000);expect(rendered()).toContain("Recorded guest signalsSOURCE UNAVAILABLE");expect(rendered()).not.toContain("Reading Signals");expect(rendered()).toContain("8.7 / 10");
 });
 it("labels failed-refresh comparison as last confirmed instead of a live review increment",async()=>{await mount();reputationBody=failedReputation;await refresh();expect(rendered()).toContain("Review count change+2 net2026-09-18 → 2026-09-25 · LAST CONFIRMED · refresh unavailable");});
 it("shows unknown comparison when only one confirmed snapshot exists",async()=>{reputationBody={...reputation,reviewCountChange:{state:"NO_BASELINE",net:null,fromDate:null,toDate:"2026-09-25"}};await mount();expect(rendered()).toContain("Review count changeUNKNOWNNo earlier confirmed snapshot");expect(rendered()).not.toContain("0 net");});
 it("shows a net decrease without describing missing individual reviews",async()=>{reputationBody={...reputation,reviewCountChange:{...reputation.reviewCountChange,net:-2}};await mount();expect(rendered()).toContain("Review count change-2 net");expect(rendered()).toContain("additions and removals are not identified");});
 it("keeps measured rating precision and presents the confirmed October comparison",async()=>{reputationBody={...reputation,hostelworld:{...reputation.hostelworld,rating:9.32,reviewCount:1266,asOf:"2026-10-19",sourceStatus:"CURRENT"},reviewCountChange:{state:"AVAILABLE",net:2,fromDate:"2026-10-12",toDate:"2026-10-19"}};await mount();expect(rendered()).toContain("9.32 / 10");expect(rendered()).toContain("+2 net2026-10-12 → 2026-10-19 · CURRENT");});
 it("distinguishes measured zero net change from unknown individual review coverage",async()=>{reputationBody={...reputation,reviewCountChange:{...reputation.reviewCountChange,net:0}};await mount();expect(rendered()).toContain("Review count change0 net");expect(rendered()).toContain("Individual review text is not connected");});
});

it('renders the authorized minimal title/status/Standard, preserving rating and Signals destination',async()=>{signalsBody={ok:true,signals:{sourceStatus:'CURRENT',active:1,attention:1,strongest:{title:'Reported poor reception service',severity:'ATTENTION',status:'WATCHING',standardLabel:'Human Welcome'}}};await mount();expect(rendered()).toContain('Reported poor reception service');expect(rendered()).toContain('WATCHING');expect(rendered()).toContain('Human Welcome');expect(view!.root.findAllByType('a').at(-1)!.props.href).toBe('/operations/signals');expect(rendered()).toContain('8.7 / 10');expect(rendered()).toContain('Review count change+2 net');});
it('never shares an in-flight management response across Auth IDs',async()=>{let finish:any;vi.stubGlobal('fetch',vi.fn((url:string)=>url.endsWith('=hostelworld')?Promise.resolve(Response.json(reputation)):session.user.id==='pulse-reader'?new Promise(r=>finish=r):Promise.resolve(Response.json({ok:true,signals:{sourceStatus:'CURRENT',active:1,attention:1,strongest:{title:'Management review required',severity:'ATTENTION',status:'WATCHING'}}}))));await mount();session.user={id:'different-user',role:'Reception'};await act(async()=>view!.update(createElement(HouseGuestExperiencePulse)));await act(async()=>finish(Response.json({ok:true,signals:{sourceStatus:'CURRENT',active:1,attention:1,strongest:{title:'PRIVATE TITLE',severity:'ATTENTION',status:'WATCHING',standardLabel:'Human Welcome'}}})));expect(rendered()).toContain('Management review required');expect(rendered()).not.toContain('PRIVATE TITLE');});
it('drops retained detail immediately when the same account loses its access profile',async()=>{signalsBody={ok:true,signals:{sourceStatus:'CURRENT',active:1,attention:1,strongest:{title:'PRIVATE TITLE',severity:'ATTENTION',status:'WATCHING',standardLabel:'Human Welcome'}}};await mount();expect(rendered()).toContain('PRIVATE TITLE');session.profile={permissions:['HOUSE_OVERVIEW_VIEW'],properties:['8335835769864192']};signalsBody=failedSignals;await act(async()=>view!.update(createElement(HouseGuestExperiencePulse)));expect(rendered()).not.toContain('PRIVATE TITLE');expect(rendered()).toContain('SOURCE UNAVAILABLE');});
