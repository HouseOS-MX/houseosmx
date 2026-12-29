import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import React,{createElement} from "react";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {renderToStaticMarkup} from "react-dom/server";
import {COUNTRY_CONTEXT_CONFIRMED} from "@/domain/country-context-gaps";
import ReportsTool from "@/app/tools/reports/page";
import {NationalityReportBody} from "@/components/NationalityReport";
import type {NationalityReport} from "@/domain/nationality-report";
import type {ExportRecord} from "@/domain/tools";
import {aggregateFinancialPeriod} from "@/domain/financial-period";
import {calculateAlcoholEconomics} from "@/domain/bar-alcohol";
import {financial} from "./helpers/financial-health-category-fixture";
import {nationalityHistoryDates,type NationalityHistoryReport} from '@/domain/nationality-history';
import {buildNationalityReport} from "@/server/nationality-report";
import {nationalityFixture,nationalityDate,nationalityStamp} from "./helpers/nationality-report-fixture";

vi.mock("@/components/Primitives",()=>({PageHeader:({title}:{title:string})=>createElement("h1",null,title)}));
vi.mock("@/components/ToolsNav",()=>({ToolsNav:()=>null}));
vi.mock("@/components/AccessGate",()=>({useAccessSession:()=>({profile:{id:'synthetic-report-owner',label:'Synthetic Owner',mode:'USER',permissions:'ALL',properties:'ALL'}})}));
vi.mock('next/link',()=>({default:({children,prefetch,...props}:React.PropsWithChildren<{prefetch?:boolean;href:string}>)=>createElement('a',props,children)}));
vi.mock("@/components/BarHourlyMixChart",()=>({BarHourlyMixChart:()=>createElement("p",null,"Existing hourly mix")}));
vi.mock("@/components/HouseRuntime",()=>({useHouseRuntime:()=>({state:house})}));
vi.mock("@/components/ToolsRuntime",()=>({useToolsRuntime:()=>({state:tools,recordExport})}));
const house={role:"Owner",operatingDate:nationalityDate,tasks:[],exceptions:[],guestCases:[{status:"OPEN",guestName:"Private Guest",email:"private@example.test"}],payments:[],cashRequests:[],standardAudits:[]};
const tools={scheduleAssignments:[],calendarEvents:[],marketingItems:[],exportHistory:[] as ExportRecord[]};
const recordExport=vi.fn((row:Omit<ExportRecord,"id"|"generatedAt">)=>{tools.exportHistory.unshift({...row,id:`test-${tools.exportHistory.length}`,generatedAt:nationalityStamp})});
const readText=(value:unknown):string=>Array.isArray(value)?value.map(readText).join(""):value&&typeof value==="object"?readText((value as {children?:unknown}).children):value==null?"":String(value);
let renderer:ReactTestRenderer,report:NationalityReport,status:number,downloads:Blob[],anchors:Array<{download:string;href:string;click:()=>void}>,location:{href:string};
const fetcher=vi.fn(),clipboard=vi.fn(),print=vi.fn();
const historyFixture=(start:string,end:string):NationalityHistoryReport=>({kind:'DAILY_BRIEF_HISTORY',metadata:{property:{id:'8335835769864192',name:'Apapacho'},startDate:start,endDate:end,generatedAt:nationalityStamp,source:'SAVED_DAILY_HOUSE_BRIEFS',distinctGuests:null},days:nationalityHistoryDates(start,end,nationalityDate).map((date,index)=>({date,status:index===0?'PARTIAL':'MISSING',revision:index===0?2:null,briefGeneratedAt:index===0?nationalityStamp:null,briefRefreshedAt:index===0?nationalityStamp:null,nationality:index===0?{totalGuests:4,representedGuests:1,unknownGuests:3,countries:[{code:'AU',name:'Australia',count:1}]}:null,represented:index===0?{totalGuests:4,representedGuests:3,unknownGuests:1,countries:[{code:'AU',name:'Australia',count:2},{code:'GB',name:'United Kingdom',count:1}]}:null,fromExplicitNationality:index===0?1:null,fromResidenceFallback:index===0?2:null,limitation:index===0?'Partial saved snapshot; not original country-evidence confirmation time.':'No saved Daily House Brief for this date.'}))});
const reportFixture=():NationalityReport=>buildNationalityReport(nationalityFixture(),nationalityStamp);
const actual=aggregateFinancialPeriod([financial(nationalityDate)],nationalityDate,nationalityDate);
const financialPayload={ok:true,startDate:nationalityDate,endDate:nationalityDate,days:1,actual,lastYear:actual,lastYearStartDate:"2025-10-02",lastYearEndDate:"2025-10-02",targets:[]};
const barFinancial={netSales:600,grossSales:650,discounts:50,finishedOrders:6,itemsSold:6,averageOrder:100};
const barPayload={ok:true,source:"parrot",startDate:nationalityDate,endDate:nationalityDate,days:1,asOf:nationalityStamp,freshness:"LIVE",sourceState:"PROVISIONAL",financial:barFinancial,daily:[{date:nationalityDate,...barFinancial}],items:[{name:"Beer",category:"Beer",quantity:6,revenue:600}],summary:{distinctItems:1,quantity:6,lineRevenue:600},hourlyMix:[],coverage:{daysLoaded:1,ordersFetched:6,itemsFetched:6,truncated:false,rateLimitRemaining:8},economics:calculateAlcoholEconomics({items:[],supplies:[],costSource:{status:"UNAVAILABLE",asOf:null,message:"Existing cost boundary"}})};
const text=()=>readText(renderer.toJSON());
const button=(name:string)=>renderer.root.findAllByType("button").find(node=>readText(node.children)===name)!;
const select=async(value:string)=>act(async()=>renderer.root.findByProps({"aria-label":"Report type"}).props.onChange({target:{value}}));
beforeEach(async()=>{
  vi.useFakeTimers();vi.setSystemTime(nationalityStamp);
  report=reportFixture();status=200;downloads=[];anchors=[];tools.exportHistory=[];location={href:"https://houseosmx.vercel.app/tools/reports"};
  recordExport.mockClear();clipboard.mockReset().mockResolvedValue(undefined);print.mockReset();fetcher.mockReset();
  fetcher.mockImplementation(async url=>String(url).includes("nationality")?Response.json(status===200?(String(url).includes('?')?{ok:true,history:historyFixture(new URL(String(url),'https://synthetic.invalid').searchParams.get('date')||new URL(String(url),'https://synthetic.invalid').searchParams.get('startDate')!,new URL(String(url),'https://synthetic.invalid').searchParams.get('date')||new URL(String(url),'https://synthetic.invalid').searchParams.get('endDate')!)}:{ok:true,report}):{ok:false,error:"NATIONALITY SOURCE UNAVAILABLE"},{status}):Response.json(String(url).includes("financial-period")?financialPayload:barPayload));
  vi.stubGlobal("React",React);vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);vi.stubGlobal("fetch",fetcher);
  vi.stubGlobal("window",{location,history:{state:null,replaceState:(_state:unknown,_title:string,url:URL)=>{location.href=String(url)}},print});
  vi.stubGlobal("navigator",{clipboard:{writeText:clipboard}});
  vi.stubGlobal("document",{createElement:()=>{const a={download:"",href:"",click:vi.fn()};anchors.push(a);return a}});
  vi.spyOn(URL,"createObjectURL").mockImplementation(blob=>{downloads.push(blob as Blob);return "blob:report"});
  vi.spyOn(URL,"revokeObjectURL").mockImplementation(()=>{});
  await act(async()=>{renderer=create(createElement(ReportsTool))});
});
afterEach(async()=>{await act(async()=>renderer.unmount());vi.restoreAllMocks();vi.unstubAllGlobals();vi.useRealTimers()});
describe("Reports Nationality operator flow",()=>{
  it("shows the consolidated Activity Performance option once alongside the other reports",()=>{
    const options=renderer.root.findAllByType("option");
    expect(options.find(option=>option.props.value==="NATIONALITY")?.children).toEqual(["Nationality Report"]);
    expect(options.some(option=>option.props.value==="EVENT")).toBe(false);
    for(const value of ["DAILY_HOUSE","WEEKLY_HOUSE","FINANCIAL","BAR","ACTIVITY_PERFORMANCE","STAFFING","GUEST_CARE","MONEY","STANDARDS","LEARNING"])expect(options.some(option=>option.props.value===value)).toBe(true);
  });
  it("requests only the current canonical snapshot and shows aggregate metrics with no date range",async()=>{
    await select("NATIONALITY");
    expect(fetcher.mock.calls.map(([url])=>url)).toEqual(["/api/reports/nationality"]);
    expect(renderer.root.findAllByType("input")).toHaveLength(0);
    expect(text()).toContain("Operating date: 2026-10-02");
    expect(text()).toContain("Current in-house country context");
    expect(text()).toContain("Coverage 85.7%");
    expect(text()).toContain("Mexico233.3%");
    expect(text()).toContain("UNRESOLVED COUNTRY CONTEXT1—");
    expect(text()).not.toMatch(/Private Guest|private@/);
  });
  it("copies the factual summary, gives feedback and records the correct history label",async()=>{
    await select("NATIONALITY");await act(async()=>button("Copy summary").props.onClick());
    expect(clipboard).toHaveBeenCalledWith(expect.stringContaining("Guests in house: 7\nCountry context known: 6"));
    expect(text()).toContain("Nationality summary copied.");
    expect(recordExport).toHaveBeenCalledWith(expect.objectContaining({reportType:"NATIONALITY",format:"CLIPBOARD",period:nationalityDate}));
    expect(text()).toContain("Nationality Report2026-10-02CLIPBOARD");
  });
  it("shows a failed copy without recording a successful distribution",async()=>{
    clipboard.mockRejectedValue(new Error("blocked"));await select("NATIONALITY");await act(async()=>button("Copy summary").props.onClick());
    expect(text()).toContain("Copy failed. Please retry.");expect(recordExport).not.toHaveBeenCalled();
  });
  it("downloads a CSV aggregate through the existing export machinery",async()=>{
    await select("NATIONALITY");await act(async()=>button("Download CSV").props.onClick());
    const csv=await downloads[0].text();
    expect(anchors[0].download).toBe("house-os-nationality-2026-10-02.csv");
    expect(csv).toContain('"Country","Guests","Percent of represented"');
    expect(csv).toContain('"Mexico","2","33.3%"');
    expect(csv).not.toMatch(/Private Guest|private@|guestID|birthDate/);
    expect(text()).toContain("Nationality CSV download requested.");
    expect(recordExport).toHaveBeenCalledWith(expect.objectContaining({format:"CSV",reportType:"NATIONALITY"}));
  });
  it("downloads only aggregate JSON without the general report sourceData",async()=>{
    await select("NATIONALITY");await act(async()=>button("Download JSON").props.onClick());
    const json=await downloads[0].text(),data=JSON.parse(json);
    expect(anchors[0].download).toBe("house-os-nationality-2026-10-02.json");
    expect(data.metadata).toMatchObject({reportType:"NATIONALITY",generatedBy:"Owner",operatingDate:nationalityDate});
    expect(data.summary.representedGuests).toBe(6);expect(data.countries[0].percentOfRepresented).toBe(2/6*100);
    expect(json).not.toMatch(/sourceData|guestCases|Private Guest|private@|passport|email|phone|guestID/);
    expect(text()).toContain("Nationality JSON download requested.");
  });
  it("uses the existing browser print pipeline and records PRINT/PDF",async()=>{
    await select("NATIONALITY");await act(async()=>button("Print / Save PDF").props.onClick());
    expect(print).toHaveBeenCalledOnce();
    expect(recordExport).toHaveBeenCalledWith(expect.objectContaining({format:"PRINT/PDF",reportType:"NATIONALITY"}));
  });
  it("restores the report choice after refresh and retains its history label",async()=>{
    await select("NATIONALITY");await act(async()=>button("Copy summary").props.onClick());
    expect(location.href).toContain("report=NATIONALITY");
    await act(async()=>{renderer.unmount();renderer=create(createElement(ReportsTool))});
    expect(renderer.root.findByProps({"aria-label":"Report type"}).props.value).toBe("NATIONALITY");
    expect(text()).toContain("Nationality Report2026-10-02CLIPBOARD");
    expect(fetcher.mock.calls.filter(([url])=>url==="/api/reports/nationality")).toHaveLength(2);
  });
  it("shows unavailable N/A metrics and blocks exports instead of presenting fake zero",async()=>{
    status=502;await select("NATIONALITY");
    const map=renderer.root.findByProps({"data-world-guest-map":true});
    expect(map.findAllByType("dd").map(node=>readText(node.children))).toEqual(["\u2014","\u2014","\u2014"]);
    expect(text()).toContain("NATIONALITY SOURCE UNAVAILABLE");
    expect(text()).not.toContain("UNRESOLVED COUNTRY CONTEXT0");
    for(const name of ["Copy summary","Print / Save PDF","Download CSV","Download JSON"])expect(button(name).props.disabled).toBe(true);
  });
  it("surfaces partial population and withholds coverage while preserving facts",async()=>{
    report.metadata.sourceStatus="PARTIAL";report.metadata.populationCompleteness="PARTIAL";report.metadata.limitation="POPULATION PARTIAL · 5 of 7 positions enumerated.";report.summary.coveragePct=null;
    await select("NATIONALITY");
    expect(text()).toContain("POPULATION PARTIAL");
    expect(text()).toContain("7 guests");expect(text()).toContain("6 represented");expect(text()).toContain("Coverage N/A");
    expect(renderer.root.findByProps({"data-world-guest-map":true}).props["data-source-state"]).toBe("PARTIAL");
    expect(text()).not.toContain("Current guest context");expect(text()).not.toContain("refreshing");
  });
  it("adopts confirmed context in map, detail and exports without another report request",async()=>{
    const events=new EventTarget();Object.assign(events,{location,history:{state:null,replaceState:()=>{}},print});vi.stubGlobal("window",events);
    await act(async()=>{renderer.unmount();renderer=create(createElement(ReportsTool))});await select("NATIONALITY");
    const confirmed={...report,summary:{...report.summary,totalGuests:3,representedGuests:2,unresolvedGuests:1,uniqueCountries:1},countries:[{code:"PR",name:"Puerto Rico",count:2,percentOfRepresented:100}]};
    await act(async()=>{events.dispatchEvent(new CustomEvent(COUNTRY_CONTEXT_CONFIRMED,{detail:{report:confirmed}}))});
    expect(renderer.root.findAllByType("dd").map(node=>readText(node.children))).toEqual(["2 / 3","1","1"]);
    expect(text()).toContain("Puerto Rico2100.0%");
    await act(async()=>button("Download JSON").props.onClick());expect(JSON.parse(await downloads[0].text()).summary).toEqual(confirmed.summary);
    expect(fetcher.mock.calls.filter(([url])=>url==="/api/reports/nationality")).toHaveLength(1);
  });
  it("retains existing Financial period requests, date controls, totals and export payload",async()=>{
    await select("FINANCIAL");
    expect(renderer.root.findAllByType("input")).toHaveLength(2);
    expect(fetcher.mock.calls.map(([url])=>url)).toEqual([`/api/reports/financial-period?startDate=${nationalityDate}&endDate=${nationalityDate}`,`/api/reports/bar-period?startDate=${nationalityDate}&endDate=${nationalityDate}`]);
    expect(text()).toContain("Financial Report");expect(text()).toContain("House revenue");expect(text()).toContain("$5,600");
    await act(async()=>button("Download JSON").props.onClick());const data=JSON.parse(await downloads[0].text());
    expect(data.metadata.reportType).toBe("FINANCIAL");expect(data.financial.actual).toEqual(actual);expect(data.sourceData).toBeNull();expect(data.barDetail).toBeNull();
  });
  it("retains existing Bar period totals, item exports and known denominator behavior",async()=>{
    await select("BAR");expect(text()).toContain("Net sales$600");expect(text()).toContain("BeerBeer6$600");expect(renderer.root.findAllByType("input")).toHaveLength(2);
    await act(async()=>button("Download CSV").props.onClick());expect(await downloads[0].text()).toContain('"Beer","Beer","6","600"');
    await act(async()=>button("Download JSON").props.onClick());const data=JSON.parse(await downloads[1].text());expect(data.metadata.reportType).toBe("BAR");expect(data.barDetail).toEqual(barPayload);expect(data.sourceData).toBeNull();
  });
  it("keeps historical Event Report exports identifiable after consolidation",async()=>{
    recordExport({reportType:"EVENT",generatedBy:"Owner",dataStatus:"Historical",period:nationalityDate,format:"JSON"});
    await select("STAFFING");
    expect(text()).toContain("Event Report (historical)");
    expect(tools.exportHistory[0].reportType).toBe("EVENT");
  });
  it("preserves other operational Reports and their existing exports",async()=>{
    await select("STAFFING");expect(text()).toContain("Staffing Report");expect(renderer.root.findAllByType("input")).toHaveLength(0);
    await act(async()=>button("Download JSON").props.onClick());const data=JSON.parse(await downloads[0].text());
    expect(data.metadata.reportType).toBe("STAFFING");expect(data.sourceData.guestCases).toEqual(house.guestCases);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("renders valid-code flags and never fabricates flags for free text or invalid codes",()=>{
    const flagged={...report,countries:[...report.countries,{code:null,name:"Free nationality",count:1,percentOfRepresented:10},{code:"AA",name:"Unknown code",count:1,percentOfRepresented:10},{code:"ZZ",name:"Unknown region",count:1,percentOfRepresented:10}]};
    const html=renderToStaticMarkup(createElement(NationalityReportBody,{report:flagged,loading:false,error:"",operatingDate:nationalityDate}));
    expect(html).toContain("🇲🇽 Mexico");expect(html).toContain("🇬🇧 United Kingdom");expect(html).toContain("Free nationality");expect(html).not.toMatch(/🇦🇦|🇿🇿/);
    expect(renderToStaticMarkup(createElement(NationalityReportBody,{report:null,loading:false,error:"unavailable",operatingDate:nationalityDate}))).not.toContain(">0<");
  });
  it('selects one saved date, refreshes the same URL, and exports its definitions and clocks',async()=>{
    await select('NATIONALITY');await act(async()=>renderer.root.findByProps({'aria-label':'Nationality report view'}).props.onChange({target:{value:'DATE'}}));
    await act(async()=>renderer.root.findByProps({'aria-label':'Nationality start date'}).props.onChange({target:{value:'2026-10-01'}}));
    expect(fetcher.mock.calls.at(-1)![0]).toBe('/api/reports/nationality?date=2026-10-01');expect(text()).toContain('Explicit nationality only');expect(text()).toContain('Countries represented · nationality, else residence');expect(text()).toContain('Saved brief last updated');expect(text()).toContain('1 known · 3 unknown / 4');
    await act(async()=>button('Download JSON').props.onClick());const data=JSON.parse(await downloads[0].text());expect(data.metadata).toMatchObject({startDate:'2026-10-01',endDate:'2026-10-01',distinctGuests:null});expect(data.days[0].fromResidenceFallback).toBe(2);expect(JSON.stringify(data)).not.toMatch(/Private Guest|private@|passport|birthDate/);expect(anchors[0].download).toBe('house-os-nationality-2026-10-01-to-2026-10-01.json');
    await act(async()=>{renderer.unmount();renderer=create(createElement(ReportsTool))});expect(renderer.root.findByProps({'aria-label':'Nationality report view'}).props.value).toBe('DATE');expect(renderer.root.findByProps({'aria-label':'Nationality start date'}).props.value).toBe('2026-10-01');expect(text()).toContain('1 known · 3 unknown / 4');
  });
  it('exports every inclusive selected day with missing separate from zero and leaves current behavior available',async()=>{
    await select('NATIONALITY');await act(async()=>renderer.root.findByProps({'aria-label':'Nationality report view'}).props.onChange({target:{value:'RANGE'}}));await act(async()=>renderer.root.findByProps({'aria-label':'Nationality start date'}).props.onChange({target:{value:'2026-10-01'}}));
    expect(text()).toContain('2026-10-02');expect(text()).toContain('MISSING');expect(text()).toContain('same guest can appear on multiple days');await act(async()=>button('Download CSV').props.onClick());const csv=await downloads[0].text();expect(csv).toContain('"2026-10-01","PARTIAL"');expect(csv).toContain('"2026-10-02","MISSING"');expect(csv).toContain('"Unavailable","N/A"');expect(csv).toContain('Explicit nationality');expect(csv).toContain('residence');expect(anchors[0].download).toContain('2026-10-01-to-2026-10-02');
    await act(async()=>button('Copy summary').props.onClick());expect(clipboard).toHaveBeenLastCalledWith(expect.stringContaining('daily populations can overlap'));expect(recordExport).toHaveBeenLastCalledWith(expect.objectContaining({period:'2026-10-01 → 2026-10-02'}));await act(async()=>button('Print / Save PDF').props.onClick());expect(print).toHaveBeenCalledOnce();
    await act(async()=>renderer.root.findByProps({'aria-label':'Nationality report view'}).props.onChange({target:{value:'CURRENT'}}));expect(fetcher.mock.calls.at(-1)![0]).toBe('/api/reports/nationality');expect(text()).toContain('Current guest context');expect(location.href).not.toContain('startDate=');
  });
  it('ignores a late response from a different selected day and keeps exports on the visible selection',async()=>{
    await select('NATIONALITY');let release!:(response:Response)=>void;const original=fetcher.getMockImplementation()!;fetcher.mockImplementation(url=>String(url).endsWith('date=2026-10-01')?new Promise<Response>(resolve=>{release=resolve}):original(url));
    await act(async()=>renderer.root.findByProps({'aria-label':'Nationality report view'}).props.onChange({target:{value:'DATE'}}));await act(async()=>renderer.root.findByProps({'aria-label':'Nationality start date'}).props.onChange({target:{value:'2026-10-01'}}));expect(release).toBeTypeOf('function');expect(button('Download JSON').props.disabled).toBe(true);
    await act(async()=>renderer.root.findByProps({'aria-label':'Nationality start date'}).props.onChange({target:{value:nationalityDate}}));const stale=historyFixture('2026-10-01','2026-10-01');stale.days[0].nationality!.countries[0].name='Stale Example';await act(async()=>release(Response.json({ok:true,history:stale})));expect(text()).not.toContain('Stale Example');await act(async()=>button('Download JSON').props.onClick());expect(JSON.parse(await downloads[0].text()).metadata.startDate).toBe(nationalityDate);
  });
  it('keeps invalid or failed historical selections unavailable and blocks export without a fallback current request',async()=>{
    await select('NATIONALITY');await act(async()=>renderer.root.findByProps({'aria-label':'Nationality report view'}).props.onChange({target:{value:'DATE'}}));const calls=fetcher.mock.calls.length;await act(async()=>renderer.root.findByProps({'aria-label':'Nationality start date'}).props.onChange({target:{value:'2026-02-30'}}));expect(fetcher).toHaveBeenCalledTimes(calls);for(const label of ['Download JSON','Download CSV','Copy summary'])expect(button(label).props.disabled).toBe(true);expect(text()).toContain('Choose valid dates');
    status=502;await act(async()=>renderer.root.findByProps({'aria-label':'Nationality start date'}).props.onChange({target:{value:'2026-10-01'}}));expect(text()).toContain('NATIONALITY SOURCE UNAVAILABLE');expect(button('Download CSV').props.disabled).toBe(true);expect(text()).not.toContain('No guests in house');
  });

  it('rejects a response with different dates instead of enabling a misleading export',async()=>{await select('NATIONALITY');fetcher.mockResolvedValue(Response.json({ok:true,history:historyFixture('2026-10-01','2026-10-01')}));await act(async()=>renderer.root.findByProps({'aria-label':'Nationality report view'}).props.onChange({target:{value:'DATE'}}));expect(text()).toContain('Saved dates do not match the selection');expect(button('Download JSON').props.disabled).toBe(true)});
  it('does not replace historical counts with a current country-gap confirmation event',async()=>{const events=new EventTarget();Object.assign(events,{location,history:{state:null,replaceState:(_state:unknown,_title:string,url:URL)=>{location.href=String(url)}},print});vi.stubGlobal('window',events);await act(async()=>{renderer.unmount();renderer=create(createElement(ReportsTool))});await select('NATIONALITY');await act(async()=>renderer.root.findByProps({'aria-label':'Nationality report view'}).props.onChange({target:{value:'DATE'}}));const calls=fetcher.mock.calls.length;await act(async()=>{events.dispatchEvent(new CustomEvent(COUNTRY_CONTEXT_CONFIRMED,{detail:{report:{...report,countries:[{code:'PR',name:'Incorrect current replacement',count:6,percentOfRepresented:100}]}}}))});expect(text()).not.toContain('Incorrect current replacement');expect(fetcher.mock.calls).toHaveLength(calls);await act(async()=>button('Download JSON').props.onClick());expect(JSON.parse(await downloads[0].text()).kind).toBe('DAILY_BRIEF_HISTORY')});

});
