import React,{createElement} from "react";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import HousekeepingPage from "@/app/operations/housekeeping/page";
import type {CloudbedsWorkItem,CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import {housekeepingQueueView} from '@/domain/housekeeping-queue-view';

const mocks=vi.hoisted(()=>({date:"2026-10-01",work:{} as any,readDate:'',poll:null as null|(()=>Promise<unknown>)}));
vi.mock("@/components/HouseRuntime",()=>({useHouseRuntime:()=>({state:{operatingDate:mocks.date,guestCases:[],scheduleAssignments:[]},addAudit:vi.fn()})}));
vi.mock("@/lib/use-cloudbeds-work-state",()=>({useCloudbedsWorkState:(date:string)=>{mocks.readDate=date;return{work:mocks.work,sync:{status:"SYNCED",revision:3}}}}));
const item=(id:string,patch:Partial<CloudbedsWorkItem>={}):CloudbedsWorkItem=>({id,kind:"TURNOVER",reservationID:`synthetic-${id}`,guestName:"Synthetic guest",roomID:`unit-${id}`,roomName:"24 - bed 1",houseRoomId:"room-24",houseRoomNumber:24,houseRoomName:"El Sunburn",mappingConfidence:"EXACT_LABEL",floor:3,bedNumber:1,units:1,priority:"STANDARD",ownerFunction:"Cleaning",dueAt:"Today",outcome:"Verified ready",evidence:"Confirmed departure",workReleased:true,...patch});
const queue=(turnover:CloudbedsWorkItem[]=[],patch:Partial<CloudbedsWorkQueue>={}):CloudbedsWorkQueue=>({ok:true,date:mocks.date,asOf:"2026-10-01T18:00:00Z",sourceFreshness:"LIVE",housekeepingAvailable:true,counts:{turnoverItems:turnover.length,arrivalReadinessItems:0,sameDayTurnarounds:0,unassignedDepartures:0,unassignedArrivals:0},turnover,arrivalReadiness:[],...patch});
let view:ReactTestRenderer|undefined;
const text=(node:any):string=>typeof node==="string"?node:(node?.children??[]).map(text).join("");
const mount=async()=>{await act(async()=>{view=create(createElement(HousekeepingPage))})};
const values=()=>view!.root.findAll(node=>node.props.className==="hk-kpi311").map(node=>text({children:node.findByType("b").children}));
const output=()=>text(view!.toJSON());
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-01T18:00:00Z'));
 vi.stubGlobal("React",React);vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
 mocks.date="2026-10-01";mocks.work={};mocks.poll=null;
 vi.stubGlobal("window",{setInterval:vi.fn(fn=>{mocks.poll=fn;return 1}),clearInterval:vi.fn()});
 vi.stubGlobal("fetch",vi.fn(async()=>Response.json(queue())));
});
afterEach(async()=>{if(view){await act(async()=>view!.unmount());view=undefined}vi.unstubAllGlobals();vi.useRealTimers()});
describe("Housekeeping known zero versus unavailable demand",()=>{
 it('renders identical work, controls and disclosures from the smaller initial payload, then refreshes and reopens',async()=>{
  mocks.work={submitted:{status:'SUBMITTED',evidence:[]},verified:{status:'VERIFIED',evidence:[]}};
  const source=queue([item('open'),item('submitted'),item('verified'),item('hold',{roomOccupied:true,workReleased:false}),item('blocked')],{physicalBlocks:{status:'CURRENT',unitIds:['unit-blocked']},arrivalReadiness:[item('normal-arrival',{kind:'ARRIVAL_READY',ownerFunction:'Front Desk',outcome:'Not a Cleaning card'}),item('mapping',{kind:'RECONCILE',ownerFunction:'Front Desk',mappingConfidence:'UNMAPPED',outcome:'Unmapped arrival requires reconciliation'})]});
  const original=JSON.stringify(source);let smaller=false;const request=vi.fn(async(_url:string)=>Response.json(smaller?housekeepingQueueView(source):source));vi.stubGlobal('fetch',request);
  await mount();const full=JSON.stringify(view!.toJSON());expect(output()).toContain('Unmapped arrival requires reconciliation');expect(output()).toContain('Verified ready today');expect(output()).not.toContain('Not a Cleaning card');
  await act(async()=>view!.unmount());view=undefined;smaller=true;await mount();expect(JSON.stringify(view!.toJSON())).toBe(full);
  await act(async()=>{await mocks.poll!()});expect(JSON.stringify(view!.toJSON())).toBe(full);expect(request.mock.calls.every(([url])=>url==='/api/integrations/cloudbeds/operations?view=housekeeping')).toBe(true);expect(JSON.stringify(source)).toBe(original);
 });
 it('renders restricted Cleaning physical holds from the server projection and admits only newly reconciled work',async()=>{
  let source=queue([item('unit')],{physicalBlocks:{status:'CURRENT',unitIds:['unit-unit']}});
  const request=vi.fn(async(url:string,init:any)=>url.split('?')[0].endsWith('/operations')?Response.json(source):Response.json({ok:true,committed:true,workState:{status:'IN_PROGRESS',evidence:[]},workRevision:4}));vi.stubGlobal('fetch',request);
  await mount();expect(output()).toContain('standing physical hold');expect(view!.root.findAllByType('button').filter(n=>text(n)==='Start')).toHaveLength(0);
  source={...source,physicalBlocks:{status:'CURRENT',unitIds:[]}};await act(async()=>{await mocks.poll!()});
  const start=view!.root.findAllByType('button').find(n=>text(n)==='Start')!;expect(start).toBeDefined();await act(async()=>{await start.props.onClick()});
  expect(output()).toContain('cleaning started');expect(request.mock.calls.filter(([url])=>url==='/api/housekeeping/work')).toHaveLength(1);expect(values()[6]).toBe('0');
 });
 it('keeps physical-control read failure UNKNOWN and disables Cleaning without exposing Guest data',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json(queue([item('unit')],{physicalBlocks:{status:'UNAVAILABLE',unitIds:null}}))));await mount();
  expect(output()).toContain('READINESS UNKNOWN');expect(output()).toContain('physical controls are unavailable');expect(view!.root.findAllByType('button').filter(n=>text(n)==='Start')).toHaveLength(0);
 });
 it('uses the admitted prelaunch calendar date for canonical work and actions while leaving the House date unchanged',async()=>{
  vi.setSystemTime(new Date('2026-10-01T06:00:00-06:00'));mocks.date='2026-09-30';
  const request=vi.fn(async(url:string,init:any)=>url.split('?')[0].endsWith('/operations')?Response.json(queue([item('current')],{date:'2026-10-01',asOf:new Date().toISOString(),prelaunchCalendarAdmission:true})):Response.json({ok:true,workRevision:4,workState:{status:'IN_PROGRESS',evidence:[]}}));vi.stubGlobal('fetch',request);
  await mount();expect(mocks.readDate).toBe('2026-10-01');expect(mocks.date).toBe('2026-09-30');
  const start=view!.root.findAllByType('button').find(node=>text(node)==='Start')!;await act(async()=>{await start.props.onClick()});
  expect(JSON.parse(request.mock.calls.find(([url])=>url==='/api/housekeeping/work')![1].body).date).toBe('2026-10-01');expect(output()).toContain('cleaning started');
  await act(async()=>view!.unmount());view=undefined;await mount();expect(mocks.readDate).toBe('2026-10-01');
 });
 it.each([false,undefined])('preserves the existing pre07 date denial when prelaunch admission is %s',async flag=>{
  vi.setSystemTime(new Date('2026-10-01T06:00:00-06:00'));mocks.date='2026-09-30';vi.stubGlobal('fetch',vi.fn(async()=>Response.json(queue([],{date:'2026-10-01',asOf:new Date().toISOString(),prelaunchCalendarAdmission:flag}))));await mount();expect(output()).toContain('SOURCE UNAVAILABLE');expect(values()).toEqual(Array(7).fill('N/A'));
 });
 it('shows a due-today departure as awaiting the configured checkout before 11:00 without hiding source conflicts',async()=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-12T16:59:00Z'));mocks.date='2026-11-12';
  const departure=item('departure-reconcile-2026-11-12-synthetic:unit',{kind:'RECONCILE',ownerFunction:'Front Desk',readinessReason:'DEPARTURE',workReleased:false,dueAt:'Resolve now',outcome:'Confirm physical departure'});
  const conflict=item('conflict',{kind:'RECONCILE',ownerFunction:'Front Desk',readinessReason:'OCCUPANCY_CONFLICT',workReleased:false,dueAt:'Resolve now',outcome:'Conflicting current occupants require reconciliation'});
  const source=queue([departure,conflict],{asOf:'2026-11-12T16:58:00Z'});const before=JSON.stringify(source);
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json(source)));await mount();
  expect(output()).toContain('Await checkout · 11:00');
  expect(output()).toContain('1 upcoming departure · earliest scheduled checkout 11:00');
  expect(output()).toContain('1 unresolved departure / mapping / assignment item');
  const disclosure=view!.root.findAllByType('details').find(node=>text(node).includes('upcoming departure'))!;expect(disclosure.props.open).toBeUndefined();
  expect(output()).toContain('Conflicting current occupants require reconciliation');
  expect(output().match(/Resolve now/g)).toHaveLength(1);
  expect(JSON.stringify(source)).toBe(before);
  await act(async()=>view!.unmount());view=undefined;await mount();expect(output()).toContain('Await checkout · 11:00');
 });
 it('keeps a morning list out of the urgent counter and promotes it after checkout on the existing refresh',async()=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-12T14:20:00Z'));mocks.date='2026-11-12';
  const departure=item('departure-reconcile-2026-11-12-synthetic:unit',{kind:'RECONCILE',ownerFunction:'Front Desk',readinessReason:'DEPARTURE',workReleased:false,dueAt:'Resolve now'});
  const source=queue([departure],{asOf:'2026-11-12T14:19:00Z'});const request=vi.fn(async()=>Response.json(source));vi.stubGlobal('fetch',request);await mount();
  expect(output()).toContain('1 upcoming departure');expect(output()).not.toContain('unresolved departure / mapping');expect(output()).not.toContain('Resolve now');
  vi.setSystemTime(new Date('2026-11-12T17:00:00Z'));await act(async()=>{await mocks.poll!()});
  expect(output()).not.toContain('upcoming departure');expect(output()).toContain('1 unresolved departure / mapping');expect(output()).toContain('Resolve now');expect(request).toHaveBeenCalledTimes(2);
 });
 it('keeps a genuinely late departure actionable at the configured checkout boundary',async()=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-12T17:00:00Z'));mocks.date='2026-11-12';
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json(queue([item('departure-reconcile-2026-11-12-synthetic:unit',{kind:'RECONCILE',ownerFunction:'Front Desk',readinessReason:'DEPARTURE',workReleased:false,dueAt:'Resolve now',outcome:'Confirm physical departure'})]))));
  await mount();expect(output()).toContain('Resolve now');expect(output()).not.toContain('Await checkout');
 });
 it("keeps valid work actionable while the unlinked unit stays UNKNOWN across remount",async()=>{
  mocks.work={broken:{status:"VERIFIED",evidence:[]}};const source=queue([item("valid"),item("broken")],{turnoverGovernance:{status:"INCOMPLETE",reason:"INCOMPLETE_GOVERNED_LINKAGE",eligibleTurnovers:2,linkedTurnovers:1,issues:[{workId:"broken",sourceRef:"broken",reason:"TERMINAL_REQUIREMENT",requirementIds:["original-id"]}]}});
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json(source)));await mount();expect(output()).toContain("READINESS UNKNOWN");expect(output()).toContain("Management must reconcile");expect(values()[6]).toBe("0");expect(view!.root.findAllByType("button").filter(node=>text(node)==="Start")).toHaveLength(1);expect(mocks.work.broken.status).toBe("VERIFIED");
  await act(async()=>view!.unmount());view=undefined;await mount();expect(output()).toContain("Governed Requirement reconciliation required");expect(values()[6]).toBe("0");
 });
 it("renders authoritative zero only from a valid complete current queue",async()=>{await mount();expect(values()).toEqual(Array(7).fill("0"));expect(output()).toContain("No released turnover work in the 2026-10-01 source snapshot");expect(output()).not.toContain("SOURCE UNAVAILABLE")});
 it("loads real demand without a Cleaning assignment and preserves submitted/ready sections",async()=>{
  mocks.work={open:{status:"IN_PROGRESS",evidence:[]},submitted:{status:"SUBMITTED",evidence:[]},verified:{status:"VERIFIED",evidence:[]}};
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json(queue([item("open"),item("held",{workReleased:false}),item("submitted"),item("verified")]))));
  await mount();expect(values()).toEqual(["4","1","1","0","0","1","1"]);expect(output()).toContain("Submit for verification");expect(output()).toContain("Verified ready today");expect(output()).not.toContain("SOURCE UNAVAILABLE");
 });
 it("uses N/A while the initial source request is still pending",async()=>{vi.stubGlobal("fetch",vi.fn(()=>new Promise(()=>{})));await mount();expect(values()).toEqual(Array(7).fill("N/A"));expect(output()).not.toContain("Nothing waiting")});
 it.each([502,503,504,401])("fails HTTP %s closed without false zero or empty verification claims",async status=>{vi.stubGlobal("fetch",vi.fn(async()=>Response.json({ok:false,error:"Queue unavailable"},{status})));await mount();expect(values()).toEqual(Array(7).fill("N/A"));expect(output()).toContain("SOURCE UNAVAILABLE");expect(output()).not.toMatch(/Nothing waiting|Nothing is waiting for Front Desk verification|0 rooms|0 due/)});
 it.each([{sourceFreshness:"STALE"},{sourceFreshness:"UNAVAILABLE"},{housekeepingAvailable:false},{date:"2026-09-30"},{asOf:"invalid"},{turnover:null},{counts:null}])("rejects stale, partial or malformed successful data %j",async patch=>{vi.stubGlobal("fetch",vi.fn(async()=>Response.json({...queue(),...patch})));await mount();expect(values()).toEqual(Array(7).fill("N/A"));expect(output()).toContain("SOURCE UNAVAILABLE")});
 it("does not present an in-memory prior queue as fresh after a failed refresh; recovers next time",async()=>{
  const request=vi.fn().mockResolvedValueOnce(Response.json(queue([item("open")]))).mockRejectedValueOnce(new Error("Network failed")).mockResolvedValueOnce(Response.json(queue()));vi.stubGlobal("fetch",request);
  await mount();expect(values()[0]).toBe("1");await act(async()=>{await mocks.poll!()});expect(values()).toEqual(Array(7).fill("N/A"));expect(output()).not.toContain("Start cleaning");
  await act(async()=>{await mocks.poll!()});expect(values()).toEqual(Array(7).fill("0"));expect(output()).not.toContain("SOURCE UNAVAILABLE");expect(request.mock.calls.every(([,init])=>!init.method)).toBe(true);
 });
 it("keeps source failure as N/A after a full page remount",async()=>{vi.stubGlobal("fetch",vi.fn(async()=>Response.json({ok:false,error:"Unavailable"},{status:502})));await mount();await act(async()=>view!.unmount());view=undefined;await mount();expect(values()).toEqual(Array(7).fill("N/A"))});
 it("keeps Start → Submit on the canonical action endpoint and exposes the verification result",async()=>{
  const request=vi.fn(async(url:string,init:any)=>url.split('?')[0].endsWith("/operations")?Response.json(queue([item("open")])):Response.json({ok:true,workRevision:4,workState:{status:JSON.parse(init.body).action==="START"?"IN_PROGRESS":"SUBMITTED",evidence:[]}}));vi.stubGlobal("fetch",request);
  await mount();const button=(label:string)=>view!.root.findAllByType("button").find(node=>text({children:node.children})===label)!;
  await act(async()=>{await button("Start").props.onClick()});expect(output()).toContain("cleaning started");
  await act(async()=>{await button("Submit for verification").props.onClick()});expect(output()).toContain("Waiting for Front Desk verification");expect(values()[5]).toBe("1");expect(values()[6]).toBe("0");
  expect(request.mock.calls.filter(([url])=>url==="/api/housekeeping/work").map(([,init])=>JSON.parse(init.body).action)).toEqual(["START","SUBMIT"]);
 });
});
