import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";

const state=vi.hoisted(()=>({docs:new Map<string,any>(),report:null as any,batches:[] as string[][]}));
vi.mock("@/server/access-control",()=>({userHasPermissionResolved:async(_:unknown,permission:string)=>["ROOM_REVENUE_VIEW","FINANCIAL_HISTORY","OWNER_FINANCIAL_PULSE"].includes(permission)}));
vi.mock("@/server/canonical-data",()=>({readCanonicalDataMany:async(domains:string[])=>{state.batches.push(domains);return new Map(domains.flatMap(domain=>state.docs.has(domain)?[[domain,state.docs.get(domain)]]:[]))}}));
vi.mock("@/server/cloudbeds-sync",()=>({getCanonicalCloudbedsReporting:async()=>{return{data:state.report,sync:{freshness:"LIVE",syncedAt:new Date().toISOString()}}}}));
vi.mock("@/server/parrot-week-fast",()=>({getFastParrotWeekSnapshot:vi.fn()}));
vi.mock("@/server/parrot-history-read",()=>({getArchivedParrotDays:vi.fn()}));
vi.mock("@/server/financial-history",()=>({ensureCompletedBedFinancialFacts:async(_:string[],retained:unknown)=>retained}));

import {getOverviewFinancialPulse} from "@/server/overview-financial-pulse";

const daily=(date:string,roomRevenue:number,status="LIVE")=>({data:{date,revenue:{roomRevenue},sources:{cloudbeds:{status}}}});
const reporting=(roomRevenue:number)=>({data:{status:"LIVE",monthToDate:{roomRevenue}}});
const shift=(date:string,days:number)=>{const [y,m,d]=date.split("-").map(Number);return new Date(Date.UTC(y,m-1,d+days,12)).toISOString().slice(0,10)};

describe("Overview Bed Revenue source and pace integration",()=>{
  beforeEach(()=>{
    vi.useFakeTimers();vi.setSystemTime(new Date("2026-09-14T18:00:00.000Z"));state.docs.clear();state.batches=[];
    state.report={status:"LIVE",today:{roomRevenue:30000},monthToDate:{roomRevenue:310718.64}};
    for(let day=1;day<=13;day++){
      const current=`2026-09-${String(day).padStart(2,"0")}`,previous=`2025-09-${String(day).padStart(2,"0")}`;
      state.docs.set(`financial-daily-${current}`,daily(current,20000));
      state.docs.set(`financial-daily-${previous}`,daily(previous,21000));
    }
    state.docs.set("reporting-2025-09-30",reporting(695285.51));
  });
  it("displays direct Cloudbeds MTD while pace excludes the current partial service date",async()=>{
    const result=await getOverviewFinancialPulse({} as any),month=result.bed.periods.find(period=>period.key==="MONTH")!;
    expect(month.amount).toBe(310718.64);
    expect(month.pace).toMatchObject({state:"WATCH",percent:95.238,expected:273000,variance:-13000});
    expect(month.basis).toContain("provisional 2026-09-14");
    expect(month.basis).toContain("2026-09-01 → 2026-09-13");
    expect(month.comparison).toMatchObject({value:273000,fullMonthValue:695285.51});
    expect(state.docs.has("financial-daily-2026-09-14")).toBe(false);
    expect(state.batches).toHaveLength(1);
    expect(new Set(state.batches[0]).size).toBe(state.batches[0].length);
    expect(state.batches[0].length).toBeLessThanOrEqual(63);
  });
  it("withholds pace when either comparable period has a missing date",async()=>{
    state.docs.delete("financial-daily-2025-09-08");
    const result=await getOverviewFinancialPulse({} as any),month=result.bed.periods.find(period=>period.key==="MONTH")!;
    expect(month.amount).toBe(310718.64);expect(month.pace).toMatchObject({state:"NOT_ESTABLISHED",percent:null});
  });
  it("keeps the first day of a month unclassified and handles the prior year deterministically",async()=>{
    vi.setSystemTime(new Date("2028-02-01T18:00:00.000Z"));state.report={status:"LIVE",today:{roomRevenue:100},monthToDate:{roomRevenue:100}};
    state.docs.set("reporting-2027-02-28",reporting(500000));
    const result=await getOverviewFinancialPulse({} as any),month=result.bed.periods.find(period=>period.key==="MONTH")!;
    expect(month.pace).toMatchObject({state:"NOT_ESTABLISHED",percent:null});
    expect(month.comparison.fullMonthValue).toBe(500000);
  });
  it("reads retained finance DFR without a provider refresh and marks it stale",async()=>{
    state.docs.set("finance-today",{data:{revenueReporting:{...state.report,date:"2026-09-14"}},sync:{syncedAt:"2026-09-14T17:00:00Z"}});
    const result=await getOverviewFinancialPulse({} as any,{section:"bed",retainedOnly:true});
    expect(result.bed.periods.find(p=>p.key==="MONTH")).toMatchObject({amount:310718.64,state:"STALE"});
    expect(result.bed.confirmedAt).toBe("2026-09-14T17:00:00Z");
  });
  it("does not substitute yesterday's finance for today's DFR",async()=>{
    state.docs.set("finance-today",{data:{revenueReporting:{...state.report,date:"2026-09-13"}},sync:{syncedAt:"2026-09-13T17:00:00Z"}});
    const result=await getOverviewFinancialPulse({} as any,{section:"bed",retainedOnly:true});
    expect(result.bed.periods).toEqual([]);expect(result.bed.reason).toContain("No confirmed");
  });
  afterEach(()=>vi.useRealTimers());
});
