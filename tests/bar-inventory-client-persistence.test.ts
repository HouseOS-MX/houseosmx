import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {createElement} from "react";
import * as React from "react";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {useBarInventoryStandard} from "@/lib/use-bar-inventory-standard";
import {BarInventoryThresholdPanel} from "@/components/BarInventoryThresholdPanel";
import {beginBarInventoryDraft,emptyBarInventoryStandardState} from "@/domain/bar-inventory-standard";
let hook:ReturnType<typeof useBarInventoryStandard>,renderer:ReactTestRenderer|undefined,fetchMock:ReturnType<typeof vi.fn>;
const state=()=>beginBarInventoryDraft(emptyBarInventoryStandardState,"now");
const envelope=(draft=state(),revision=1,edit=true,publish=true)=>({state:draft,revision,permissions:{read:true,edit,publish},updatedBy:"other user",updatedAt:"now"});
function Probe({propertyId="8335835769864192"}:{propertyId?:string}){hook=useBarInventoryStandard(propertyId);return null;}
beforeEach(()=>{
  vi.useFakeTimers();vi.stubGlobal("React",React);vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);const win=new EventTarget();Object.assign(win,{setInterval,clearInterval,localStorage:{getItem:()=>{throw new Error("Must not load personal cached thresholds")}}});vi.stubGlobal("window",win);vi.stubGlobal("document",Object.assign(new EventTarget(),{visibilityState:"visible"}));
  fetchMock=vi.fn().mockResolvedValue(Response.json(envelope()));vi.stubGlobal("fetch",fetchMock);
});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});
async function mount(){await act(async()=>{renderer=create(createElement(Probe));});}
describe("inventory saved-state client boundary",()=>{
  it("loads shared state using the property endpoint without a browser cache or initialization write",async()=>{
    await mount();expect(hook.sync.status).toBe("SYNCED");expect(fetchMock).toHaveBeenCalledWith("/api/bar/inventory-standard?propertyId=8335835769864192",{cache:"no-store"});expect(fetchMock.mock.calls.every(([,init])=>!init.method)).toBe(true);
  });
  it("renders view-only shared values with no edit or publish controls",async()=>{
    const draft=state();draft.draft!.thresholds=[{supplyUuid:"X",supplyId:"X",name:"Item X",unitLabel:"case",minimum:4,ideal:12,updatedAt:"now"}];fetchMock.mockResolvedValue(Response.json(envelope(draft,3,false,false)));
    await act(async()=>{renderer=create(createElement(BarInventoryThresholdPanel,{propertyId:"8335835769864192",items:[{uuid:"X",supplyId:"X",name:"Item X",category:null,currentCountPresentation:3,presentationName:"case",presentationUnit:null}]}));});
    const buttons=renderer!.root.findAllByType("button");expect(buttons).toHaveLength(0);expect(JSON.stringify(renderer!.toJSON())).toContain("4 / 12");expect(JSON.stringify(renderer!.toJSON())).toContain("Read-only");
  });
  it("sends only a bounded save command and displays server-confirmed canonical values",async()=>{
    await mount();const draft=state();draft.draft!.thresholds=[{supplyUuid:"X",supplyId:"X",name:"Item X",unitLabel:"case",minimum:4,ideal:12,updatedAt:"now"}];fetchMock.mockResolvedValueOnce(Response.json(envelope(draft,2)));
    await act(async()=>{expect(await hook.saveThreshold({...draft.draft!.thresholds[0]})).toEqual({ok:true});});
    const body=JSON.parse(fetchMock.mock.calls[1][1].body);expect(body).toEqual({action:"SAVE",expectedRevision:1,supplyUuid:"X",minimum:4,ideal:12});expect(hook.state.draft?.thresholds[0].minimum).toBe(4);
  });
  it("rejected save restores the server values and reports failure instead of retaining optimistic local truth",async()=>{
    await mount();fetchMock.mockResolvedValueOnce(Response.json({error:"Permission required"},{status:403})).mockResolvedValue(Response.json(envelope(state(),2)));
    await act(async()=>{expect((await hook.saveThreshold({supplyUuid:"X",supplyId:"X",name:"X",unitLabel:"case",minimum:4,ideal:12})).ok).toBe(false);});
    expect(hook.state.draft?.thresholds).toEqual([]);expect(hook.sync.message).toContain("not saved");expect(fetchMock.mock.calls.filter(([,init])=>init.method)).toHaveLength(1);
  });
  it("another user's saved update is retrieved on focus and survives remount",async()=>{
    await mount();const draft=state();draft.draft!.thresholds=[{supplyUuid:"X",supplyId:"X",name:"X",unitLabel:"case",minimum:5,ideal:14,updatedAt:"later"}];fetchMock.mockImplementation(async()=>Response.json(envelope(draft,2)));
    await act(async()=>{window.dispatchEvent(new Event("focus"));});expect(hook.state.draft?.thresholds[0]).toMatchObject({minimum:5,ideal:14});await act(async()=>renderer!.unmount());await mount();expect(hook.state.draft?.thresholds[0].ideal).toBe(14);
  });
  it("expired authentication clears values and disables mutation",async()=>{
    await mount();fetchMock.mockResolvedValue(Response.json({error:"Session expired"},{status:401}));await act(async()=>window.dispatchEvent(new Event("focus")));
    expect(hook.permissions.read).toBe(false);expect(hook.state).toEqual(emptyBarInventoryStandardState);expect(hook.sync.message).toBe("Session expired");await act(async()=>{expect((await hook.publish()).ok).toBe(false);});expect(fetchMock.mock.calls.every(([,init])=>!init.method)).toBe(true);
  });
  it("reads an empty property without accidentally writing another browser's cached draft",async()=>{
    fetchMock.mockResolvedValue(Response.json(envelope(emptyBarInventoryStandardState,0,false,false)));await mount();expect(hook.state.draft).toBeNull();expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("labels local input unsaved and blocks publishing while values have not been saved",async()=>{
    const draft=state();draft.draft!.thresholds=[{supplyUuid:"X",supplyId:"X",name:"X",unitLabel:"case",minimum:4,ideal:12,updatedAt:"now"}];fetchMock.mockImplementation(async()=>Response.json(envelope(draft)));
    await act(async()=>{renderer=create(createElement(BarInventoryThresholdPanel,{items:[{uuid:"X",supplyId:"X",name:"X",category:null,currentCountPresentation:3,presentationName:"case",presentationUnit:null}]}));});
    const numeric=renderer!.root.findAllByType("input").filter(input=>input.props.type==="number");await act(async()=>numeric[0].props.onChange({target:{value:"5"}}));
    expect(JSON.stringify(renderer!.toJSON())).toContain("Unsaved input");expect(renderer!.root.findAllByType("button").find(button=>String(button.props.children).startsWith("Publish"))!.props.disabled).toBe(true);
    expect(fetchMock.mock.calls.every(([,init])=>!init.method)).toBe(true);
  });
});
