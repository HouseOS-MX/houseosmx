import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import React,{createElement} from "react";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {renderToStaticMarkup} from "react-dom/server";
import ReportsTool from "@/app/tools/reports/page";
import {NationalityReportBody,NationalityReportHero} from "@/components/NationalityReport";
import type {NationalityReport} from "@/domain/nationality-report";
import type {ExportRecord} from "@/domain/tools";
import {aggregateFinancialPeriod} from "@/domain/financial-period";
import {calculateAlcoholEconomics} from "@/domain/bar-alcohol";
import {financial} from "./helpers/financial-health-category-fixture";
import {nationalityDate,nationalityStamp} from "./helpers/nationality-report-fixture";

vi.mock("@/components/Primitives",()=>({PageHeader:({title}:{title:string})=>createElement("h1",null,title)}));
vi.mock("@/components/ToolsNav",()=>({ToolsNav:()=>null}));
vi.mock("@/components/BarHourlyMixChart",()=>({BarHourlyMixChart:()=>createElement("p",null,"Existing hourly mix")}));
vi.mock("@/components/HouseRuntime",()=>({useHouseRuntime:()=>({state:house})}));
vi.mock("@/components/ToolsRuntime",()=>({useToolsRuntime:()=>({state:tools,recordExport})}));
const house={role:"Owner",operatingDate:nationalityDate,tasks:[],exceptions:[],guestCases:[{status:"OPEN",guestName:"Private Guest",email:"private@example.test"}],payments:[],cashRequests:[],standardAudits:[]};
const tools={scheduleAssignments:[],calendarEvents:[],marketingItems:[],exportHistory:[] as ExportRecord[]};
const recordExport=vi.fn((row:Omit<ExportRecord,"id"|"generatedAt">)=>{tools.exportHistory.unshift({...row,id:`test-${tools.exportHistory.length}`,generatedAt:nationalityStamp})});
const readText=(value:unknown):string=>Array.isArray(value)?value.map(readText).join(""):value&&typeof value==="object"?readText((value as {children?:unknown}).children):value==null?"":String(value);
let renderer:ReactTestRenderer,report:NationalityReport,status:number,downloads:Blob[],anchors:Array<{download:string;href:string;click:()=>void}>,location:{href:string};
const fetcher=vi.fn(),clipboard=vi.fn(),print=vi.fn();
const reportFixture=():NationalityReport=>({metadata:{reportType:"NATIONALITY",property:{id:"8335835769864192",name:"Apapacho"},operatingDate:nationalityDate,generatedAt:nationalityStamp,sourceTimestamp:nationalityStamp,sourceStatus:"LIVE",populationCompleteness:"COMPLETE",limitation:null},summary:{totalGuests:7,knownNationality:4,unresolvedNationality:3,coveragePct:4/7*100,uniqueNationalities:3},nationalities:[{code:"MX",name:"Mexico",count:2,percentOfKnown:50},{code:"DE",name:"Germany",count:1,percentOfKnown:25},{code:"GB",name:"United Kingdom",count:1,percentOfKnown:25}]});
const actual=aggregateFinancialPeriod([financial(nationalityDate)],nationalityDate,nationalityDate);
const financialPayload={ok:true,startDate:nationalityDate,endDate:nationalityDate,days:1,actual,lastYear:actual,lastYearStartDate:"2025-10-02",lastYearEndDate:"2025-10-02",targets:[]};
const barFinancial={netSales:600,grossSales:650,discounts:50,finishedOrders:6,itemsSold:6,averageOrder:100};
const barPayload={ok:true,source:"parrot",startDate:nationalityDate,endDate:nationalityDate,days:1,asOf:nationalityStamp,freshness:"LIVE",sourceState:"PROVISIONAL",financial:barFinancial,daily:[{date:nationalityDate,...barFinancial}],items:[{name:"Beer",category:"Beer",quantity:6,revenue:600}],summary:{distinctItems:1,quantity:6,lineRevenue:600},hourlyMix:[],coverage:{daysLoaded:1,ordersFetched:6,itemsFetched:6,truncated:false,rateLimitRemaining:8},economics:calculateAlcoholEconomics({items:[],supplies:[],costSource:{status:"UNAVAILABLE",asOf:null,message:"Existing cost boundary"}})};
const text=()=>readText(renderer.toJSON());
const button=(name:string)=>renderer.root.findAllByType("button").find(node=>readText(node.children)===name)!;
const select=async(value:string)=>act(async()=>renderer.root.findByType("select").props.onChange({target:{value}}));
beforeEach(async()=>{
  vi.useFakeTimers();vi.setSystemTime(nationalityStamp);
  report=reportFixture();status=200;downloads=[];anchors=[];tools.exportHistory=[];location={href:"https://houseosmx.vercel.app/tools/reports"};
  recordExport.mockClear();clipboard.mockReset().mockResolvedValue(undefined);print.mockReset();fetcher.mockReset();
  fetcher.mockImplementation(async url=>String(url).includes("nationality")?Response.json(status===200?{ok:true,report}:{ok:false,error:"NATIONALITY SOURCE UNAVAILABLE"},{status}):Response.json(String(url).includes("financial-period")?financialPayload:barPayload));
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
  it("adds the new label while preserving all existing report options",()=>{
    const options=renderer.root.findAllByType("option");
    expect(options.find(option=>option.props.value==="NATIONALITY")?.children).toEqual(["Nationality Report"]);
    for(const value of ["DAILY_HOUSE","WEEKLY_HOUSE","FINANCIAL","BAR","EVENT","STAFFING","GUEST_CARE","MONEY","STANDARDS","LEARNING"])expect(options.some(option=>option.props.value===value)).toBe(true);
  });
  it("requests only the current canonical snapshot and shows aggregate metrics with no date range",async()=>{
    await select("NATIONALITY");
    expect(fetcher.mock.calls.map(([url])=>url)).toEqual(["/api/reports/nationality"]);
    expect(renderer.root.findAllByType("input")).toHaveLength(0);
    expect(text()).toContain("Operating date: 2026-10-02");
    expect(text()).toContain("Current in-house nationality snapshot");
    expect(text()).toContain("Coverage57.1%");
    expect(text()).toContain("Mexico250.0%");
    expect(text()).toContain("UNRESOLVED NATIONALITY3—");
    expect(text()).not.toMatch(/Private Guest|private@/);
  });
  it("copies the factual summary, gives feedback and records the correct history label",async()=>{
    await select("NATIONALITY");await act(async()=>button("Copy summary").props.onClick());
    expect(clipboard).toHaveBeenCalledWith(expect.stringContaining("Guests in house: 7\nNationality known: 4"));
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
    expect(csv).toContain('"Nationality","Guests","Percent of known"');
    expect(csv).toContain('"Mexico","2","50.0%"');
    expect(csv).not.toMatch(/Private Guest|private@|guestID|birthDate/);
    expect(text()).toContain("Nationality CSV download requested.");
    expect(recordExport).toHaveBeenCalledWith(expect.objectContaining({format:"CSV",reportType:"NATIONALITY"}));
  });
  it("downloads only aggregate JSON without the general report sourceData",async()=>{
    await select("NATIONALITY");await act(async()=>button("Download JSON").props.onClick());
    const json=await downloads[0].text(),data=JSON.parse(json);
    expect(anchors[0].download).toBe("house-os-nationality-2026-10-02.json");
    expect(data.metadata).toMatchObject({reportType:"NATIONALITY",generatedBy:"Owner",operatingDate:nationalityDate});
    expect(data.summary.knownNationality).toBe(4);expect(data.nationalities[0].percentOfKnown).toBe(50);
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
    expect(renderer.root.findByType("select").props.value).toBe("NATIONALITY");
    expect(text()).toContain("Nationality Report2026-10-02CLIPBOARD");
    expect(fetcher.mock.calls.filter(([url])=>url==="/api/reports/nationality")).toHaveLength(2);
  });
  it("shows unavailable N/A metrics and blocks exports instead of presenting fake zero",async()=>{
    status=502;await select("NATIONALITY");
    const hero=renderer.root.find(node=>node.props["data-nationality-summary"]);
    expect(hero.findAllByType("b").map(node=>readText(node.children))).toEqual(["N/A","N/A","N/A","N/A","N/A"]);
    expect(text()).toContain("NATIONALITY SOURCE UNAVAILABLE");
    expect(text()).not.toContain("UNRESOLVED NATIONALITY0");
    for(const name of ["Copy summary","Print / Save PDF","Download CSV","Download JSON"])expect(button(name).props.disabled).toBe(true);
  });
  it("surfaces partial population and withholds coverage while preserving facts",async()=>{
    report.metadata.sourceStatus="PARTIAL";report.metadata.populationCompleteness="PARTIAL";report.metadata.limitation="POPULATION PARTIAL · 5 of 7 positions enumerated.";report.summary.coveragePct=null;
    await select("NATIONALITY");
    expect(text()).toContain("POPULATION PARTIAL");
    expect(text()).toContain("Guests in house7");expect(text()).toContain("Nationality known4");expect(text()).toContain("CoverageN/A");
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
  it("preserves other operational Reports and their existing exports",async()=>{
    await select("GUEST_CARE");expect(text()).toContain("Guest Care Report");expect(renderer.root.findAllByType("input")).toHaveLength(0);
    await act(async()=>button("Download JSON").props.onClick());const data=JSON.parse(await downloads[0].text());
    expect(data.metadata.reportType).toBe("GUEST_CARE");expect(data.sourceData.guestCases).toEqual(house.guestCases);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("renders valid-code flags and never fabricates flags for free text or invalid codes",()=>{
    const flagged={...report,nationalities:[...report.nationalities,{code:null,name:"Free nationality",count:1,percentOfKnown:10},{code:"AA",name:"Unknown code",count:1,percentOfKnown:10},{code:"ZZ",name:"Unknown region",count:1,percentOfKnown:10}]};
    const html=renderToStaticMarkup(createElement(NationalityReportBody,{report:flagged,loading:false,error:"",operatingDate:nationalityDate}));
    expect(html).toContain("🇲🇽 Mexico");expect(html).toContain("🇬🇧 United Kingdom");expect(html).toContain("Free nationality");expect(html).not.toMatch(/🇦🇦|🇿🇿/);
    expect(renderToStaticMarkup(createElement(NationalityReportHero,{report:null}))).not.toContain(">0<");
  });
});
