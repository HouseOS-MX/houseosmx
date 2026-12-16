import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {createElement} from "react";
import * as React from "react";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {useBarInventoryStandard} from "@/lib/use-bar-inventory-standard";
import {BarInventoryThresholdPanel} from "@/components/BarInventoryThresholdPanel";
import InventoryPage from "@/app/operations/inventory/page";
import {emptyBarInventoryStandardState,type BarInventoryStandardState} from "@/domain/bar-inventory-standard";
vi.mock("next/link",()=>({default:({children,href}:{children:React.ReactNode;href:string})=>createElement("a",{href},children)}));
vi.mock('@/components/BarReplenishmentPanel',()=>({BarReplenishmentPanel:()=>null})); // Tested independently; this fixture exercises threshold readback.
vi.mock('@/components/BarManualPurchase',()=>({BarManualPurchase:({render}:{render:(action:React.ReactNode,form:React.ReactNode)=>React.ReactNode})=>render(null,null)})); // Amount-only authorization/persistence has its own fixture.
const auth=vi.hoisted(()=>({user:{id:'synthetic-owner',role:'Owner',active:true},profile:{permissions:'ALL',properties:['8335835769864192']},verification:'AUTHENTICATED'} as any));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>auth}));
let hook:ReturnType<typeof useBarInventoryStandard>,renderer:ReactTestRenderer|undefined,fetchMock:ReturnType<typeof vi.fn>;
const item={uuid:"X",supplyId:"X",name:"Item X",category:null,currentCountPresentation:6,presentationName:"case",presentationUnit:null};
const threshold=(minimum=4,ideal=12)=>({supplyUuid:item.uuid,supplyId:item.supplyId,name:item.name,unitLabel:"case",minimum,ideal,updatedAt:"now"});
const state=(minimum=4,ideal=12):BarInventoryStandardState=>({published:{version:1,status:"PUBLISHED",thresholds:[threshold(minimum,ideal)],createdAt:"now",updatedAt:"now"},draft:null,history:[]});
const envelope=(saved=state(),revision=1,edit=true)=>({state:saved,revision,permissions:{read:true,edit,publish:false,thresholdEdit:edit},updatedBy:"other user",updatedAt:"now"});
function Probe({propertyId="8335835769864192",panel=false}:{propertyId?:string;panel?:boolean}){hook=useBarInventoryStandard(propertyId);return panel?createElement(BarInventoryThresholdPanel,{standard:hook,items:[item]}):null;}
beforeEach(()=>{
  auth.user={id:'synthetic-owner',role:'Owner',active:true};auth.profile={permissions:'ALL',properties:['8335835769864192']};auth.verification='AUTHENTICATED';vi.useFakeTimers();vi.stubGlobal("React",React);vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);const win=new EventTarget();Object.assign(win,{setInterval,clearInterval,localStorage:{getItem:()=>{throw new Error("Must not load personal cached thresholds")}}});vi.stubGlobal("window",win);vi.stubGlobal("document",Object.assign(new EventTarget(),{visibilityState:"visible"}));
  fetchMock=vi.fn().mockImplementation(async()=>Response.json(envelope()));vi.stubGlobal("fetch",fetchMock);
});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});
async function mount(panel=false){await act(async()=>{renderer=create(createElement(Probe,{panel}));});}
const rendered=()=>JSON.stringify(renderer!.toJSON());
const numbers=()=>renderer!.root.findAllByType("input").filter(input=>input.props.type==="number");
const button=(label:string)=>renderer!.root.findAllByType('button').find(b=>b.props.children===label)!;
const saveButton=()=>button('SAVE');
const outer=()=>renderer!.root.findAllByType('details').find(d=>typeof d.props.onToggle==='function')!;
async function toggle(open:boolean){const currentTarget={open};await act(async()=>outer().props.onToggle({currentTarget,target:currentTarget}));}
async function unlock(){await toggle(true);await act(async()=>button('Unlock MIN/PAR').props.onClick());}
describe("inventory canonical save client",()=>{
  it("loads property state without a cache or initialization write",async()=>{await mount();expect(hook.sync.status).toBe("SYNCED");expect(fetchMock).toHaveBeenCalledWith("/api/bar/inventory-standard?propertyId=8335835769864192",{cache:"no-store"});expect(fetchMock.mock.calls.every(([,init])=>!init.method)).toBe(true);});
  it("renders read-only canonical values with no numeric inputs or actions",async()=>{fetchMock.mockImplementation(async()=>Response.json(envelope(state(),3,false)));await mount(true);expect(renderer!.root.findAllByType("button")).toHaveLength(0);expect(numbers()).toHaveLength(0);expect(rendered()).toContain("4 / 12");expect(rendered()).toContain("Read-only");});
  it("sends one bounded Save and immediately renders confirmed thresholds and live status",async()=>{
    await mount(true);await unlock();expect(rendered()).toContain("BELOW PAR");
    await act(async()=>numbers()[0].props.onChange({target:{value:"8"}}));await act(async()=>numbers()[1].props.onChange({target:{value:"24"}}));
    expect(rendered()).toContain("Unsaved input");fetchMock.mockResolvedValueOnce(Response.json(envelope(state(8,24),2)));
    await act(async()=>saveButton().props.onClick());
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({action:"SAVE",expectedRevision:1,supplyUuid:"X",minimum:8,ideal:24});
    expect(hook.state.published?.thresholds[0].minimum).toBe(8);expect(rendered()).toContain("8 / 24");expect(rendered()).toContain("BELOW MIN");expect(rendered()).toContain("MIN/PAR saved");expect(rendered()).not.toContain("Unsaved input");
    expect(rendered()).not.toMatch(/Start threshold draft|Publish v|Discard draft|Draft threshold/);expect(fetchMock.mock.calls.filter(([,init])=>init.method)).toHaveLength(1);
  });
  it("saves on the first click during a background refresh and ignores its stale response",async()=>{
    await mount(true);await unlock();await act(async()=>numbers()[0].props.onChange({target:{value:"8"}}));await act(async()=>numbers()[1].props.onChange({target:{value:"24"}}));
    let resolveRead!:(response:Response)=>void;
    fetchMock.mockImplementationOnce(()=>new Promise<Response>(done=>{resolveRead=done;}));
    await act(async()=>{window.dispatchEvent(new Event("focus"));});
    fetchMock.mockResolvedValueOnce(Response.json(envelope(state(8,24),2)));
    await act(async()=>saveButton().props.onClick());
    expect(rendered()).toContain("MIN/PAR saved");expect(hook.state.published?.thresholds[0].minimum).toBe(8);
    await act(async()=>{resolveRead(Response.json(envelope(state(),1)));});
    expect(hook.sync.revision).toBe(2);expect(hook.state.published?.thresholds[0].minimum).toBe(8);
    fetchMock.mockImplementation(async()=>Response.json(envelope(state(8,24),2)));
    await act(async()=>{window.dispatchEvent(new Event("focus"));});
    expect(fetchMock).toHaveBeenCalledTimes(4);expect(fetchMock.mock.calls.filter(([,init])=>init.method)).toHaveLength(1);
  });
  it("a failed save preserves input, reloads saved truth, and displays failure",async()=>{
    await mount(true);await unlock();await act(async()=>numbers()[0].props.onChange({target:{value:"8"}}));
    fetchMock.mockResolvedValueOnce(Response.json({error:"Permission required"},{status:403})).mockImplementation(async()=>Response.json(envelope(state(),2)));
    await act(async()=>saveButton().props.onClick());
    expect(hook.state.published?.thresholds[0].minimum).toBe(4);expect(numbers()[0].props.value).toBe("8");expect(rendered()).toContain("not saved");expect(rendered()).toContain("BELOW PAR");
  });
  it("another user's update is retrieved on focus and survives remount",async()=>{
    await mount();fetchMock.mockImplementation(async()=>Response.json(envelope(state(5,14),2)));await act(async()=>{window.dispatchEvent(new Event("focus"));});expect(hook.state.published?.thresholds[0]).toMatchObject({minimum:5,ideal:14});await act(async()=>renderer!.unmount());await mount();expect(hook.state.published?.thresholds[0].ideal).toBe(14);
  });
  it("an already open session picks up canonical changes at the managed refresh",async()=>{await mount();fetchMock.mockImplementation(async()=>Response.json(envelope(state(8,24),2)));await act(async()=>{await vi.advanceTimersByTimeAsync(10_000);});expect(hook.state.published?.thresholds[0].minimum).toBe(8);});
  it("expired authentication clears values and disables mutation",async()=>{await mount();fetchMock.mockImplementation(async()=>Response.json({error:"Session expired"},{status:401}));await act(async()=>{window.dispatchEvent(new Event("focus"));});expect(hook.permissions.read).toBe(false);expect(hook.state).toEqual(emptyBarInventoryStandardState);expect(hook.sync.message).toBe("Session expired");await act(async()=>{expect((await hook.saveThreshold(threshold())).ok).toBe(false);});expect(fetchMock.mock.calls.every(([,init])=>!init.method)).toBe(true);});
  it("reads an empty property without writing cached values",async()=>{fetchMock.mockImplementation(async()=>Response.json(envelope(emptyBarInventoryStandardState,0,false)));await mount();expect(hook.state.published).toBeNull();expect(fetchMock).toHaveBeenCalledTimes(1);});
  it("rejects blank MIN/PAR before sending a request",async()=>{await mount(true);await unlock();await act(async()=>numbers()[0].props.onChange({target:{value:""}}));await act(async()=>saveButton().props.onClick());expect(rendered()).toContain("enter both MIN and PAR");expect(fetchMock.mock.calls.every(([,init])=>!init.method)).toBe(true);});
  it("does not apply a late save response to another property's state",async()=>{
    await mount();let resolve!:(response:Response)=>void;fetchMock.mockImplementationOnce(()=>new Promise<Response>(done=>{resolve=done;}));let saving!:ReturnType<typeof hook.saveThreshold>;
    await act(async()=>{saving=hook.saveThreshold(threshold(8,24));});
    fetchMock.mockImplementation(async()=>Response.json(envelope(emptyBarInventoryStandardState,0,false)));await act(async()=>renderer!.update(createElement(Probe,{propertyId:"ExampleB"})));
    await act(async()=>{resolve(Response.json(envelope(state(8,24),2)));expect((await saving).ok).toBe(false);});expect(hook.state).toEqual(emptyBarInventoryStandardState);expect(hook.permissions.edit).toBe(false);
  });
  it("updates the full live ledger as well as the edit panel immediately after Save",async()=>{
    let saved=state(),revision=1;
    const snapshot={ok:true,source:"parrot",propertyId:"8335835769864192",asOf:"2026-10-01T12:00:00Z",freshness:"LIVE",trust:{status:"CONTROLLED",message:"Fixture"},standard:{publishedVersion:1},summary:{supplies:1,counted:1,negativeStock:0,categories:1,suppliers:0,minConfigured:1,idealConfigured:1,priceConfigured:0,positiveInventoryValue:0,lastPhysicalCountAt:null},items:[{...item,currentCountRecipe:6,houseMinimum:4,houseIdeal:12,status:"BELOW_IDEAL",minCount:0,idealCount:0,price:null,lastCountDate:"2026-10-01",recordedValue:0}]};
    fetchMock.mockImplementation(async(url:string,init:RequestInit)=>{
      if(url.includes("/integrations/parrot/inventory"))return Response.json(snapshot);
      if(init?.method){saved=state(8,24);revision++;}return Response.json(envelope(saved,revision));
    });
    await act(async()=>{renderer=create(createElement(InventoryPage));});await unlock();
    await act(async()=>numbers()[0].props.onChange({target:{value:"8"}}));await act(async()=>numbers()[1].props.onChange({target:{value:"24"}}));
    const button=renderer!.root.findAllByType("button").find(button=>button.props.children==="SAVE")!;await act(async()=>button.props.onClick());
    expect(rendered().match(/"BELOW MIN"/g)).toHaveLength(2);
    expect(renderer!.root.findAllByType("table")).toHaveLength(3);
    expect(rendered()).toContain("Alcohol purchasing");
    expect(fetchMock.mock.calls.filter(([url])=>url.includes("/integrations/parrot/inventory"))).toHaveLength(1);
  });
});

it('starts collapsed and locked; viewing, locking and collapsing send no writes and retain same-user input',async()=>{
 await mount(true);expect(outer().props.open).toBe(false);expect(numbers()).toHaveLength(0);expect(rendered()).toContain('Locked');
 await toggle(true);expect(rendered()).toContain('4 / 12');expect(numbers()).toHaveLength(0);
 await act(async()=>button('Unlock MIN/PAR').props.onClick());await act(async()=>numbers()[0].props.onChange({target:{value:'9'}}));
 await act(async()=>button('Lock MIN/PAR').props.onClick());expect(numbers()).toHaveLength(0);expect(rendered()).toContain('Unsaved input retained');
 await act(async()=>button('Unlock MIN/PAR').props.onClick());expect(numbers()[0].props.value).toBe('9');
 await toggle(false);await toggle(true);expect(numbers()).toHaveLength(0);await act(async()=>button('Unlock MIN/PAR').props.onClick());expect(numbers()[0].props.value).toBe('9');
 expect(fetchMock).toHaveBeenCalledTimes(1);
});
it('relocks after verification loss and resets identity-scoped edits when another Owner signs in',async()=>{
 await mount(true);await unlock();await act(async()=>numbers()[0].props.onChange({target:{value:'9'}}));
 auth.verification='VERIFICATION_UNAVAILABLE';await act(async()=>renderer!.update(createElement(Probe,{panel:true})));expect(numbers()).toHaveLength(0);
 auth.verification='AUTHENTICATED';await act(async()=>renderer!.update(createElement(Probe,{panel:true})));expect(numbers()).toHaveLength(0);await act(async()=>button('Unlock MIN/PAR').props.onClick());expect(numbers()[0].props.value).toBe('9');
 auth.user={...auth.user,id:'other-owner'};await act(async()=>renderer!.update(createElement(Probe,{panel:true})));expect(outer().props.open).toBe(false);expect(numbers()).toHaveLength(0);await unlock();expect(numbers()[0].props.value).toBe('4');
});
it('does not let an acting profile or a stale threshold flag unlock a non-Owner',async()=>{
 auth.user.role='Bar';await mount(true);await toggle(true);expect(button('Unlock MIN/PAR')).toBeUndefined();expect(saveButton()).toBeUndefined();expect(numbers()).toHaveLength(0);expect(rendered()).toContain('4 / 12');
});
it('denies hook threshold saves without server authority while keeping its canonical read available',async()=>{
 fetchMock.mockImplementation(async()=>Response.json({...envelope(),permissions:{read:true,edit:true,publish:false,thresholdEdit:false}}));await mount();expect((await hook.saveThreshold(threshold())).ok).toBe(false);expect(fetchMock).toHaveBeenCalledTimes(1);expect(hook.state.published?.thresholds[0].minimum).toBe(4);
});

it("pauses the inventory snapshot in a hidden tab and fetches once on return",async()=>{
  const tab=Object.assign(new EventTarget(),{visibilityState:"hidden"});
  vi.stubGlobal("document",tab);
  const snapshots=()=>fetchMock.mock.calls.filter(([url])=>String(url)==="/api/integrations/parrot/inventory");
  await act(async()=>{renderer=create(createElement(InventoryPage));});
  await act(async()=>{await vi.advanceTimersByTimeAsync(120_000);});
  expect(snapshots()).toHaveLength(0);
  tab.visibilityState="visible";
  await act(async()=>{tab.dispatchEvent(new Event("visibilitychange"));});
  expect(snapshots()).toHaveLength(1);
});

it('a stock-only staff session can open Inventory without triggering a forbidden financial read',async()=>{
 auth.profile.permissions=['BAR_STOCK_VIEW','BAR_STOCK_COUNT'];
 await act(async()=>{renderer=create(createElement(InventoryPage));});
 expect(fetchMock.mock.calls.some(([url])=>String(url).includes('/integrations/parrot/inventory'))).toBe(true);
 expect(fetchMock.mock.calls.some(([url])=>String(url).includes('/overview-financial-pulse'))).toBe(false);
});
