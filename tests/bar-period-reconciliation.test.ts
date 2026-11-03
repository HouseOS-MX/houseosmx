import {beforeEach,describe,expect,it,vi} from "vitest";

const state=vi.hoisted(()=>({reports:new Map<string,any>(),archive:new Map<string,any>()}));

vi.mock("@/server/parrot-report-items",()=>({
  getParrotSoldItemsReport:vi.fn(async(date:string)=>state.reports.get(date)),
}));
vi.mock("@/server/parrot",()=>({
  getParrotInventorySnapshot:vi.fn(async()=>({asOf:"2026-09-23T12:00:00.000Z",freshness:"LIVE",items:[]})),
}));
vi.mock("@/server/parrot-history-read",()=>({
  getArchivedParrotDays:vi.fn(async()=>state.archive),
}));

import {getBarPeriodItemsReport} from "@/server/bar-period";

const report=(date:string,financial:{netSales:number;grossSales:number;discounts:number;finishedOrders:number;itemsSold:number;averageOrder:number},quantity:number,revenue:number)=>({
  ok:true,schemaVersion:4,source:"parrot",date,asOf:"2026-09-23T12:00:00.000Z",freshness:"LIVE",sourceState:"PROVISIONAL",
  financial,summary:{distinctItems:1,quantity,lineRevenue:revenue},items:[{name:"Mezcal cocktail",category:"Cocktails",quantity,revenue}],hourlyMix:[{hour:"22:00",beer:0,other:quantity}],
  coverage:{ordersFetched:financial.finishedOrders,itemsFetched:quantity,truncated:false,rateLimitRemaining:8,itemsComplete:true,hourlyComplete:true},
});

describe("Bar selected-period population reconciliation",()=>{
  beforeEach(()=>{state.reports.clear();state.archive.clear()});

  it("uses one Sep 22 finished-order population for totals, items, hours and profitability",async()=>{
    state.reports.set("2026-09-22",report("2026-09-22",{netSales:9930,grossSales:9960,discounts:30,finishedOrders:84,itemsSold:148,averageOrder:118.21},148,6360));
    const result=await getBarPeriodItemsReport("2026-09-22","2026-09-22");
    expect(result.sourceState).toBe("PROVISIONAL");
    expect(result.financial).toEqual({netSales:9930,grossSales:9960,discounts:30,finishedOrders:84,itemsSold:148,averageOrder:118.21});
    expect(result.summary.quantity).toBe(result.financial.itemsSold);
    expect(result.hourlyMix.reduce((sum,row)=>sum+row.beer+row.other,0)).toBe(148);
    expect(result.economics.alcohol).toMatchObject({sales:6360,units:148});
    expect(result.daily).toEqual([{date:"2026-09-22",...result.financial}]);
  });

  it("aggregates multiple service dates without averaging daily order values",async()=>{
    state.reports.set("2026-09-21",report("2026-09-21",{netSales:100,grossSales:120,discounts:20,finishedOrders:2,itemsSold:3,averageOrder:50},3,80));
    state.reports.set("2026-09-22",report("2026-09-22",{netSales:300,grossSales:330,discounts:30,finishedOrders:3,itemsSold:5,averageOrder:100},5,240));
    const result=await getBarPeriodItemsReport("2026-09-21","2026-09-22");
    expect(result.financial).toEqual({netSales:400,grossSales:450,discounts:50,finishedOrders:5,itemsSold:8,averageOrder:80});
    expect(result.summary.quantity).toBe(8);
  });
  it("never inherits CLOSED from available order archives when item coverage is partial",async()=>{
    const partial=report("2026-09-22",{netSales:82845,grossSales:87870,discounts:5025,finishedOrders:540,itemsSold:691,averageOrder:153.42},691,56705);
    partial.sourceState="CLOSED";partial.coverage={...partial.coverage,truncated:true,itemsComplete:false,hourlyComplete:false};
    state.reports.set("2026-09-22",partial);state.archive.set("2026-09-22",{orders:540,itemsSold:1007});
    const result=await getBarPeriodItemsReport("2026-09-22","2026-09-22");
    expect(result.sourceState).toBe("INCOMPLETE");expect(result.coverage.hourlyComplete).toBe(false);
    expect(result.hourlyMix).toEqual([{hour:"22:00",beer:0,other:691}]);
    expect(result.hourlyMix.some(row=>row.hour==="23:00")).toBe(false);
  });
  it("fills proven empty hours only for complete closed-calendar-day detail",async()=>{
    const full=report("2026-09-22",{netSales:100,grossSales:100,discounts:0,finishedOrders:1,itemsSold:2,averageOrder:100},2,100);full.sourceState="CLOSED";
    state.reports.set("2026-09-22",full);
    const result=await getBarPeriodItemsReport("2026-09-22","2026-09-22");expect(result.hourlyMix).toHaveLength(24);expect(result.coverage.hourlyComplete).toBe(true);expect(result.hourlyMix[0]).toEqual({hour:"00:00",beer:0,other:0});
  });
});
