import {teamExperience} from '@/lib/team-experience';
import React,{createElement} from "react";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import HousekeepingPage from "@/app/operations/housekeeping/page";
import type {CloudbedsWorkItem,CloudbedsWorkQueue,CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {pauseClientSecurity} from '@/lib/client-security-context';

const mock=vi.hoisted(()=>({work:{} as Record<string,CloudbedsWorkState>,revision:10,audit:vi.fn()}));
vi.mock("@/components/HouseRuntime",()=>({useHouseRuntime:()=>({state:{operatingDate:"2026-10-01",guestCases:[],scheduleAssignments:[]},addAudit:mock.audit})}));
vi.mock("@/lib/use-cloudbeds-work-state",()=>({useCloudbedsWorkState:()=>({work:mock.work,sync:{status:"SYNCED",revision:mock.revision}})}));
const item=(id:string):CloudbedsWorkItem=>({id,kind:"TURNOVER",reservationID:`synthetic-${id}`,guestName:"Synthetic guest",roomID:`unit-${id}`,roomName:`Bed ${id}`,houseRoomId:"synthetic-room",units:1,priority:"STANDARD",ownerFunction:"Cleaning",dueAt:"Today",outcome:"Clean and independently verify",evidence:"Confirmed departure",workReleased:true});
const source:CloudbedsWorkQueue={ok:true,date:"2026-10-01",asOf:"2026-10-01T18:00:00Z",sourceFreshness:"LIVE",housekeepingAvailable:true,counts:{turnoverItems:3,arrivalReadinessItems:0,sameDayTurnarounds:0,unassignedDepartures:0,unassignedArrivals:0},turnover:[item("A"),item("B"),item("C")],arrivalReadiness:[]};
type Pending={action:string;resolve:(response:Response)=>void};
let pending:Record<string,Pending>,view:ReactTestRenderer|undefined,request:ReturnType<typeof vi.fn>;
const text=(node:any):string=>typeof node==="string"?node:(node?.children??[]).map(text).join("");
const output=()=>text(view!.toJSON());
const card=(id:string)=>view!.root.findAll(node=>typeof node.props.className==="string"&&node.props.className.split(" ").includes("hk-work311")).find(node=>text(node).includes(`Bed ${id}`))!;
const click=async(id:string,label:string)=>{await act(async()=>{card(id).findAllByType("button").find(node=>text(node)===label)!.props.onClick()})};
const mount=async()=>{await act(async()=>{view=create(createElement(HousekeepingPage))})};
const rerender=async()=>{await act(async()=>view!.update(createElement(HousekeepingPage)))};
const finish=async(id:string,status="IN_PROGRESS",revision=11,at="2026-10-01T18:01:00Z")=>{await act(async()=>pending[id].resolve(Response.json({ok:true,workState:{status,evidence:[],updatedAt:at,updatedBy:"Synthetic operator"},workRevision:revision})))};
const fail=async(id:string)=>{await act(async()=>pending[id].resolve(Response.json({ok:false,error:"Permission required: CLEANING_START."},{status:403})))};
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(source.asOf));
 mock.work={};mock.revision=10;mock.audit.mockClear();pending={};
 vi.stubGlobal("React",React);vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
 vi.stubGlobal("window",{setInterval:vi.fn(()=>1),clearInterval:vi.fn(),requestAnimationFrame:vi.fn(callback=>callback(performance.now()))});
 request=vi.fn((url:string,init?:RequestInit)=>url.split('?')[0].endsWith("/operations")?Promise.resolve(Response.json(source)):new Promise<Response>(resolve=>{const body=JSON.parse(String(init!.body));pending[body.workId]={action:body.action,resolve}}));vi.stubGlobal("fetch",request);
});
afterEach(async()=>{if(view){await act(async()=>view!.unmount());view=undefined}vi.unstubAllGlobals();vi.useRealTimers()});

describe("independent Housekeeping actions",()=>{
 it('keeps a lost response unconfirmed and checks the canonical state read-only without replaying the captured Start handler',async()=>{
  await mount();const staleStart=card('A').findAllByType('button')[0].props.onClick;
  request.mockRejectedValueOnce(new TypeError('Response lost'));await click('A','Start');expect(text(card('A'))).toContain('save unconfirmed');expect(card('A').findAllByType('button').find(n=>text(n)==='Start')!.props.disabled).toBe(true);
  await act(async()=>staleStart());expect(request.mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(1);
  const state={status:'IN_PROGRESS',evidence:[],updatedAt:'2026-10-01T18:01:00Z',updatedBy:'Original synthetic actor'};
  request.mockResolvedValueOnce(Response.json({scope:'housekeeping-2026-10-01',revision:11})).mockResolvedValueOnce(Response.json({scope:'housekeeping-2026-10-01',revision:11,state:{A:state},removedIds:[]}));await click('A','Check saved work');
  expect(card('A').props.className).toContain('in_progress');expect(text(card('A'))).toContain('no receipt identifies this attempt');expect(text(card('A'))).not.toContain('Saved cleaning state confirmed');expect(request.mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(1);
  mock.work.A={...state,status:'IN_PROGRESS'};await act(async()=>view!.unmount());view=undefined;await mount();expect(card('A').props.className).toContain('in_progress');expect(text(card('A'))).not.toContain('SAVED');expect(request.mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(1);
 });
 it('keeps a failed read-only confirmation visible without losing a durable state or repeating the physical action',async()=>{
  await mount();await click('A','Start');await act(async()=>pending.A.resolve(Response.json({ok:false,committed:true,workRevision:11,workState:{status:'IN_PROGRESS',evidence:[]},error:'Requirement confirmation incomplete'},{status:503})));
  request.mockResolvedValueOnce(Response.json({error:'Read unavailable'},{status:503}));await click('A','Check saved work');expect(card('A').props.className).toContain('in_progress');expect(text(card('A'))).toContain('confirmation is unavailable');expect(request.mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(1);
 });
 it('ignores a late confirmation after security verification changes',async()=>{
  await mount();await click('A','Start');await act(async()=>pauseClientSecurity('synthetic access changed'));await finish('A');expect(text(card('A'))).not.toContain('SAVED');expect(mock.audit).not.toHaveBeenCalled();
 });
 it("shows START A and START B immediately while both canonical requests remain pending",async()=>{
  await mount();const started=performance.now();await click("A","Start");await click("B","Start");
  expect(card("A").props.className).toContain("in_progress");expect(card("B").props.className).toContain("in_progress");
  expect(text(card("A"))).toContain("SAVING");expect(text(card("B"))).toContain("SAVING");expect(performance.now()-started).toBeLessThan(300);
  expect(card("C").findAllByType("button")[0].props.disabled).toBe(false);
 });
 it("keeps three independently pending START actions",async()=>{await mount();for(const id of ["A","B","C"])await click(id,"Start");for(const id of ["A","B","C"]){expect(card(id).props.className).toContain("in_progress");expect(text(card(id))).toContain("SAVING")}});
 it("finishing A does not clear B's busy state",async()=>{await mount();await click("A","Start");await click("B","Start");await finish("A");expect(text(card("A"))).toContain("SAVED");expect(text(card("B"))).toContain("SAVING");expect(card("B").findAllByType("button")[0].props.disabled).toBe(true)});
 it("preserves successes delivered in reverse order",async()=>{await mount();await click("A","Start");await click("B","Start");await finish("B","IN_PROGRESS",12);await finish("A","IN_PROGRESS",11);expect(card("A").props.className).toContain("in_progress");expect(card("B").props.className).toContain("in_progress")});
 it("SUBMIT A and START B remain independent before and after their confirmations",async()=>{mock.work.A={status:"IN_PROGRESS",evidence:[]};await mount();await click("A","Submit for verification");await click("B","Start");expect(card("A").props.className).toContain("submitted");expect(card("B").props.className).toContain("in_progress");await finish("B");await finish("A","SUBMITTED",12);expect(text(card("A"))).toContain("Waiting for Front Desk verification");expect(card("B").props.className).toContain("in_progress");expect(output()).toContain("Front Desk verification due")});
 it("a rejected START A rolls back only A and reports the failed bed with a retry",async()=>{await mount();await click("A","Start");await click("B","Start");await finish("B");await fail("A");expect(card("A").props.className.split(" ")).toContain("open");expect(text(card("A"))).toContain("Bed A");expect(text(card("A"))).toContain("Permission required");expect(card("A").findAllByType("button").some(node=>text(node)==="Start")).toBe(true);expect(card("B").props.className).toContain("in_progress");expect(text(card("B"))).not.toContain("Permission required")});
 it("a rejected SUBMIT A restores only A's CLEANING state",async()=>{mock.work.A={status:"IN_PROGRESS",evidence:[]};await mount();await click("A","Submit for verification");await click("B","Start");await finish("B");await fail("A");expect(card("A").props.className).toContain("in_progress");expect(card("B").props.className).toContain("in_progress");expect(text(card("A"))).toContain("Permission required")});
 it("does not duplicate a same-item request while pending",async()=>{await mount();const start=card("A").findAllByType("button")[0].props.onClick;await act(async()=>{start();start()});expect(request.mock.calls.filter(([url])=>url==="/api/housekeeping/work")).toHaveLength(1)});
 it("checks durable A read-only when confirmation fails without affecting B",async()=>{
  await mount();await click("A","Start");await click("B","Start");await finish("B");
  const state={status:"IN_PROGRESS",evidence:[],updatedAt:"2026-10-01T18:01:00Z",updatedBy:"Synthetic operator"};
  await act(async()=>pending.A.resolve(Response.json({ok:false,committed:true,workRevision:11,workState:state,error:"Cleaning state saved; Requirement confirmation incomplete."},{status:503})));
  expect(card("A").props.className).toContain("in_progress");expect(text(card("A"))).toContain("confirmation incomplete");expect(text(card("B"))).toContain("SAVED");
  request.mockImplementationOnce(()=>Promise.resolve(Response.json({scope:"housekeeping-2026-10-01",revision:11,state:{A:state},removedIds:[]})));
  await click("A","Check saved work");
  expect(request.mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(2);
  expect(request.mock.lastCall?.[0]).toContain('/api/housekeeping/work?');expect(request.mock.lastCall?.[1]?.method).toBeUndefined();
  expect(text(card("A"))).toContain("Saved cleaning state confirmed");expect(text(card("A"))).toContain("Requirement confirmation remains incomplete");expect(text(card("B"))).toContain("SAVED");
 });
 it("older equal-timestamp remote OPEN cannot replace an acknowledged START",async()=>{await mount();await click("A","Start");await finish("A");mock.work={...mock.work,A:{status:"OPEN",evidence:[],updatedAt:"2026-10-01T18:01:00Z"}};await rerender();expect(card("A").props.className).toContain("in_progress")});
 it("invalid timestamps cannot revert acknowledged canonical state",async()=>{await mount();await click("A","Start");await finish("A","IN_PROGRESS",11,"invalid");mock.work={...mock.work,A:{status:"OPEN",evidence:[],updatedAt:"invalid"}};await rerender();expect(card("A").props.className).toContain("in_progress")});
 it("missing timestamps and a missing older snapshot item cannot revert an acknowledged START",async()=>{await mount();await click("A","Start");await finish("A");mock.work={A:{status:"OPEN",evidence:[]}};await rerender();expect(card("A").props.className).toContain("in_progress");mock.work={};await rerender();expect(card("A").props.className).toContain("in_progress")});
 it("accepts a genuinely newer canonical remote submission by revision",async()=>{await mount();await click("A","Start");await finish("A");mock.revision=12;mock.work={...mock.work,A:{status:"SUBMITTED",evidence:[],updatedAt:"2026-10-01T18:01:00Z"}};await rerender();expect(card("A").props.className).toContain("submitted")});
 it("finds all confirmed states again on remount from canonical persisted records",async()=>{await mount();for(const id of ["A","B","C"])await click(id,"Start");for(const id of ["A","B","C"])await finish(id);mock.work=Object.fromEntries(["A","B","C"].map(id=>[id,{status:"IN_PROGRESS",evidence:[],updatedAt:"2026-10-01T18:01:00Z"}]));await act(async()=>view!.unmount());view=undefined;await mount();for(const id of ["A","B","C"])expect(card(id).props.className).toContain("in_progress")});
});

let timingFrames:Array<()=>void>=[];
const enableTiming=()=>{teamExperience.reset();teamExperience.configure(true,'SYNTHETIC_MOBILE');timingFrames=[];vi.stubGlobal('document',{visibilityState:'visible'});vi.stubGlobal('requestAnimationFrame',(f:()=>void)=>{timingFrames.push(f);return timingFrames.length});};
const paintTiming=async()=>act(async()=>{timingFrames.splice(0).forEach(f=>f());timingFrames.splice(0).forEach(f=>f())});
afterEach(()=>teamExperience.reset());

it('times independent cleaning taps with mixed confirmed/rejected outcomes and no false remount durability sample',async()=>{enableTiming();await mount();await paintTiming();expect(teamExperience.snapshot().samples.filter(s=>s.metric==='OPEN')).toMatchObject([{flow:'CLEANING',outcome:'CONFIRMED'}]);await click('A','Start');await click('B','Start');await finish('B');await fail('A');await paintTiming();expect(teamExperience.snapshot().samples.filter(s=>s.metric==='SAVE').map(s=>s.outcome)).toEqual(['FAILED','CONFIRMED']);await act(async()=>view!.unmount());view=undefined;await mount();await paintTiming();expect(teamExperience.snapshot().samples.filter(s=>s.metric==='REOPEN')).toEqual([])});
it('times checked cleaning state only from the original receipt and retains its incomplete Requirement qualification',async()=>{enableTiming();await mount();await click('A','Start');const state={status:'IN_PROGRESS',evidence:[]};await act(async()=>pending.A.resolve(Response.json({ok:false,committed:true,workRevision:11,workState:state,error:'Requirement incomplete'},{status:503})));await paintTiming();expect(teamExperience.snapshot().samples.filter(s=>s.metric==='SAVE')).toMatchObject([{outcome:'UNCONFIRMED'}]);request.mockResolvedValueOnce(Response.json({scope:'housekeeping-2026-10-01',revision:11,state:{A:state},removedIds:[]}));await click('A','Check saved work');await paintTiming();expect(teamExperience.snapshot().samples.filter(s=>s.metric==='SAVE')).toMatchObject([{outcome:'CONFIRMED',confirmation:'AFTER_CHECKING'}]);expect(text(card('A'))).toContain('Requirement confirmation remains incomplete');expect(request.mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(1)});
