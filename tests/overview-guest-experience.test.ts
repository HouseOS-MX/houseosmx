import React,{createElement,type ComponentProps} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import OverviewPage from "@/app/operations/overview/page";
import {Card} from "@/components/Primitives";
import {HouseGuestExperienceProvider,HouseGuestExperiencePulse as Reputation,HouseGuestSignals} from "@/components/HouseGuestExperiencePulse";
const HouseGuestExperiencePulse=()=>createElement(HouseGuestExperienceProvider,{children:createElement("div",null,createElement(Reputation),createElement(HouseGuestSignals))});

import {overviewOperationalFixture} from './helpers/overview-operational-fixture';
const mocks=vi.hoisted(()=>({conditionTitle:"House condition",coverageAuthorized:false}));
vi.mock("@/components/Primitives",async importOriginal=>{
  const actual=await importOriginal<typeof import("@/components/Primitives")>();
  return {...actual,Card:(props:ComponentProps<typeof actual.Card>)=>createElement(actual.Card,{...props,title:props.title==="House condition"?mocks.conditionTitle:props.title})};
});
vi.mock("@/components/AccessGate",()=>({useAccessSession:()=>({profile:mocks.coverageAuthorized?{id:"owner",permissions:"ALL",properties:"ALL"}:{id:"operational-reader",permissions:["HOUSE_OVERVIEW_VIEW","HOUSE_STATE_VIEW","TODAY_CONTEXT_VIEW","GUEST_VIEW","GUEST_MOMENTS_VIEW","EVENTS_VIEW","TOOLS_CALENDAR"],properties:"ALL"},verification:"AUTHENTICATED",user:{id:"overview-reader",role:"Owner"}})}));
vi.mock("@/components/HouseRuntime",()=>({useHouseRuntime:()=>({state:{operatingDate:"2026-10-01",exceptions:[],eventPreflight:{},guestCases:[],roomControls:{}}})}));
vi.mock("@/components/ToolsRuntime",()=>({useToolsRuntime:()=>({state:{maintenanceTickets:[],calendarEvents:[],eventPlans:[],scheduleAssignments:[],scheduleStatus:"DRAFT"}})}));
vi.mock("@/lib/use-overview-source",async importOriginal=>{
  const actual=await importOriginal<typeof import("@/lib/use-overview-source")>();
  return {...actual,useOverviewSource:(options:any)=>options.key.startsWith("overview-guest-")?actual.useOverviewSource(options):{value:options.url?.startsWith("/api/operations/staff-overview")?overviewOperationalFixture({date:"2026-10-01"}):null,state:"CURRENT",latestAttempt:null}};
});
vi.mock("@/lib/use-cloudbeds-work-state",()=>({useCloudbedsWorkState:()=>({work:{},sync:{status:"UNAVAILABLE"}})}));
vi.mock("@/components/OverviewFinancialPulses",()=>({useOverviewFinancialPulse:()=>({}),OverviewHeroRevenuePulses:()=>null,OverviewHeroRevenuePlaceholders:()=>null,OverviewFinancialPulses:()=>null}));
vi.mock("next/link",()=>({default:({children,...props}:ComponentProps<"a">)=>createElement("a",props,children)}));

let view:ReactTestRenderer|undefined;
const text=(node:any):string=>typeof node==="string"?node:(node?.children??[]).map(text).join("");
beforeEach(()=>{mocks.conditionTitle="House condition";mocks.coverageAuthorized=false;vi.stubGlobal("React",React);vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true)});
afterEach(async()=>{if(view){await act(async()=>view!.unmount());view=undefined}vi.unstubAllGlobals()});

describe("Overview Guest Experience composition",()=>{
  it.each(["House condition","House state","Operating condition"])("keeps exactly one pulse inside the condition card titled %s",title=>{
    mocks.conditionTitle=title;
    const html=renderToStaticMarkup(createElement(OverviewPage));
    expect(html.match(/Guest experience/g)).toHaveLength(1);
    expect(html.match(/Hostelworld/g)).toHaveLength(1);
    const conditionCard=[...html.matchAll(/<section\b[^>]*>[\s\S]*?<\/section>/g)].map(match=>match[0]).find(section=>section.includes(`<h3>${title}</h3>`));
    expect(conditionCard).toContain(`<h3>${title}</h3>`);
    expect(conditionCard).toContain("Guest experience");
    expect(conditionCard).toContain('href="/operations/reputation"');
  });

  it.each(["House condition","House state","Other card"])("does not inject reputation into a generic Card titled %s",title=>{
    const html=renderToStaticMarkup(createElement(Card,{title,children:"Caller content"}));
    expect(html).toContain("Caller content");
    expect(html).not.toMatch(/Guest experience|Hostelworld/);
  });

  it.each(["CURRENT","AGING","STALE"] as const)("renders the existing rating, review count and %s status without refreshing the source",async sourceStatus=>{
    const fetchMock=vi.fn().mockImplementation(async()=>Response.json({ok:true,hostelworld:{rating:9.4,scale:10,reviewCount:1252,asOf:"2026-09-28",sourceStatus},hostelworldStatus:sourceStatus,hostelworldReadState:"AVAILABLE",reviews:{connected:false,newCount:null},signals:{sourceStatus:"CURRENT",active:0,attention:0,strongest:null}}));
    vi.stubGlobal("fetch",fetchMock);
    vi.stubGlobal("window",Object.assign(new EventTarget(),{setInterval:vi.fn(()=>1),clearInterval:vi.fn()}));
    await act(async()=>{view=create(createElement(HouseGuestExperiencePulse))});
    expect(text(view!.toJSON())).toContain("9.4 / 10");
    const rating=text(view!.root.findByProps({'data-guest-kpi':'hostelworld'}));
    expect(rating).toContain("1,252 reviews");
    if(sourceStatus==="CURRENT")expect(rating).not.toContain("CURRENT");
    else expect(rating).toContain(sourceStatus+" · Sep 28");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledWith("/api/operations/guest-experience-pulse?section=hostelworld",{cache:"no-store",signal:expect.any(AbortSignal)});
    expect(fetchMock).toHaveBeenCalledWith("/api/operations/guest-experience-pulse?section=signals",{cache:"no-store",signal:expect.any(AbortSignal)});
  });

  it("honestly shows unavailable when no snapshot exists",async()=>{
    vi.stubGlobal("fetch",vi.fn().mockImplementation(async()=>Response.json({ok:true,hostelworld:null,hostelworldStatus:"UNAVAILABLE",hostelworldReadState:"NO_SNAPSHOT",reviews:{connected:false,newCount:null},signals:{sourceStatus:"CURRENT",active:0,attention:0,strongest:null}})));
    vi.stubGlobal("window",Object.assign(new EventTarget(),{setInterval:vi.fn(()=>1),clearInterval:vi.fn()}));
    await act(async()=>{view=create(createElement(HouseGuestExperiencePulse))});
    expect(text(view!.toJSON())).toContain("NO SNAPSHOT");
    expect(text(view!.toJSON())).toContain("Reputation unavailable");
    expect(text(view!.toJSON())).not.toMatch(/\d\.\d \/ 10/);
  });
});


it("places Signals immediately after all three primary cards while reputation stays in Condition",()=>{
 mocks.coverageAuthorized=true;
 const html=renderToStaticMarkup(createElement(OverviewPage));
 const sections=[...html.matchAll(/<section\b[^>]*>[\s\S]*?<\/section>/g)].map(match=>match[0]);
 const condition=sections.findIndex(s=>s.includes("<h3>House condition</h3>"));
 const signals=sections.findIndex(s=>s.includes('aria-label="Guest signals"'));
 expect(sections[condition]).toContain('data-guest-kpi="hostelworld"');
 expect(sections[condition]).toContain('data-guest-kpi="reviews"');
 expect(sections[condition]).not.toContain('data-guest-kpi="signals"');
 expect(sections[condition+1]).toContain("Today · context");
 expect(sections[condition+2]).toContain("TODAY · HOUSE CALENDAR · ACTIVITY + EVENT");
 expect(signals).toBe(condition+3);
 ['Operational oversight','House coverage','Cleaning coverage'].forEach(title=>expect(sections[signals+1]).toContain(title));expect(sections[signals+1]).toContain('data-coverage-group="cleaning"');
});

it("shares a single pair of source subscriptions across the two Overview surfaces",async()=>{
 const timers:Array<()=>void>=[];
 vi.stubGlobal("window",Object.assign(new EventTarget(),{setInterval:vi.fn(fn=>{timers.push(fn);return timers.length}),clearInterval:vi.fn()}));
 const source={ok:true,hostelworld:{rating:9.34,scale:10,reviewCount:1290,asOf:"2026-10-27",sourceStatus:"CURRENT"},hostelworldReadState:"AVAILABLE",reviewCountChange:{state:"AVAILABLE",net:24,fromDate:"2026-10-20",toDate:"2026-10-27"},signals:{sourceStatus:"CURRENT",active:1,attention:1,items:[{title:"Reported synthetic concern",severity:"ATTENTION",status:"WATCHING",href:"/operations/signals?signal=synthetic-id"}]}};
 const read=vi.fn(async()=>Response.json(source));vi.stubGlobal("fetch",read);
 await act(async()=>{view=create(createElement(OverviewPage))});
 const guestReads=()=>read.mock.calls.filter(call=>String((call as unknown as [string])[0]).startsWith("/api/operations/guest-experience-pulse"));
 expect(guestReads()).toHaveLength(2);
 expect(view!.root.findByProps({'data-guest-kpi':'hostelworld'}).findByType('b').children).toEqual(['9.34 / 10']);
 expect(view!.root.findByProps({'data-guest-kpi':'reviews'}).findByType('b').children).toEqual(['+24']);
 expect(text(view!.root.findByProps({'data-guest-kpi':'signals'}))).toContain('Reported synthetic concern');
 await act(async()=>{timers.forEach(fn=>fn())});
 expect(guestReads()).toHaveLength(4);
 expect(guestReads().map(call=>(call as unknown as [string])[0]).filter(url=>url.endsWith('=signals'))).toHaveLength(2);
});
