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
const kpi=(name:string)=>view!.root.findByProps({'data-guest-kpi':name});
beforeEach(()=>{
 session.user={id:"pulse-reader",role:"Owner"};session.profile={permissions:"ALL",properties:"ALL"};refreshes=[];reputationBody=reputation;signalsBody=signals;vi.stubGlobal("React",React);vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
 vi.stubGlobal("window",{setInterval:vi.fn((fn:()=>void)=>{refreshes.push(fn);return refreshes.length}),clearInterval:vi.fn()});
 vi.stubGlobal("fetch",vi.fn(async(url:string)=>Response.json(url.endsWith("=hostelworld")?reputationBody:signalsBody)));
});
afterEach(async()=>{if(view){await act(async()=>view!.unmount());view=undefined}vi.restoreAllMocks();vi.unstubAllGlobals()});
describe("C4 independent Guest Experience presentation",()=>{
 it("shows retained reputation, valid zero and explicit disconnected review integration",async()=>{
  await mount();expect(rendered()).toContain("8.7 / 10432 reviewsAGING · SEP 25");expect(rendered()).toContain("Guest signals0No active Three-S Guest Experience signals recorded");expect(rendered()).toContain("Review change+2Net reviewsSEP 18–25");expect(rendered()).toContain("Individual review text is not connected");expect(rendered()).toContain("Zero recorded signals does not mean zero complaints");expect(rendered()).not.toContain("New reviews");
 });
 it("preserves last confirmed rating after a failed refresh",async()=>{
  await mount();reputationBody=failedReputation;await refresh();expect(rendered()).toContain("8.7 / 10432 reviewsLAST CONFIRMED · AGING");expect(rendered()).not.toContain("NO SNAPSHOT");
 });
 it("preserves last confirmed rating after an HTTP failure",async()=>{
  await mount();vi.stubGlobal("fetch",vi.fn(async(url:string)=>url.endsWith("=hostelworld")?Response.json({ok:false},{status:502}):Response.json(signals)));await refresh();expect(rendered()).toContain("8.7 / 10432 reviewsLAST CONFIRMED");
 });
 it("shows canonical absence explicitly",async()=>{
  reputationBody={...failedReputation,hostelworldReadState:"NO_SNAPSHOT"};await mount();expect(rendered()).toContain("HostelworldNO SNAPSHOT");expect(rendered()).not.toContain("8.7 / 10");
 });
 it("does not claim NO SNAPSHOT when the initial canonical read fails",async()=>{
  reputationBody=failedReputation;await mount();expect(rendered()).toContain("HostelworldSOURCE UNAVAILABLE");expect(rendered()).not.toContain("NO SNAPSHOT");expect(rendered()).toContain("Guest signals0");expect(rendered()).toContain("Review changeSOURCE UNAVAILABLE");
 });
 it("shows canonical active count and strongest signal",async()=>{
  signalsBody={ok:true,signals:{sourceStatus:"CURRENT",active:3,attention:1,strongest:{title:"Noise follow up",severity:"ATTENTION",status:"ACTIVE"}}};await mount();expect(rendered()).toContain("Guest signals3Noise follow upATTENTION · ACTIVE");
 });
 it("does not blank Hostelworld when Signals fails",async()=>{
  signalsBody=failedSignals;await mount();expect(rendered()).toContain("Guest signalsSOURCE UNAVAILABLE");expect(rendered()).not.toContain("Reading Signals");expect(rendered()).toContain("8.7 / 10");
 });
 it("withdraws a previous signal count when refresh cannot establish current signals",async()=>{
  await mount();signalsBody=failedSignals;await refresh();expect(rendered()).toContain("Guest signalsSOURCE UNAVAILABLE");expect(rendered()).not.toContain("Guest signals0");
 });
 it("recovers successful zeros and snapshot reads on the next refresh",async()=>{
  reputationBody=failedReputation;signalsBody=failedSignals;await mount();reputationBody=reputation;signalsBody=signals;await refresh();expect(rendered()).toContain("8.7 / 10432 reviewsAGING");expect(rendered()).toContain("Guest signals0");expect(rendered()).not.toContain("SOURCE UNAVAILABLE");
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
 it("labels failed-refresh comparison as last confirmed instead of a live review increment",async()=>{await mount();reputationBody=failedReputation;await refresh();expect(rendered()).toContain("Review change+2Net reviewsSEP 18–25 · LAST CONFIRMED · refresh unavailable");});
 it("shows unknown comparison when only one confirmed snapshot exists",async()=>{reputationBody={...reputation,reviewCountChange:{state:"NO_BASELINE",net:null,fromDate:null,toDate:"2026-09-25"}};await mount();expect(rendered()).toContain("Review changeUNKNOWNNet reviewsNo earlier confirmed snapshot");expect(rendered()).not.toContain("0 net");});
 it("shows a net decrease without describing missing individual reviews",async()=>{reputationBody={...reputation,reviewCountChange:{...reputation.reviewCountChange,net:-2}};await mount();expect(rendered()).toContain("Review change-2Net reviews");expect(rendered()).toContain("additions and removals are not identified");});
 it("keeps measured rating precision and presents the confirmed October comparison",async()=>{reputationBody={...reputation,hostelworld:{...reputation.hostelworld,rating:9.32,reviewCount:1266,asOf:"2026-10-19",sourceStatus:"CURRENT"},reviewCountChange:{state:"AVAILABLE",net:2,fromDate:"2026-10-12",toDate:"2026-10-19"}};await mount();expect(rendered()).toContain("9.32 / 10");expect(rendered()).toContain("+2Net reviewsOCT 12–19");});
 it("distinguishes measured zero net change from unknown individual review coverage",async()=>{reputationBody={...reputation,reviewCountChange:{...reputation.reviewCountChange,net:0}};await mount();expect(rendered()).toContain("Review change0Net reviews");expect(rendered()).toContain("Individual review text is not connected");});
});

it('renders the authorized minimal title/status/Standard, preserving rating and Signals destination',async()=>{signalsBody={ok:true,signals:{sourceStatus:'CURRENT',active:1,attention:1,strongest:{title:'Reported poor reception service',severity:'ATTENTION',status:'WATCHING',standardLabel:'Human Welcome'}}};await mount();expect(rendered()).toContain('Reported poor reception service');expect(rendered()).toContain('WATCHING');expect(rendered()).toContain('Human Welcome');expect(view!.root.findAllByType('a').at(-1)!.props.href).toBe('/operations/signals');expect(rendered()).toContain('8.7 / 10');expect(rendered()).toContain('Review change+2Net reviews');});
it('never shares an in-flight management response across Auth IDs',async()=>{let finish:any;vi.stubGlobal('fetch',vi.fn((url:string)=>url.endsWith('=hostelworld')?Promise.resolve(Response.json(reputation)):session.user.id==='pulse-reader'?new Promise(r=>finish=r):Promise.resolve(Response.json({ok:true,signals:{sourceStatus:'CURRENT',active:1,attention:1,strongest:{title:'Management review required',severity:'ATTENTION',status:'WATCHING'}}}))));await mount();session.user={id:'different-user',role:'Reception'};await act(async()=>view!.update(createElement(HouseGuestExperiencePulse)));await act(async()=>finish(Response.json({ok:true,signals:{sourceStatus:'CURRENT',active:1,attention:1,strongest:{title:'PRIVATE TITLE',severity:'ATTENTION',status:'WATCHING',standardLabel:'Human Welcome'}}})));expect(rendered()).toContain('Management review required');expect(rendered()).not.toContain('PRIVATE TITLE');});
it('drops retained detail immediately when the same account loses its access profile',async()=>{signalsBody={ok:true,signals:{sourceStatus:'CURRENT',active:1,attention:1,strongest:{title:'PRIVATE TITLE',severity:'ATTENTION',status:'WATCHING',standardLabel:'Human Welcome'}}};await mount();expect(rendered()).toContain('PRIVATE TITLE');session.profile={permissions:['HOUSE_OVERVIEW_VIEW'],properties:['8335835769864192']};signalsBody=failedSignals;await act(async()=>view!.update(createElement(HouseGuestExperiencePulse)));expect(rendered()).not.toContain('PRIVATE TITLE');expect(rendered()).toContain('SOURCE UNAVAILABLE');});

describe('balanced Guest Experience hierarchy',()=>{
 it('uses canonical dynamic values with separate supporting text and complete authorized metadata',async()=>{
  reputationBody={...reputation,hostelworld:{...reputation.hostelworld,rating:9.34,reviewCount:1290,asOf:'2026-10-26',sourceStatus:'CURRENT'},reviewCountChange:{state:'AVAILABLE',net:24,fromDate:'2026-10-19',toDate:'2026-10-26'}};
  signalsBody={ok:true,signals:{sourceStatus:'CURRENT',active:1,attention:1,strongest:{title:'Reported poor reception service',severity:'ATTENTION',status:'WATCHING',standardLabel:'Human Welcome'}}};await mount();
  expect(['hostelworld','reviews','signals'].map(n=>text(kpi(n).findByType('b')))).toEqual(['9.34 / 10','+24','1']);
  expect(text(kpi('hostelworld'))).toContain('1,290 reviewsCURRENT · OCT 26');expect(text(kpi('reviews'))).toContain('Net reviewsOCT 19–26');expect(text(kpi('signals'))).toContain('Reported poor reception serviceATTENTION · WATCHING · Human Welcome');
 });
 it('has one shared caveat describing all three native links',async()=>{await mount();const note=view!.root.findAllByType('p').find(p=>text(p).startsWith('Review changes are aggregate counts'))!;expect(note).toBeDefined();expect(view!.root.findAllByType('p')).toHaveLength(1);expect(view!.root.findAllByType('a').map(a=>a.props['aria-describedby'])).toEqual([note.props.id,note.props.id,note.props.id]);expect(text(note)).toContain('Individual review text is not connected');expect(text(note)).toContain('additions and removals are not identified');expect(text(note)).toContain('not a complaint count');expect(text(note)).toContain('Zero recorded signals does not mean zero complaints');expect(view!.root.findAllByType('a').map(a=>a.props.href)).toEqual(['/operations/reputation','/operations/reputation','/operations/signals']);});
 it('retains full source dates and freshness in accessible metadata',async()=>{await mount();expect(kpi('hostelworld').findByType('time').props).toMatchObject({dateTime:'2026-09-25','aria-label':'2026-09-25'});expect(kpi('reviews').props['aria-label']).toContain('2026-09-18 to 2026-09-25, AGING');reputationBody=failedReputation;await refresh();expect(kpi('reviews').props['aria-label']).toContain('LAST CONFIRMED, refresh unavailable');});
 it.each([
  ['2026-09-30','2026-10-07','SEP 30–OCT 7'],
  ['2026-12-30','2027-01-06','DEC 30, 2026–JAN 6, 2027'],
  ['2026-10-26','2026-10-26','OCT 26–26'],
 ])('formats calendar-date metadata without shifting %s across midnight',async(fromDate,toDate,label)=>{reputationBody={...reputation,hostelworld:{...reputation.hostelworld,asOf:toDate},reviewCountChange:{state:'AVAILABLE',net:2,fromDate,toDate}};await mount();expect(text(kpi('reviews'))).toContain(label);expect(kpi('hostelworld').findByType('time').props.dateTime).toBe(toDate);});
 it('retains the full long permitted title while a restricted payload contains no Standard label',async()=>{const title='Reported '+('long unabridged guest Signal title '.repeat(8));signalsBody={ok:true,signals:{sourceStatus:'CURRENT',active:1,attention:1,strongest:{title,severity:'ATTENTION',status:'WATCHING',standardLabel:'Human Welcome'}}};await mount();expect(text(kpi('signals'))).toContain(title);session.user={id:'frontline-reader',role:'Reception'};signalsBody={ok:true,signals:{sourceStatus:'CURRENT',active:1,attention:1,strongest:{title:'Management review required',severity:'ATTENTION',status:'WATCHING'}}};await act(async()=>view!.update(createElement(HouseGuestExperiencePulse)));expect(text(kpi('signals'))).toContain('Management review required');expect(text(kpi('signals'))).not.toContain(title);expect(text(kpi('signals'))).not.toContain('Human Welcome');});
});
