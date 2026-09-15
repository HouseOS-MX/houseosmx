import {beforeEach,describe,expect,it,vi} from "vitest";
import {buildDailyFinancialFact,type ParrotFinancialBasis} from "@/domain/financial";
import {aggregateFinancialPeriod} from "@/domain/financial-period";
const s=vi.hoisted(()=>({canonical:vi.fn(),cloudbeds:vi.fn(),archive:vi.fn(),live:vi.fn()}));
vi.mock("@/server/canonical-data",()=>({readCanonicalData:async()=>null,getCanonicalData:s.canonical}));
vi.mock("@/server/cloudbeds-reporting-revenue",()=>({getCloudbedsRevenueReporting:s.cloudbeds}));
vi.mock("@/server/parrot-history-read",()=>({getArchivedParrotDays:s.archive}));
vi.mock("@/server/parrot-today-fast",()=>({getFastParrotTodaySnapshot:s.live}));
import {getDailyFinancialFact,loadDailyFinancialFact} from "@/server/financial-history";
const fact=(basis:Exclude<ParrotFinancialBasis,"UNAVAILABLE">)=>buildDailyFinancialFact({property:{id:"synthetic",name:"Synthetic"},date:"2026-09-10",asOf:"2026-09-11T06:00:00Z",currency:"MXN",cloudbeds:{status:"LIVE",message:"Synthetic DFR",roomRevenue:100,totalRevenue:100,itemsAndServicesRevenue:0,adjustments:0,occupancyPct:50,adr:50,revpar:25},parrot:{status:"LIVE",basis,message:"Synthetic Parrot",revenue:20,grossSales:20,discounts:0,orders:1,itemsSold:2,averageOrder:20}});
beforeEach(()=>vi.clearAllMocks());
describe("financial readers preserve stale evidence into aggregation",()=>{
 it("does not turn a stale intraday observation into LIVE/COMPLETE when sync metadata is dropped",async()=>{const original=fact("LIVE_INTRADAY");s.canonical.mockResolvedValue({data:original,sync:{freshness:"STALE"}});const r=await getDailyFinancialFact("2026-09-10");expect(r.data.revenue).toEqual(original.revenue);expect(r.data.asOf).toBe(original.asOf);expect(r.data.completeness).toBe("PARTIAL");expect(r.data.sources.cloudbeds.status).toBe("PARTIAL");expect(r.data.sources.parrot.status).toBe("PARTIAL");const period=aggregateFinancialPeriod([r.data],original.date,original.date);expect(period.completeness).toBe("PARTIAL");expect(period.sources.cloudbeds.status).toBe("PARTIAL");expect(original.completeness).toBe("COMPLETE");});
 it("preserves independent completed archive authority during a financial refresh failure",async()=>{const original=fact("CLOSED_DAY_ARCHIVE");s.canonical.mockResolvedValue({data:original,sync:{freshness:"STALE"}});const r=await getDailyFinancialFact("2026-09-10");expect(r.data.sources.parrot).toEqual(original.sources.parrot);expect(r.data.sources.cloudbeds.status).toBe("PARTIAL");expect(r.data.completeness).toBe("PARTIAL");});
 it("preserves successful refresh and confirmed zero",async()=>{const original=fact("LIVE_INTRADAY");original.revenue.barRevenue=0;s.canonical.mockResolvedValue({data:original,sync:{freshness:"LIVE"}});expect((await getDailyFinancialFact("2026-09-10")).data).toBe(original);});
 it.each(["2026-02-31","2026-13-01","2026-00-00"])("rejects impossible service date %s before any source request",async date=>{await expect(loadDailyFinancialFact(date)).rejects.toThrow("service date");await expect(getDailyFinancialFact(date)).rejects.toThrow("service date");expect(s.canonical).not.toHaveBeenCalled();expect(s.cloudbeds).not.toHaveBeenCalled();expect(s.archive).not.toHaveBeenCalled();expect(s.live).not.toHaveBeenCalled();});
});
