import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import * as React from "react";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import EventBuilder from "@/app/tools/events/page";
import {saveRecurringSeries} from "@/domain/activity-recurrence";
import {boundaryClock,recurrenceSeries,recurrenceState} from "./fixtures/recurring-activity";
import {sourceEvent,sourcePlan} from "./fixtures/event-to-activity";
const mocks=vi.hoisted(()=>({query:new URLSearchParams(),replace:vi.fn(),runtime:{} as Record<string,any>}));
vi.mock("next/navigation",()=>({useSearchParams:()=>mocks.query,useRouter:()=>({replace:mocks.replace})}));
vi.mock("next/link",()=>({default:({children,...props}:any)=>React.createElement("a",props,children)}));
vi.mock("@/components/AccessGate",()=>({useAccessSession:()=>({profile:{permissions:"ALL"},user:{displayName:"Owner"}})}));
vi.mock("@/components/ToolsRuntime",()=>({useToolsRuntime:()=>mocks.runtime}));
vi.mock("@/components/ToolsNav",()=>({ToolsNav:()=>null}));
vi.mock("@/components/Primitives",()=>({PageHeader:()=>null}));
vi.mock("@/components/Wave2EventControlsBridge",()=>({Wave2EventControlsBridge:()=>null}));
let renderer:ReactTestRenderer|undefined;
const render=async()=>{await act(async()=>{renderer=create(<EventBuilder/>);});};
const text=()=>JSON.stringify(renderer!.toJSON());
const primary=()=>renderer!.root.findByProps({"aria-label":"Event occurrence"});
const link=(name:string)=>renderer!.root.findAllByType("a").find(row=>row.children.join("")===name)!;
beforeEach(()=>{
 vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);mocks.query=new URLSearchParams("series=REC-weekly-music");mocks.replace.mockReset();
 mocks.runtime={state:saveRecurringSeries(recurrenceState(),recurrenceSeries(),boundaryClock()).state,saveEventPlanConfirmed:vi.fn(),saveStandardConfirmed:vi.fn(),applyActivityStandardToEvent:vi.fn(),cloneStandardVersion:vi.fn(),generateMarketingForEvent:vi.fn(),deleteEventBrief:vi.fn(),archiveEventBrief:vi.fn()};
});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.unstubAllGlobals();});
describe("Recurring Activity Builder navigation",()=>{
 it("presents one recurring choice and a collapsed list of canonical Command links",async()=>{
   const before=JSON.stringify(mocks.runtime.state);await render();
   expect(primary().findAllByType("option").map(row=>row.props.value)).toEqual(["","series:REC-weekly-music"]);
   const details=renderer!.root.findByType("details");expect(details.props.open).not.toBe(true);const links=details.findAllByType("a");
   expect(links.filter(a=>a.props.href.startsWith("/operations/events/"))).toHaveLength(12);
   expect(links.filter(a=>a.props.href.startsWith("/tools/events?event="))).toHaveLength(12);
   expect(link("Review brief · 2026-10-03").props.href).toBe("/tools/events?event=ACT-rec-weekly-music-2026-10-03");
   expect(link("Open Event Command · 2026-10-03").props.href).toBe("/operations/events/ACT-rec-weekly-music-2026-10-03");
   expect(link("Open pinned Activity Standard v3").props.href).toBe("/tools/events?create=activity-standard&standard=standard-v3&returnSeries=REC-weekly-music");
   expect(text()).toContain("Weekly · Saturday");expect(text()).toContain("Hosted music");expect(JSON.stringify(mocks.runtime.state)).toBe(before);
   for(const [key,value] of Object.entries(mocks.runtime))if(key!=="state")expect(value).not.toHaveBeenCalled();
 });
 it("defaults to the core series when the first available object is recurring",async()=>{mocks.query=new URLSearchParams();await render();expect(renderer!.root.findByProps({"aria-label":"Recurring Activity"})).toBeDefined();});
 it("routes primary selection to a refreshable series URL without saving anything",async()=>{
   await render();await act(async()=>primary().props.onChange({target:{value:"series:REC-weekly-music"}}));
   expect(mocks.replace).toHaveBeenCalledWith("/tools/events?series=REC-weekly-music",{scroll:false});
   await act(async()=>renderer!.unmount());mocks.runtime.state=JSON.parse(JSON.stringify(mocks.runtime.state));await render();expect(primary().props.value).toBe("series:REC-weekly-music");expect(text()).toContain("Pinned Activity Standard v");
 });
 it("retains one-off Event/Activity choices and the Friday Party recreation path",async()=>{
   mocks.runtime.state.calendarEvents.push(sourceEvent,{...sourceEvent,id:"one-off",type:"ACTIVITY",title:"One-off Activity"});mocks.runtime.state.eventPlans.push(sourcePlan);
   mocks.query=new URLSearchParams("event=friday-party");await render();
   await act(async()=>{await vi.dynamicImportSettled();});
   expect(primary().findAllByType("option").map(row=>row.props.value)).toEqual(["","series:REC-weekly-music","friday-party","one-off"]);
   await act(async()=>renderer!.root.findAllByType('button').find(row=>row.children.join('')==='Recreate as…')!.props.onClick());
   expect(link("Recreate as Activity Standard").props.href).toContain("sourceEvent=friday-party");
   await act(async()=>primary().props.onChange({target:{value:"one-off"}}));expect(mocks.replace).toHaveBeenLastCalledWith("/tools/events?event=one-off",{scroll:false});
 });
 it("preserves legacy dated Builder deep links and reports missing series/pins without replacement writes",async()=>{
   mocks.query=new URLSearchParams("event=ACT-rec-weekly-music-2026-10-03");await render();expect(text()).toContain("Activity operating model");
   await act(async()=>renderer!.unmount());mocks.query=new URLSearchParams("series=missing");await render();expect(text()).toContain("Recurring Activity is unavailable");
   await act(async()=>renderer!.unmount());mocks.query=new URLSearchParams("series=REC-weekly-music");mocks.runtime.state.standards=[];await render();expect(text()).toContain("pinned Activity Standard is unavailable");expect(link("Open Event Command · 2026-10-03")).toBeDefined();expect(mocks.runtime.saveStandardConfirmed).not.toHaveBeenCalled();
 });
 it("shows the series pin rather than a later published Standard or working revision",async()=>{
   const current=mocks.runtime.state.standards[0];mocks.runtime.state.standards.push({...current,id:"new-v4",version:4},{...current,id:"draft-v5",version:5,status:"DRAFT"});
   await render();expect(link("Open pinned Activity Standard v3").props.href).toContain("standard=standard-v3");expect(text()).not.toContain("STANDARD REVISION");
 });
});
