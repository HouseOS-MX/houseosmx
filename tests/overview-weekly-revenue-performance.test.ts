import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {combineWeeklyRevenueStates,evaluateWeeklyRevenueComponent,type OverviewSeriesPoint} from "@/domain/overview-financial-pulse";

const point=(date:string,value:number|null,state:OverviewSeriesPoint["state"]="COMPLETE"):OverviewSeriesPoint=>({date,value,state});
const component=(current:number,comparison:number)=>evaluateWeeklyRevenueComponent({current:[point("2026-09-14",current)],comparison:[point("2025-09-15",comparison)],source:"canonical",basis:"equivalent weekdays"});

describe("Weekly Revenue Performance policy",()=>{
  it("applies the approved component thresholds exactly",()=>{
    expect(component(100,100)).toMatchObject({state:"ON_PACE",percent:100});
    expect(component(90,100)).toMatchObject({state:"WATCH",percent:90});
    expect(component(99_999,100_000)).toMatchObject({state:"WATCH",percent:99.999});
    expect(component(89.99,100)).toMatchObject({state:"AT_RISK",percent:89.99});
  });

  it("never converts missing, incomplete, or zero-baseline comparison truth into a status",()=>{
    expect(evaluateWeeklyRevenueComponent({current:[],comparison:[],source:"canonical",basis:"equivalent"})).toMatchObject({state:"NOT_ESTABLISHED",currentRevenue:null,comparisonRevenue:null});
    expect(evaluateWeeklyRevenueComponent({current:[point("2026-09-14",null,"MISSING")],comparison:[point("2025-09-15",100)],source:"canonical",basis:"equivalent"}).state).toBe("NOT_ESTABLISHED");
    expect(evaluateWeeklyRevenueComponent({current:[point("2026-09-14",100)],comparison:[point("2025-09-15",100,"PARTIAL")],source:"canonical",basis:"equivalent"}).state).toBe("NOT_ESTABLISHED");
    expect(component(100,0)).toMatchObject({state:"NOT_ESTABLISHED",comparisonRevenue:null});
  });

  it("combines Bed and Bar without revenue weighting",()=>{
    expect(combineWeeklyRevenueStates("ON_PACE","ON_PACE",3).state).toBe("ON_PACE");
    expect(combineWeeklyRevenueStates("ON_PACE","WATCH",3).state).toBe("WATCH");
    expect(combineWeeklyRevenueStates("AT_RISK","ON_PACE",3).state).toBe("AT_RISK");
    expect(combineWeeklyRevenueStates("ON_PACE","NOT_ESTABLISHED",3).state).toBe("NOT_ESTABLISHED");
    expect(combineWeeklyRevenueStates("ON_PACE","ON_PACE",0).state).toBe("NOT_ESTABLISHED");
  });
});

const mocks=vi.hoisted(()=>({docs:new Map<string,any>(),archive:new Map<string,any>(),report:null as any,reportError:null as Error|null,week:null as any,archiveReads:0}));
vi.mock("@/server/house-store",()=>({getSharedDocument:async()=>({state:{...mocks.week,ok:true,source:"parrot",schemaVersion:4,asOf:"2026-09-16T17:00:00Z"}})}));
vi.mock("@/server/access-control",()=>({userHasPermissionResolved:async()=>true}));
vi.mock("@/server/canonical-data",()=>({readCanonicalDataMany:async(domains:string[])=>new Map(domains.flatMap(domain=>mocks.docs.has(domain)?[[domain,mocks.docs.get(domain)]]:[]))}));
vi.mock("@/server/cloudbeds-sync",()=>({getCanonicalCloudbedsReporting:async()=>{if(mocks.reportError)throw mocks.reportError;return{data:mocks.report,sync:{freshness:"LIVE",syncedAt:new Date().toISOString()}}}}));
vi.mock("@/server/parrot-week-fast",()=>({getFastParrotWeekSnapshot:async()=>mocks.week}));
vi.mock("@/server/parrot-history-read",()=>({getArchivedParrotDays:async()=>{mocks.archiveReads++;return mocks.archive}}));
vi.mock("@/server/financial-history",()=>({ensureCompletedBedFinancialFacts:async(_:string[],retained:unknown)=>retained}));

import {getOverviewFinancialPulse} from "@/server/overview-financial-pulse";

const daily=(date:string,roomRevenue:number,status="LIVE")=>({data:{date,revenue:{roomRevenue},sources:{cloudbeds:{status}}}});
const archive=(date:string,revenue:number)=>({date,revenue,grossSales:revenue,discounts:0,orders:1,itemsSold:1,averageOrder:revenue,customers:1,orderRows:1,itemRows:1,lastSyncAt:`${date}T18:00:00.000Z`,hourlyRevenue:[],revenueThrough:()=>revenue});
const weekSnapshot=(today:string)=>({week:{monday:"2026-09-14",sunday:"2026-09-20"},days:[{date:today,revenue:700,status:"LIVE",sourceStatus:"Parrot live",previousRevenue:null}],summary:{revenue:700,grossSales:700,discounts:0,orders:1,elapsedDays:1,availableElapsedDays:1,samePointLastWeekRevenue:null},freshness:"LIVE",coverage:{truncated:false},paceModel:null});

describe("Weekly Revenue Performance canonical integration",()=>{
  beforeEach(()=>{
    vi.useFakeTimers();vi.setSystemTime(new Date("2026-09-16T18:00:00.000Z"));mocks.docs.clear();mocks.archive.clear();mocks.reportError=null;mocks.archiveReads=0;
    mocks.report={status:"LIVE",today:{roomRevenue:3000},monthToDate:{roomRevenue:30_000}};mocks.week=weekSnapshot("2026-09-16");
    mocks.docs.set("financial-daily-2026-09-14",daily("2026-09-14",100));mocks.docs.set("financial-daily-2026-09-15",daily("2026-09-15",100));
    mocks.docs.set("financial-daily-2025-09-15",daily("2025-09-15",80));mocks.docs.set("financial-daily-2025-09-16",daily("2025-09-16",120));
    mocks.archive.set("2026-09-14",archive("2026-09-14",90));mocks.archive.set("2026-09-15",archive("2026-09-15",100));
    mocks.archive.set("2026-09-07",archive("2026-09-07",100));mocks.archive.set("2026-09-08",archive("2026-09-08",100));
  });

  it("keeps retained daily and weekly truth while reading the canonical month archive",async()=>{
    mocks.reportError=new Error("DFR unavailable");
    const result=await getOverviewFinancialPulse({} as any,{section:"bar",retainedOnly:true});
    expect(result.bar.periods.find(p=>p.key==="TODAY")).toMatchObject({amount:700,state:"STALE"});
    expect(result.bar.periods.find(p=>p.key==="MONTH")).toMatchObject({amount:1090,state:"STALE",barMonthlyPace:{completedDays:4,completedRevenue:390,sourceState:"PARTIAL"}});
    expect(mocks.archiveReads).toBe(1);
  });

  it("uses equivalent completed weekdays and keeps today provisional",async()=>{
    const result=await getOverviewFinancialPulse({} as any),weekly=result.weeklyRevenuePerformance;
    expect(weekly.week).toEqual({monday:"2026-09-14",sunday:"2026-09-20",completedThrough:"2026-09-15",completedDays:2});
    expect(weekly.bed).toMatchObject({state:"ON_PACE",percent:100,currentRevenue:200,comparisonRevenue:200,currentDates:["2026-09-14","2026-09-15"],comparisonDates:["2025-09-15","2025-09-16"]});
    expect(weekly.bar).toMatchObject({state:"WATCH",percent:95,currentRevenue:190,comparisonRevenue:200,currentDates:["2026-09-14","2026-09-15"],comparisonDates:["2026-09-07","2026-09-08"]});
    expect(weekly).toMatchObject({state:"WATCH",provisional:{date:"2026-09-16",bedRevenue:3000,barRevenue:700}});
    expect(weekly.bed.currentDates).not.toContain("2026-09-16");expect(weekly.bar.currentDates).not.toContain("2026-09-16");
    expect(mocks.archiveReads).toBe(1);
  });

  it("withholds overall status when one Parrot archive date is incomplete",async()=>{
    mocks.archive.delete("2026-09-08");
    const weekly=(await getOverviewFinancialPulse({} as any)).weeklyRevenuePerformance;
    expect(weekly.bar).toMatchObject({state:"NOT_ESTABLISHED",currentRevenue:null,comparisonRevenue:null});expect(weekly.state).toBe("NOT_ESTABLISHED");
  });

  it("keeps Monday provisional and reports zero completed days",async()=>{
    vi.setSystemTime(new Date("2026-09-14T18:00:00.000Z"));mocks.week=weekSnapshot("2026-09-14");
    const weekly=(await getOverviewFinancialPulse({} as any)).weeklyRevenuePerformance;
    expect(weekly.week.completedDays).toBe(0);expect(weekly.state).toBe("NOT_ESTABLISHED");expect(weekly.provisional).toMatchObject({bedRevenue:3000,barRevenue:700});
  });

  it("returns truthful Bar data when the independent Bed section fails",async()=>{
    mocks.reportError=new Error("Cloudbeds unavailable");const result=await getOverviewFinancialPulse({} as any);
    expect(result.bed).toMatchObject({available:true,periods:[],reason:"Cloudbeds unavailable"});
    expect(result.bar.available).toBe(true);expect(result.bar.periods.find(period=>period.key==="TODAY")).toMatchObject({amount:700,state:"LIVE"});
    expect(result.weeklyRevenuePerformance.provisional).toMatchObject({bedRevenue:null,bedState:"UNAVAILABLE",barRevenue:700});
  });

  afterEach(()=>vi.useRealTimers());
});
