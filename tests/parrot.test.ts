import {describe,expect,it} from "vitest";
import {normalizeParrotSnapshot} from "@/server/parrot";

describe("Parrot bar snapshot",()=>{
 it("uses finished orders as revenue truth and active items as item truth",()=>{
  const snapshot=normalizeParrotSnapshot({date:"2026-08-31",asOf:"2026-08-31T22:20:00.000Z",rateLimitRemaining:12,truncated:false,orders:[
   {uuid:"order-1",status:"FINISHED",createdAt:"2026-08-31T22:14:29Z",finishedAt:"2026-08-31T22:15:03Z",total:"65.00",totalPrice:"130.00",totalDiscounts:"65.00",customersCount:1},
   {uuid:"order-open",status:"OPEN",createdAt:"2026-08-31T22:16:00Z",total:"90.00",totalPrice:"90.00",totalDiscounts:"0.00",customersCount:1},
  ],items:[
   {uuid:"item-1",orderUuid:"order-1",itemStatus:"ACTIVE",itemName:"Margarita",quantity:1,total:65,createdAt:"2026-08-31T22:14:29Z",categoryName:"Classics"},
   {uuid:"item-open",orderUuid:"order-open",itemStatus:"ACTIVE",itemName:"Beer",quantity:2,total:90,createdAt:"2026-08-31T22:16:00Z",categoryName:"Beer"},
  ]});
  expect(snapshot.summary).toEqual({revenue:65,grossSales:130,discounts:65,finishedOrders:1,customers:1,itemsSold:1,averageOrder:65});
  expect(snapshot.topItems).toEqual([{name:"Margarita",quantity:1,revenue:65,category:"Classics"}]);
  expect(snapshot.hourly).toEqual([{hour:"16:00",revenue:65,orders:1,items:1}]);
  expect(snapshot.coverage).toEqual({ordersFetched:2,itemsFetched:2,truncated:false,rateLimitRemaining:12});
 });
});
