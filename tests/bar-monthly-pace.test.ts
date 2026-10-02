import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {evaluateBarMonthlyPace} from "@/domain/bar-monthly-pace";
import type {OverviewSeriesPoint} from "@/domain/overview-financial-pulse";

const point=(date:string,value:number|null,state:OverviewSeriesPoint["state"]="COMPLETE"):OverviewSeriesPoint=>({date,value,state});
const evaluate=(value:number)=>evaluateBarMonthlyPace([point("2026-10-01",value),point("2026-10-02",40,"LIVE")],"2026-10-02");
describe("Bar completed-day monthly pace",()=>{
  it("counts accepted completed days only, even if today is labelled complete",()=>expect(evaluateBarMonthlyPace([point("2026-10-01",18500),point("2026-10-02",50000)],"2026-10-02")).toMatchObject({completedDays:1,completedRevenue:18500}));
  it("averages completed revenue over accepted completed dates",()=>expect(evaluateBarMonthlyPace([point("2026-10-01",18000),point("2026-10-02",19000)],"2026-10-03")).toMatchObject({completedRevenue:37000,completedDays:2,averagePerDay:18500}));
  it("reuses the fixed MX$17,000 operating target",()=>expect(evaluate(18500).targetPerDay).toBe(17000));
  it("reports 108.8% above target for MX$18,500/day",()=>{const r=evaluate(18500);expect(r.status).toBe("ABOVE_TARGET");expect(r.percent!.toFixed(1)).toBe("108.8")});
  it("reports 83.5% below target for MX$14,200/day",()=>{const r=evaluate(14200);expect(r.status).toBe("BELOW_TARGET");expect(r.percent!.toFixed(1)).toBe("83.5")});
  it("reports exact target without an approval band",()=>{expect(evaluate(17000)).toMatchObject({status:"ON_TARGET",percent:100});expect(evaluate(16999.99).status).toBe("BELOW_TARGET");expect(evaluate(17000.01).status).toBe("ABOVE_TARGET")});
  it("excludes missing completed dates, marks partial, and never fabricates zero",()=>expect(evaluateBarMonthlyPace([point("2026-10-01",18500),point("2026-10-02",null,"MISSING")],"2026-10-03")).toMatchObject({completedDays:1,missingCompletedDays:1,completedRevenue:18500,averagePerDay:18500,sourceState:"PARTIAL"}));
  it("does not accept stale, provisional, incomplete or nonfinite completed-day values",()=>{for(const state of ["STALE","PARTIAL","INCOMPLETE","LIVE"] as const)expect(evaluateBarMonthlyPace([point("2026-10-01",100,state)],"2026-10-02").averagePerDay).toBeNull();expect(evaluate(NaN).completedDays).toBe(0)});
  it("keeps an authoritative zero completed day in the denominator",()=>expect(evaluate(0)).toMatchObject({completedDays:1,completedRevenue:0,averagePerDay:0,percent:0,status:"BELOW_TARGET",sourceState:"COMPLETE"}));
  it("does not divide a first-day live sale by a completed day",()=>expect(evaluateBarMonthlyPace([point("2026-10-01",20000,"LIVE")],"2026-10-01")).toMatchObject({completedDays:0,completedRevenue:null,averagePerDay:null,percent:null,status:null}));
  it("resets at the calendar month boundary and excludes future dates",()=>expect(evaluateBarMonthlyPace([point("2026-09-30",50000),point("2026-10-01",10000,"LIVE"),point("2026-10-02",50000)],"2026-10-01").completedDays).toBe(0));
});

const mocks=vi.hoisted(()=>({archive:new Map<string,any>(),week:null as any,archiveError:false,reads:[] as string[][],refreshes:0}));
vi.mock("@/server/access-control",()=>({userHasPermissionResolved:async()=>true}));
vi.mock("@/server/canonical-data",()=>({readCanonicalDataMany:async()=>new Map()}));
vi.mock("@/server/cloudbeds-sync",()=>({getCanonicalCloudbedsReporting:vi.fn()}));
vi.mock("@/server/house-store",()=>({getSharedDocument:async()=>({state:mocks.week})}));
vi.mock("@/server/parrot-week-fast",()=>({getFastParrotWeekSnapshot:async()=>{mocks.refreshes++;if(!mocks.week)throw Error("Weekly source unavailable");return mocks.week}}));
vi.mock("@/server/parrot-history-read",()=>({getArchivedParrotDays:async(start:string,end:string)=>{mocks.reads.push([start,end]);if(mocks.archiveError)throw Error("Archive unavailable");return new Map([...mocks.archive].filter(([date])=>date>=start&&date<=end))}}));
import {getOverviewFinancialPulse} from "@/server/overview-financial-pulse";
const month=async(retainedOnly=false)=>(await getOverviewFinancialPulse({} as any,{section:"bar",retainedOnly})).bar.periods.find(p=>p.key==="MONTH")!;
describe("Canonical Bar MTD and monthly pace integration",()=>{
  beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime("2026-10-02T18:00:00Z");mocks.archive.clear();mocks.reads=[];mocks.archiveError=false;mocks.refreshes=0;mocks.archive.set("2026-10-01",{revenue:26430});mocks.archive.set("2026-09-30",{revenue:99999});mocks.week={ok:true,source:"parrot",schemaVersion:4,asOf:"2026-10-02T18:00:00Z",week:{monday:"2026-09-28",sunday:"2026-10-04"},days:[{date:"2026-10-02",status:"LIVE",sourceState:"LIVE",revenue:40,orders:1,previousRevenue:210}],summary:{revenue:40,grossSales:40,discounts:0,orders:1,elapsedDays:5,availableElapsedDays:5,samePointLastWeekRevenue:210},freshness:"LIVE",coverage:{truncated:false},paceModel:null}});
  afterEach(()=>vi.useRealTimers());
  it("sums current-month accepted archive plus today live, with today excluded from pace",async()=>{const r=await month();expect(r).toMatchObject({amount:26470,state:"LIVE",pace:{state:"ABOVE_TARGET"},barMonthlyPace:{completedDays:1,completedRevenue:26430,averagePerDay:26430,targetPerDay:17000,sourceState:"COMPLETE"}});expect(r.barMonthlyPace!.percent).toBeCloseTo(155.470588);expect(mocks.reads).toContainEqual(["2026-10-01","2026-10-01"])});
  it("keeps accepted live MTD and completed pace visible in retained view without refreshing Parrot",async()=>{const r=await month(true);expect(r).toMatchObject({amount:26470,state:"STALE",barMonthlyPace:{completedRevenue:26430,completedDays:1}});expect(mocks.refreshes).toBe(0);expect(mocks.reads).toEqual([["2026-10-01","2026-10-01"]])});
  it("never turns an unavailable archive into a zero completed day",async()=>{mocks.archiveError=true;expect(await month()).toMatchObject({amount:40,state:"PARTIAL",barMonthlyPace:{completedDays:0,completedRevenue:null,averagePerDay:null,sourceState:"PARTIAL"}});expect(await month(true)).toMatchObject({amount:40,state:"STALE"});mocks.week.days=[];expect(await month(true)).toMatchObject({amount:null,state:"UNAVAILABLE"})});
  it("keeps confirmed monthly facts when the weekly source is unavailable",async()=>{mocks.week=null;expect(await month()).toMatchObject({amount:26430,state:"PARTIAL",barMonthlyPace:{completedRevenue:26430,completedDays:1,status:"ABOVE_TARGET"}})});
  it("resets MTD in Mexico City rather than at UTC midnight",async()=>{vi.setSystemTime("2026-10-02T04:00:00Z");mocks.week.days=[{date:"2026-10-01",status:"LIVE",revenue:100,orders:1}];expect(await month()).toMatchObject({amount:100,barMonthlyPace:{completedDays:0,averagePerDay:null}})});
  it("preserves daily, weekly, comparison and discount source facts",async()=>{const r=await getOverviewFinancialPulse({} as any,{section:"bar"});expect(r.bar.periods.find(p=>p.key==="TODAY")).toMatchObject({amount:40,state:"LIVE",comparison:{value:210}});expect(r.bar.periods.find(p=>p.key==="WEEK")).toMatchObject({amount:40,comparison:{value:210}});expect(r.discountReview).toMatchObject({salesBeforeDiscounts:40,discounts:0,ratePct:0})});
});
