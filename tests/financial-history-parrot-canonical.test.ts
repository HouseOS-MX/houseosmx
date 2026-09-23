import {beforeEach,describe,expect,it,vi} from "vitest";

const state=vi.hoisted(()=>({
  archive:new Map<string,any>(),
  archiveError:null as Error|null,
  today:null as any,
  provisional:null as any,
  provisionalError:null as Error|null,
  retained:null as any,
  canonical:vi.fn(async(options:any)=>({data:state.retained?.data,sync:{force:options.force}})),
}));

vi.mock("@/server/cloudbeds-reporting-revenue",()=>({
  getCloudbedsRevenueReporting:vi.fn(async()=>({
    status:"LIVE",message:"Cloudbeds live",
    today:{roomRevenue:1000,totalRevenue:1100,itemsAndServicesRevenue:100,adjustments:0,occupancyPct:80,adr:250,revpar:200},
  })),
}));
vi.mock("@/server/parrot-history-read",()=>({getArchivedParrotDays:vi.fn(async()=>{if(state.archiveError)throw state.archiveError;return state.archive})}));
vi.mock("@/server/parrot-today-fast",()=>({getFastParrotTodaySnapshot:vi.fn(async()=>state.today)}));
vi.mock("@/server/parrot-report-items",()=>({getParrotSoldItemsReport:vi.fn(async()=>{if(state.provisionalError)throw state.provisionalError;return state.provisional})}));
vi.mock("@/server/canonical-data",()=>({
  readCanonicalData:vi.fn(async()=>state.retained),
  getCanonicalData:(options:any)=>state.canonical(options),
}));

import {getDailyFinancialFact,loadDailyFinancialFact} from "@/server/financial-history";

const archived={
  date:"2026-09-13",revenue:11710,grossSales:16460,discounts:4750,orders:122,itemsSold:223,averageOrder:95.98,
  customers:0,orderRows:122,itemRows:223,lastSyncAt:"2026-09-14T13:15:00.000Z",hourlyRevenue:[],revenueThrough:()=>0,
};
const live={
  ok:true,source:"parrot",date:"2026-09-14",asOf:"2026-09-14T18:00:00.000Z",freshness:"LIVE",
  stores:[],summary:{revenue:0,grossSales:0,discounts:0,finishedOrders:0,customers:0,itemsSold:0,averageOrder:0},hourly:[],topItems:[],
  coverage:{ordersFetched:0,itemsFetched:0,truncated:false,rateLimitRemaining:10},
};

describe("daily financial Parrot population",()=>{
  beforeEach(()=>{
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-14T18:00:00.000Z"));
    state.archive=new Map([[archived.date,archived]]);
    state.archiveError=null;
    state.today={...live};
    state.provisional={ok:true,schemaVersion:4,source:"parrot",date:"2026-09-13",asOf:"2026-09-14T01:00:00.000Z",freshness:"LIVE",sourceState:"PROVISIONAL",financial:{netSales:9930,grossSales:9960,discounts:30,finishedOrders:84,itemsSold:148,averageOrder:118.21},summary:{distinctItems:20,quantity:148,lineRevenue:9000},items:[],hourlyMix:[],coverage:{ordersFetched:84,itemsFetched:148,truncated:false,rateLimitRemaining:8}};
    state.provisionalError=null;
    state.retained=null;
  });

  it("uses the complete closed-day archive population for a past date",async()=>{
    const fact=await loadDailyFinancialFact("2026-09-13");
    expect(fact.revenue.barRevenue).toBe(11710);
    expect(fact.bar).toMatchObject({grossSales:16460,discounts:4750,orders:122,itemsSold:223,averageOrder:95.98});
    expect(fact.sources.parrot).toMatchObject({status:"LIVE",basis:"CLOSED_DAY_ARCHIVE"});
    expect(fact.completeness).toBe("COMPLETE");
  });

  it("uses the complete full-day provisional population while the closed archive is absent",async()=>{
    state.archive=new Map();
    const fact=await loadDailyFinancialFact("2026-09-13");
    expect(fact.revenue.barRevenue).toBe(9930);
    expect(fact.bar).toMatchObject({grossSales:9960,discounts:30,orders:84,itemsSold:148,averageOrder:118.21});
    expect(fact.sources.parrot).toMatchObject({status:"PARTIAL",basis:"RETAINED_PROVISIONAL",sourceState:"PROVISIONAL"});
    expect(fact.completeness).toBe("PARTIAL");
  });

  it("preserves a rollover snapshot as PROVISIONAL while the closed archive is pending",async()=>{
    const liveFact=await loadDailyFinancialFact("2026-09-14");
    vi.setSystemTime(new Date("2026-09-15T18:00:00.000Z"));
    state.archive=new Map();
    state.provisional={...state.provisional,date:"2026-09-14",financial:{netSales:0,grossSales:0,discounts:0,finishedOrders:0,itemsSold:0,averageOrder:0}};
    const fact=await loadDailyFinancialFact("2026-09-14",liveFact);
    expect(fact.revenue.barRevenue).toBe(0);
    expect(fact.sources.parrot).toMatchObject({status:"PARTIAL",basis:"RETAINED_PROVISIONAL",sourceState:"PROVISIONAL"});
    expect(fact.sources.parrot.message).toContain("awaiting closed-day archive");
  });

  it("preserves retained values as LAST CONFIRMED when the archive read fails",async()=>{
    const liveFact=await loadDailyFinancialFact("2026-09-14");
    vi.setSystemTime(new Date("2026-09-15T18:00:00.000Z"));
    state.archiveError=new Error("archive unavailable");
    const fact=await loadDailyFinancialFact("2026-09-14",liveFact);
    expect(fact.revenue.barRevenue).toBe(0);
    expect(fact.sources.parrot).toMatchObject({status:"PARTIAL",basis:"RETAINED_PROVISIONAL",sourceState:"LAST CONFIRMED"});
  });

  it("uses the same live snapshot population as the Overview and preserves a confirmed zero",async()=>{
    const fact=await loadDailyFinancialFact("2026-09-14");
    expect(fact.revenue.barRevenue).toBe(0);
    expect(fact.bar).toMatchObject({grossSales:0,discounts:0,orders:0,itemsSold:0,averageOrder:0});
    expect(fact.sources.parrot).toMatchObject({status:"LIVE",basis:"LIVE_INTRADAY"});
    expect(fact.completeness).toBe("COMPLETE");
  });

  it("keeps last-known live values partial instead of certifying them as current",async()=>{
    state.today={...live,freshness:"STALE",warning:"Parrot refresh failed"};
    const fact=await loadDailyFinancialFact("2026-09-14");
    expect(fact.revenue.barRevenue).toBe(0);
    expect(fact.sources.parrot).toMatchObject({status:"PARTIAL",basis:"LIVE_INTRADAY",message:"Parrot refresh failed"});
    expect(fact.completeness).toBe("PARTIAL");
  });

  it("invalidates retained facts created before the canonical Parrot basis was recorded",async()=>{
    state.retained={data:{sources:{parrot:{status:"LIVE",message:"legacy"}}}};
    await getDailyFinancialFact("2026-09-13");
    expect(state.canonical).toHaveBeenCalledWith(expect.objectContaining({force:true}));
  });

  it("reuses a retained fact after its closed-day basis has been established",async()=>{
    state.retained={data:{sources:{parrot:{status:"LIVE",message:"archive",basis:"CLOSED_DAY_ARCHIVE"}}}};
    await getDailyFinancialFact("2026-09-13");
    expect(state.canonical).toHaveBeenCalledWith(expect.objectContaining({force:false}));
  });
});
