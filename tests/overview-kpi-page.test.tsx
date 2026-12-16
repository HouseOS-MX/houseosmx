import {guestOccupancy} from '@/domain/overview-guest-occupancy';
import {overviewOperationalFixture} from './helpers/overview-operational-fixture';
import React,{createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {existsSync,mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import OverviewPage from "@/app/operations/overview/page";
import pageStyles from "@/app/operations/overview/overview.module.css";
import {overviewAccommodationPayload,overviewDate,overviewYesterday,overviewFinance,overviewFinanceProjection,overviewManagement,overviewSavedManagement,overviewParrot} from "./helpers/overview-accommodation-fixture";

const mocks=vi.hoisted(()=>({weak:false,estimated:false,occupancy:50,missingBar:false}));
vi.mock("@/components/AccessGate",()=>({useAccessSession:()=>({profile:{id:"fixture-owner",label:"Owner",mode:"USER",properties:"ALL",permissions:"ALL"},user:{id:"fixture-owner"},verification:"AUTHENTICATED"})}));
vi.mock("@/components/HouseRuntime",()=>({useHouseRuntime:()=>({state:{operatingDate:"2026-10-21",exceptions:[],eventPreflight:{},guestCases:[],roomControls:{}}})}));
vi.mock("@/components/ToolsRuntime",()=>({useToolsRuntime:()=>({state:{maintenanceTickets:[],calendarEvents:[],eventPlans:[],scheduleAssignments:[],scheduleStatus:"PUBLISHED"}})}));
vi.mock("@/lib/use-cloudbeds-work-state",()=>({useCloudbedsWorkState:()=>({work:{},sync:{status:"CURRENT"}})}));
vi.mock("@/lib/use-overview-source",async original=>({...await original<typeof import("@/lib/use-overview-source")>(),useOverviewSource:({url}:{url:string})=>{
 const diagnostic={state:"COMPLETE",unresolvedRecords:0,unassignedUnits:0};
 const pms={ok:true,date:overviewDate,asOf:"2026-10-21T18:00:00Z",sync:{freshness:"LIVE"},housekeeping:[],counts:{occupancyPct:mocks.occupancy,occupancyEstimated:mocks.estimated,bookedUnits:61,occupiedUnits:60,configuredBedCapacity:122,availableUnits:62,inHouseGuests:42,housekeepingAvailable:true},activity:{inHouseGuests:42,inHouseUnits:30,arrivalGuests:12,arrivalUnits:10,pendingArrivalGuests:3,departureGuests:8,departureUnits:7,pendingDepartureGuests:0,diagnostics:{arrivals:diagnostic,departures:diagnostic}}};
 const value=url.startsWith('/api/operations/staff-overview')?overviewOperationalFixture({date:overviewDate,pms:pms as any,retained:mocks.weak}):url==="/api/reports/accommodation-performance"?overviewAccommodationPayload():url.endsWith("/cloudbeds/today")?pms:url.includes("/cloudbeds/finance")?overviewFinanceProjection():url==="/api/integrations/cloudbeds/management?view=overview"?overviewSavedManagement:url.endsWith("/parrot/yesterday")?{...overviewParrot,coverage:{truncated:false}}:url.endsWith("/parrot/today")?{...overviewParrot,date:overviewDate,summary:{revenue:4500,finishedOrders:20},coverage:{truncated:false}}:null;
 const visibleValue=mocks.missingBar&&url.endsWith("/parrot/yesterday")?null:value;
 return{value:visibleValue,state:visibleValue?(mocks.weak?"LAST_CONFIRMED":"CURRENT"):"UNAVAILABLE",lastConfirmedAt:"2026-10-21T18:00:00Z",latestAttempt:visibleValue?"SUCCESS":mocks.missingBar&&url.endsWith("/parrot/yesterday")?"FAILURE":null,error:""};
}}));
vi.mock("next/link",()=>({default:({children,...props}:React.ComponentProps<"a">)=>createElement("a",props,children)}));

beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime("2026-10-21T18:00:00Z");vi.stubGlobal("React",React);mocks.weak=false;mocks.estimated=false;mocks.occupancy=50;mocks.missingBar=false});
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers()});
const markup=()=>renderToStaticMarkup(createElement(OverviewPage));
const section=(html:string,label:string)=>{const title=html.indexOf(`<h3>${label}</h3>`),start=html.lastIndexOf("<section",title);return html.slice(start,html.indexOf("</section>",title)+10)};
const isBaseline=process.env.KPI_VISUAL_BASELINE==="1";

describe("Overview KPI presentation and unchanged values",()=>{
 it("explains the real Yesterday card's missing saved Bar source without suggesting the wrong date or zero sales",()=>{
  mocks.missingBar=true;
  const yesterday=section(markup(),"Yesterday");
  expect(yesterday).toContain("Not available yet");
  expect(yesterday).toContain("Parrot POS · closed-day sales");
  expect(yesterday).toContain("Saved closed-day Bar sales are not available yet.");
  expect(yesterday).not.toContain("Source service date does not match this KPI.");
  expect(yesterday).not.toContain("1,234");
 });
 it("keeps Today and Yesterday amounts, labels and original source descriptions",()=>{
  const html=markup(),today=section(html,"Today"),yesterday=section(html,"Yesterday");
  for(const value of ["50%","42","12","8","27.87%","588.31","163.95","42.86%","781.89","335.10","9,000","14,000","4,500"])expect(today).toContain(value);
  for(const value of ["202.39","493.83","11,000","13,000","1,234"])expect(yesterday).toContain(value);
  for(const text of ["Average Bed Rate","Dorm revenue / available dorm beds","Private revenue / available private rooms","Forecast room revenue","Parrot net sales"])expect(today).toContain(text);
  expect(today).toContain("PROVISIONAL");expect(yesterday).toContain("COMPLETED SERVICE DATE");
 });
 it("covers every requested tile and keeps weak-data warnings separate from performance",()=>{
  const html=markup(),cards=section(html,"Today")+section(html,"Yesterday");
  if(isBaseline){expect(cards).not.toContain("data-kpi-status");return}
  // The guest headline also renders when Yesterday has no PMS picture yet.
  expect(cards.match(/data-kpi-status=/g)).toHaveLength(46);
  expect(section(html,"Today")).toContain('data-kpi-status="RED"'); expect(cards).toContain("Owner approved 2026-10-23");
  expect(section(html,"Yesterday")).toContain("BELOW TARGET");expect(cards).toContain("effective 2026-09-25");
  mocks.weak=true;const weak=markup(),weakCards=section(weak,"Today")+section(weak,"Yesterday");
  expect(weakCards).not.toContain('data-kpi-status="GREEN"');expect(weakCards).not.toContain('data-kpi-status="RED"');expect(weakCards).toContain("LAST CONFIRMED");
 });
 it('uses the same guest inventory as the breakdown and moves the property figure to details',()=>{
  mocks.occupancy=97.44;
  const today=section(markup(),'Today');
  expect(today).toMatch(/data-kpi-status="RED"><span[^>]*>Occupancy<\/span>/);
  expect(today).toContain('29.41%');expect(today).toContain('20/68 sold');
  expect(today.indexOf('97.44%')).toBeGreaterThan(today.indexOf('Cloudbeds property comparison'));
  mocks.estimated=true;expect(section(markup(),'Today')).toContain('29.41%');
 });
 it('weights the actual sold counts and uses the same rate for the assessment on both days',()=>{
  const models=overviewAccommodationPayload();
  for(const [model,period,dorm,rooms,expected,status] of [
   [models.today,'TODAY',87,5,'80.70%','YELLOW'],[models.yesterday,'YESTERDAY',101,6,'93.86%','GREEN']
  ] as const){
   Object.assign(model.dorm,{soldAccommodations:dorm,sourceCapacity:108,occupancyPct:dorm/108*100});
   Object.assign(model.private,{roomsSold:rooms,sourceCapacity:6,occupancyPct:rooms/6*100});
   const before=JSON.stringify(model),row=guestOccupancy(model,model.startDate,period,'CURRENT');
   expect(row.value).toBe(expected);expect(row.meta).toContain((dorm+rooms)+'/114 sold');
   expect(row.assessment.status).toBe(status);
   expect(guestOccupancy(model,model.startDate,period,'LAST_CONFIRMED').assessment.status).toBe('NEUTRAL');
   expect(JSON.stringify(model)).toBe(before);
  }
 });
 it('holds back mixed dates, conflicting rates, missing capacity and invalid source evidence',()=>{
  const {today,yesterday}=overviewAccommodationPayload();
  for(const model of [undefined,yesterday,{...today,propertyId:'other'},{...today,asOf:null},
   {...today,dorm:{...today.dorm,sourceCapacity:null}},{...today,private:{...today.private,roomsSold:null}},
   {...today,dorm:{...today.dorm,occupancyPct:95}},{...today,private:{...today.private,sourceCapacity:0}}]){
   expect(guestOccupancy(model,overviewDate,'TODAY','CURRENT')).toMatchObject({value:'Pending',assessment:{status:'NEUTRAL'}});
  }
  expect(guestOccupancy(today,overviewDate,'YESTERDAY','CURRENT').value).toBe('Pending');
  Object.assign(today.dorm,{soldAccommodations:0,occupancyPct:0});
  Object.assign(today.private,{roomsSold:0,occupancyPct:0});
  expect(guestOccupancy(today,overviewDate,'TODAY','CURRENT').value).toBe('0.00%');
 });
 it("keeps all collections, revenue and contextual counts neutral",()=>{const html=markup(),cards=section(html,"Today")+section(html,"Yesterday");const rows=[...cards.matchAll(/<div [^>]*data-kpi-status="([^"]+)"[^>]*><span[^>]*>([^<]+)/g)];for(const label of ["Money collected","Expected revenue","Revenue","Guests in house","Arrivals today","Departures today"]){const matches=rows.filter(row=>row[2]===label);expect(matches.length).toBeGreaterThan(0);expect(matches.every(row=>row[1]==="NEUTRAL")).toBe(true)}});
 it("does not mutate source facts or store calculated assessments",()=>{const before=JSON.stringify({overviewFinance,overviewManagement,overviewParrot});markup();expect(JSON.stringify({overviewFinance,overviewManagement,overviewParrot})).toBe(before)});
 it("can export the real rendered KPI sections for isolated browser evidence",()=>{
  if(!process.env.KPI_EVIDENCE_DIR)return;
  const html=markup(),cards=section(html,"Today")+section(html,"Yesterday");
  let css=["card-layout.css","globals.css","design-tokens.css","overview311.css","strict311.css","parity-fixes.css"].map(name=>readFileSync(join("src/app",name),"utf8")).join("\n");
  let moduleCss=readFileSync("src/app/operations/overview/overview.module.css","utf8");
  const pageClasses=[...new Set([...moduleCss.matchAll(/\.([a-zA-Z_][\w-]*)/g)].map(match=>match[1]))];
  for(const name of pageClasses)moduleCss=moduleCss.replace(new RegExp(`\\.${name}(?![\\w-])`,"g"),`.${pageStyles[name]}`);
  css+="\n"+moduleCss;
  const statusPath="src/components/OverviewKpiStatus.module.css";
  if(existsSync(statusPath)){
   let statusCss=readFileSync(statusPath,"utf8");const classes=[...cards.matchAll(/class="([^"]+)"/g)].flatMap(m=>m[1].split(" "));
   for(const name of ["metric","assessment","label","detail"]){const scoped=classes.find(c=>c.startsWith(`_${name}_`)&&c!==pageStyles[name]);if(scoped)statusCss=statusCss.replace(new RegExp(`\\.${name}(?![\\w-])`,"g"),`.${scoped}`)}
   css+="\n"+statusCss;
  }
  mkdirSync(process.env.KPI_EVIDENCE_DIR,{recursive:true});
  const label=isBaseline?"baseline":"candidate";
  writeFileSync(join(process.env.KPI_EVIDENCE_DIR,`${label}.html`),`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>House Overview KPI ${label}</title><style>${css}</style></head><body><main class="page overview311"><p style="font:11px var(--mono)">CONTROL REVIEW · ${label.toUpperCase()} · ISOLATED OWNER FIXTURE · NOT PRODUCTION</p><div class="grid">${cards}</div></main></body></html>`);
  writeFileSync(join(process.env.KPI_EVIDENCE_DIR,`${label}-facts.json`),JSON.stringify({date:overviewDate,yesterday:overviewYesterday,accommodation:overviewAccommodationPayload(),finance:overviewFinance,management:overviewManagement,parrot:overviewParrot},null,2));
 });
});
