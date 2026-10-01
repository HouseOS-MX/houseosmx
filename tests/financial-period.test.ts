import {describe,expect,it} from "vitest";
import {aggregateFinancialPeriod,financialPeriodTargetRows} from "@/domain/financial-period";
import type {DailyFinancialFact} from "@/domain/financial";
import {defaultFinancialTargetConfig} from "@/domain/financial-targets";

function fact(input:{date:string;roomRevenue:number;barRevenue:number;occupied:number;available:number;gross?:number;orders?:number}):DailyFinancialFact{
 const adr=input.occupied?input.roomRevenue/input.occupied:0,revpar=input.available?input.roomRevenue/input.available:0,occupancy=input.available?input.occupied/input.available*100:0,orders=input.orders??10;
 return{schemaVersion:1,property:{id:"p",name:"Apapacho"},date:input.date,asOf:"2026-09-02T00:00:00Z",currency:"MXN",completeness:"COMPLETE",revenue:{roomRevenue:input.roomRevenue,barRevenue:input.barRevenue,houseRevenue:input.roomRevenue+input.barRevenue,roomSharePct:null,barSharePct:null,cloudbedsReportedTotalRevenue:null,cloudbedsItemsAndServicesRevenue:null,cloudbedsAdjustments:null,combinationRule:"test"},rooms:{occupancyPct:occupancy,adr,revpar,soldRoomNights:input.occupied,availableRoomNights:input.available},bar:{grossSales:input.gross??input.barRevenue,discounts:0,orders,itemsSold:orders,averageOrder:orders?input.barRevenue/orders:0},costs:{cogs:null,cogsPct:null,grossMargin:null,grossMarginPct:null,status:"DEFERRED",reason:"test"},sources:{cloudbeds:{status:"LIVE",message:"test"},parrot:{status:"LIVE",message:"test",basis:"CLOSED_DAY_ARCHIVE"}}};
}

describe("financial period aggregation",()=>{
 it("never reconstructs missing historical counts from rounded rates or median capacity",()=>{
  const first=fact({date:"2026-09-01",roomRevenue:1000,barRevenue:200,occupied:2,available:10}),second=fact({date:"2026-09-02",roomRevenue:9000,barRevenue:400,occupied:10,available:10});
  delete first.rooms.soldRoomNights;delete first.rooms.availableRoomNights;delete second.rooms.soldRoomNights;delete second.rooms.availableRoomNights;
  const single=aggregateFinancialPeriod([first],first.date,first.date),period=aggregateFinancialPeriod([first,second],first.date,second.date);
  expect(single.rooms.adr).toBe(500);expect(single.rooms.occupiedRoomNights).toBeNull();
  expect(period.rooms).toMatchObject({adr:null,revpar:null,occupancyPct:null,occupiedRoomNights:null,availableRoomNights:null,denominatorCoverageDays:0});
  expect(period.revenue).toMatchObject({roomRevenue:10000,barRevenue:600,houseRevenue:10600});expect(period.completeness).toBe("COMPLETE");expect(period.accommodation?.coverage.revenueComplete).toBe(false);
 });
 it("weights ADR and RevPAR by room-night denominators instead of averaging daily rates",()=>{
  const result=aggregateFinancialPeriod([
   fact({date:"2026-09-01",roomRevenue:1000,barRevenue:200,occupied:2,available:10}),
   fact({date:"2026-09-02",roomRevenue:9000,barRevenue:400,occupied:10,available:10}),
  ],"2026-09-01","2026-09-02");
  expect(result.revenue.roomRevenue).toBe(10000);
  expect(result.rooms.occupiedRoomNights).toBe(12);
  expect(result.rooms.availableRoomNights).toBe(20);
  expect(result.rooms.adr).toBe(833.33);
  expect(result.rooms.revpar).toBe(500);
  expect(result.rooms.occupancyPct).toBe(60);
  expect(result.rooms.adr).not.toBe(700);
 });

 it("recalculates average order from total net sales and total orders",()=>{
  const result=aggregateFinancialPeriod([
   fact({date:"2026-09-01",roomRevenue:1000,barRevenue:100,occupied:2,available:10,orders:1}),
   fact({date:"2026-09-02",roomRevenue:1000,barRevenue:900,occupied:2,available:10,orders:9}),
  ],"2026-09-01","2026-09-02");
  expect(result.bar.averageOrder).toBe(100);
 });

 it("uses a management daily target across a custom period before falling back to LY uplift",()=>{
  const actual=aggregateFinancialPeriod([fact({date:"2026-09-01",roomRevenue:1000,barRevenue:100,occupied:2,available:10}),fact({date:"2026-09-02",roomRevenue:1000,barRevenue:100,occupied:2,available:10})],"2026-09-01","2026-09-02");
  const ly=aggregateFinancialPeriod([fact({date:"2025-09-01",roomRevenue:800,barRevenue:100,occupied:2,available:10}),fact({date:"2025-09-02",roomRevenue:800,barRevenue:100,occupied:2,available:10})],"2025-09-01","2025-09-02");
  const rows=financialPeriodTargetRows(actual,ly,{...defaultFinancialTargetConfig,dailyHouseRevenueTarget:1500});
  expect(rows.find(row=>row.key==="houseRevenue")?.target).toBe(3000);
  expect(rows.find(row=>row.key==="houseRevenue")?.targetRule).toContain("2 days");
 });
});
