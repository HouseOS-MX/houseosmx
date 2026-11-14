import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {buildDailyFinancialFact,type DailyFinancialFact} from "@/domain/financial";
import type {CloudbedsRevenueReporting} from "@/server/cloudbeds-reporting-revenue";

const state=vi.hoisted(()=>({documents:new Map<string,any>(),writes:[] as string[],provider:vi.fn(),archiveReads:0,canRead:true,writeFailure:false}));
vi.mock("@/server/house-store",()=>({
  getSharedDocument:async(scope:string)=>state.documents.get(scope)??null,
  getSharedDocumentsRaw:async(scopes:string[])=>new Map(scopes.flatMap(scope=>state.documents.has(scope)?[[scope,state.documents.get(scope)]]:[])),
  saveSharedDocument:async(scope:string,value:unknown,revision:number)=>{if(state.writeFailure)throw new Error("Storage unavailable");const current=state.documents.get(scope);if((current?.revision??0)!==revision)return{ok:false};const document={scope,state:value,revision:revision+1};state.documents.set(scope,document);state.writes.push(scope);return{ok:true,document}},
}));
vi.mock("@/server/cloudbeds-reporting-revenue",()=>({getCloudbedsRevenueReporting:(date:string)=>state.provider(date)}));
vi.mock("@/server/access-control",()=>({userHasPermissionResolved:async()=>state.canRead}));
vi.mock("@/server/parrot-today-fast",()=>({getFastParrotTodaySnapshot:vi.fn(()=>{throw new Error("Bed must not refresh Parrot")})}));
vi.mock("@/server/parrot-report-items",()=>({getParrotSoldItemsReport:vi.fn(()=>{throw new Error("Bed must not refresh Parrot")})}));
vi.mock("@/server/parrot-week-fast",()=>({getFastParrotWeekSnapshot:async()=>({week:{monday:"2026-10-05",sunday:"2026-10-11"},days:[{date:"2026-10-08",revenue:700,status:"LIVE",sourceStatus:"Parrot live",previousRevenue:null}],summary:{revenue:700,grossSales:700,discounts:0,orders:1,elapsedDays:1,availableElapsedDays:1,samePointLastWeekRevenue:null},freshness:"LIVE",coverage:{truncated:false},paceModel:null})}));
vi.mock("@/server/parrot-history-read",()=>({getArchivedParrotDays:async()=>{state.archiveReads++;return new Map(["2026-09-28","2026-09-29","2026-09-30","2026-10-01","2026-10-02","2026-10-03","2026-10-04","2026-10-05","2026-10-06","2026-10-07"].map(date=>[date,{date,revenue:17000,grossSales:17000,discounts:0,orders:1,itemsSold:1,averageOrder:17000}]))}}));

import {ensureCompletedBedFinancialFacts} from "@/server/financial-history";
import {readCanonicalDataMany} from "@/server/canonical-data";
import {getOverviewFinancialPulse,refreshOverviewBedFinancialFacts} from "@/server/overview-financial-pulse";
import {withLiveSourceRefresh} from '@/server/live-source-policy';

const propertyId="8335835769864192",scope=(domain:string)=>`canonical:${propertyId}:${domain}`;
const period=(roomRevenue:number|null)=>({roomRevenue,totalRevenue:roomRevenue,itemsAndServicesRevenue:0,adjustments:0,occupancyPct:80,adr:250,revpar:200});
const report=(date:string,roomRevenue=100):CloudbedsRevenueReporting=>({date,source:"CLOUDBEDS_DAILY_FINANCIAL",status:"LIVE",message:"Selected-date DFR",today:period(roomRevenue),monthToDate:period(999999),forecastToday:period(888888)});
const fact=(date:string,value=100)=>buildDailyFinancialFact({property:{id:propertyId,name:"Apapacho Hostal"},date,asOf:"2026-10-08T17:00:00Z",currency:"MXN",cloudbeds:{status:"LIVE",message:"Existing selected-date DFR",...period(value)},parrot:null});
function retain(domain:string,data:unknown,syncedAt="2026-10-08T17:00:00Z",revision=7){state.documents.set(scope(domain),{scope:scope(domain),revision,state:{schemaVersion:1,domain,propertyId,source:domain.startsWith("reporting")?"CLOUDBEDS_REPORTING":"CLOUDBEDS_DAILY_FINANCIAL+PARROT_POS",syncedAt,serviceDate:(data as {date:string}).date,data,attempts:1}})}
const retainDay=(date:string,value=100)=>retain(`financial-daily-${date}`,fact(date,value));
const dailyWrites=()=>state.writes.filter(value=>value.includes(":financial-daily-"));
async function ensure(dates:string[]){return withLiveSourceRefresh(propertyId,'CLOUDBEDS',async()=>{const retained=await readCanonicalDataMany<unknown>(dates.map(date=>`financial-daily-${date}`),propertyId);return ensureCompletedBedFinancialFacts(dates,retained)})}
// Recovery belongs to the existing producer; the subsequent screen only reads.
const overview=async()=>{if(state.canRead)await withLiveSourceRefresh(propertyId,'CLOUDBEDS',()=>refreshOverviewBedFinancialFacts());return getOverviewFinancialPulse({} as any,{section:"bed"});};

beforeEach(()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date("2026-10-08T18:00:00Z"));state.documents.clear();state.writes=[];state.archiveReads=0;state.canRead=true;state.writeFailure=false;
  state.provider.mockReset().mockImplementation(async(date:string)=>report(date));
  retain("reporting-2026-10-08",report("2026-10-08",5000),"2026-10-08T18:00:00Z");
  for(const year of [2025,2026])for(let day=1;day<=7;day++)retainDay(`${year}-10-${String(day).padStart(2,"0")}`);
  retainDay("2025-10-08");retain("reporting-2025-10-31",report("2025-10-31"));
});
afterEach(()=>vi.useRealTimers());

describe("completed Bed canonical daily lifecycle",()=>{
  it("keeps all retained completed dates unchanged without source reads or writes",async()=>{
    const before=JSON.stringify([...state.documents]);const result=await overview();
    expect(result.weeklyRevenuePerformance.bed).toMatchObject({state:"ON_PACE",currentRevenue:300,comparisonRevenue:300});
    expect(JSON.stringify([...state.documents])).toBe(before);expect(state.provider).not.toHaveBeenCalled();expect(state.writes).toEqual([]);
  });
  it("establishes one missing current-week date from retained post-close DFR",async()=>{
    state.documents.delete(scope("financial-daily-2026-10-06"));retain("reporting-2026-10-06",report("2026-10-06"));
    expect((await overview()).weeklyRevenuePerformance.bed.currentRevenue).toBe(300);
    expect(dailyWrites()).toEqual([scope("financial-daily-2026-10-06")]);expect(state.provider).not.toHaveBeenCalled();
  });
  it("reconstructs several completed dates and uses the exact observed Oct 5–7 values",async()=>{
    retainDay("2026-10-05",27555.18);
    for(const [date,value] of [["2026-10-06",25642.48],["2026-10-07",19751.20]] as const){state.documents.delete(scope(`financial-daily-${date}`));retain(`reporting-${date}`,report(date,value));}
    const result=await overview();expect(result.weeklyRevenuePerformance.bed.currentRevenue).toBe(72948.86);expect(dailyWrites()).toHaveLength(2);
    expect(result.weeklyRevenuePerformance.bed.currentDates).toEqual(["2026-10-05","2026-10-06","2026-10-07"]);
  });
  it("reconstructs a prior-year equivalent weekday using that service date, not the current date",async()=>{
    state.documents.delete(scope("financial-daily-2025-10-08"));state.provider.mockImplementation(async(date:string)=>report(date,50));
    const weekly=(await overview()).weeklyRevenuePerformance.bed;
    expect(state.provider).toHaveBeenCalledExactlyOnceWith("2025-10-08");expect(weekly.comparisonDates).toEqual(["2025-10-06","2025-10-07","2025-10-08"]);expect(weekly.comparisonRevenue).toBe(250);
  });
  it("leaves a failed reconstruction missing and the weekly comparison NOT_ESTABLISHED",async()=>{
    state.documents.delete(scope("financial-daily-2026-10-06"));state.provider.mockImplementation(async(date:string)=>({...report(date),status:"UNAVAILABLE",today:period(null)}));
    const weekly=(await overview()).weeklyRevenuePerformance.bed;
    expect(weekly).toMatchObject({state:"NOT_ESTABLISHED",currentRevenue:null});expect(dailyWrites()).toEqual([]);expect(state.documents.has(scope("financial-daily-2026-10-06"))).toBe(false);
  });
  it("does not materialize today, and excludes it from the completed weekly status",async()=>{
    const result=await overview();expect(result.weeklyRevenuePerformance.provisional).toMatchObject({date:"2026-10-08",bedRevenue:5000});
    expect(result.weeklyRevenuePerformance.bed.currentDates).not.toContain("2026-10-08");expect(state.documents.has(scope("financial-daily-2026-10-08"))).toBe(false);
    await expect(ensure(["2026-10-08"])).rejects.toThrow("completed service dates only");
  });
  it("preserves an old complete canonical fact even when reporting has a different value",async()=>{
    retain("financial-daily-2026-10-05",fact("2026-10-05",27555.18),"2026-10-05T18:00:00Z",126);retain("reporting-2026-10-05",report("2026-10-05",23289.82));
    const before=JSON.stringify(state.documents.get(scope("financial-daily-2026-10-05")));await overview();
    expect(JSON.stringify(state.documents.get(scope("financial-daily-2026-10-05")))).toBe(before);expect(state.provider).not.toHaveBeenCalled();expect(dailyWrites()).toEqual([]);
  });
  it("never substitutes MTD or forecast revenue for a missing selected-date amount",async()=>{
    state.documents.delete(scope("financial-daily-2026-10-06"));state.provider.mockImplementation(async(date:string)=>({...report(date),status:"PARTIAL",today:period(null)}));
    const result=await overview();expect(result.bed.periods.find(value=>value.key==="MONTH")?.amount).toBe(999999);
    expect(result.weeklyRevenuePerformance.bed.state).toBe("NOT_ESTABLISHED");expect(dailyWrites()).toEqual([]);
  });
  it("rejects invalid, future and unbounded retention windows before fetching a source",async()=>{
    await expect(ensureCompletedBedFinancialFacts(Array.from({length:69},(_,index)=>`2025-01-${index}`),new Map())).rejects.toThrow("68-service-date");
    for(const date of ["2026-02-30","2026-10-09","not-a-date"])await expect(ensure([date])).rejects.toThrow("completed service dates only");
    expect(state.provider).not.toHaveBeenCalled();expect(state.writes).toEqual([]);
  });
  it("bounds provider work and continues unresolved gaps on the next producer cycle",async()=>{
    const dates=Array.from({length:8},(_,index)=>`2025-09-${String(index+1).padStart(2,"0")}`);
    await ensure(dates);expect(state.provider).toHaveBeenCalledTimes(4);expect(dailyWrites()).toHaveLength(4);
    await ensure(dates);expect(state.provider).toHaveBeenCalledTimes(8);expect(dailyWrites()).toHaveLength(8);
    await ensure(dates);expect(state.provider).toHaveBeenCalledTimes(8);expect(dailyWrites()).toHaveLength(8);
  });
  it("does not allow unavailable dates to starve other gaps on subsequent producer cycles",async()=>{
    const dates=Array.from({length:8},(_,index)=>`2025-09-${String(index+1).padStart(2,"0")}`);
    state.provider.mockImplementation(async(date:string)=>({...report(date),status:"UNAVAILABLE",today:period(null)}));
    await ensure(dates);await ensure(dates);expect(state.provider.mock.calls.map(([date])=>date)).toEqual(dates);expect(dailyWrites()).toEqual([]);
  });
  it("requires a post-close DFR snapshot instead of freezing an intraday value after midnight",async()=>{
    state.documents.delete(scope("financial-daily-2026-10-07"));retain("reporting-2026-10-07",report("2026-10-07",12),"2026-10-08T05:59:59Z");
    await overview();expect(state.provider).toHaveBeenCalledExactlyOnceWith("2026-10-07");expect(state.documents.get(scope("financial-daily-2026-10-07"))?.state.data.revenue.roomRevenue).toBe(100);
  });
  it("makes the previous live day recoverable on the next service date without a report-page visit",async()=>{
    const date="2026-10-08";await overview();expect(state.documents.has(scope(`financial-daily-${date}`))).toBe(false);
    vi.setSystemTime(new Date("2026-10-09T08:00:00Z"));retain(`reporting-${date}`,report(date,5000),"2026-10-09T06:00:00Z");
    await ensure([date]);expect(state.documents.get(scope(`financial-daily-${date}`))?.state.data.revenue.roomRevenue).toBe(5000);
  });
  it("does not refresh sources or write from the retained-only Overview path",async()=>{
    state.documents.delete(scope("financial-daily-2026-10-06"));retain("reporting-2026-10-06",report("2026-10-06"));
    const result=await getOverviewFinancialPulse({} as any,{section:"bed",retainedOnly:true});
    expect(result.weeklyRevenuePerformance.bed.state).toBe("NOT_ESTABLISHED");expect(state.provider).not.toHaveBeenCalled();expect(state.writes).toEqual([]);
  });
  it("ordinary Overview open, reopen and retry leave missing comparisons unknown without recovery writes",async()=>{
    state.documents.delete(scope("financial-daily-2026-10-06"));retain("reporting-2026-10-06",report("2026-10-06"));
    for(let i=0;i<3;i++){const result=await getOverviewFinancialPulse({} as any,{section:'bed'});expect(result.weeklyRevenuePerformance.bed.state).toBe('NOT_ESTABLISHED');}
    expect(state.provider).not.toHaveBeenCalled();expect(state.writes).toEqual([]);
  });
  it("completed comparison recovery requires producer ownership before any work",async()=>{
    await expect(refreshOverviewBedFinancialFacts()).rejects.toThrow('refresh ownership');expect(state.provider).not.toHaveBeenCalled();expect(state.writes).toEqual([]);
  });
  it("keeps the Bar weekly result and MX$17,000 target identical during Bed recovery",async()=>{
    const before=await getOverviewFinancialPulse({} as any);state.documents.delete(scope("financial-daily-2026-10-06"));retain("reporting-2026-10-06",report("2026-10-06"));
    const after=await getOverviewFinancialPulse({} as any);
    expect(after.bar).toEqual(before.bar);expect(after.weeklyRevenuePerformance.bar).toEqual(before.weeklyRevenuePerformance.bar);
    expect(after.bar.periods.find(value=>value.key==="WEEK")?.barWeeklyPace?.targetPerDay).toBe(17000);expect(state.archiveReads).toBe(4);
  });
  it("preserves retained Parrot fields and classifications when only Bed is missing",async()=>{
    const date="2026-10-06",previous=fact(date);previous.revenue.roomRevenue=null;previous.revenue.barRevenue=80;previous.sources.cloudbeds.status="UNAVAILABLE";
    previous.sources.parrot={status:"PARTIAL",basis:"RETAINED_PROVISIONAL",sourceState:"LAST CONFIRMED",message:"Existing partial Bar"};previous.bar={grossSales:100,discounts:20,orders:1,itemsSold:2,averageOrder:80};
    retain(`financial-daily-${date}`,previous);retain(`reporting-${date}`,report(date));await ensure([date]);const recovered=state.documents.get(scope(`financial-daily-${date}`))?.state.data;
    expect(recovered.bar).toEqual(previous.bar);expect(recovered.sources.parrot).toEqual(previous.sources.parrot);expect(recovered.revenue.barRevenue).toBe(80);expect(recovered.completeness).toBe("PARTIAL");
  });
  it("treats confirmed zero daily revenue as authoritative",async()=>{
    state.documents.delete(scope("financial-daily-2026-10-06"));retain("reporting-2026-10-06",report("2026-10-06",0));await ensure(["2026-10-06"]);
    expect(state.documents.get(scope("financial-daily-2026-10-06"))?.state.data.revenue.roomRevenue).toBe(0);expect(dailyWrites()).toHaveLength(1);
  });
  it("does not create canonical facts when storage fails",async()=>{
    state.documents.delete(scope("financial-daily-2026-10-06"));retain("reporting-2026-10-06",report("2026-10-06"));state.writeFailure=true;
    expect((await overview()).weeklyRevenuePerformance.bed.state).toBe("NOT_ESTABLISHED");expect(dailyWrites()).toEqual([]);
  });
  it("preserves recovered facts across a second Overview read without another write",async()=>{
    state.documents.delete(scope("financial-daily-2026-10-06"));retain("reporting-2026-10-06",report("2026-10-06"));const first=await overview(),second=await overview();
    expect(second.weeklyRevenuePerformance.bed).toEqual(first.weeklyRevenuePerformance.bed);expect(dailyWrites()).toHaveLength(1);
  });
  it("does not attempt self-healing for a user without Bed reporting permission",async()=>{
    state.canRead=false;state.documents.delete(scope("financial-daily-2026-10-06"));const result=await overview();
    expect(result.bed.available).toBe(false);expect(state.provider).not.toHaveBeenCalled();expect(state.writes).toEqual([]);
  });
  it("deduplicates service dates before materializing canonical facts",async()=>{
    state.documents.delete(scope("financial-daily-2026-10-06"));retain("reporting-2026-10-06",report("2026-10-06"));await ensure(["2026-10-06","2026-10-06"]);expect(dailyWrites()).toHaveLength(1);
  });
  it("rejects a mismatched retained fact instead of altering another property or accepting its revenue",async()=>{
    const date="2026-10-06",wrong=fact(date);wrong.property.id="other-property";retain(`financial-daily-${date}`,wrong);retain(`reporting-${date}`,report(date));
    const before=JSON.stringify(state.documents.get(scope(`financial-daily-${date}`))),healed=await ensure([date]);
    expect(healed.has(`financial-daily-${date}`)).toBe(false);expect(JSON.stringify(state.documents.get(scope(`financial-daily-${date}`)))).toBe(before);expect(dailyWrites()).toEqual([]);
  });
});
