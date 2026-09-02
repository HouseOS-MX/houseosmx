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
  expect(snapshot.alcohol.alcohol.sales).toBe(0);
 });

 it("estimates beer and alcohol gross profit only for direct unit-cost matches",()=>{
  const snapshot=normalizeParrotSnapshot({
   date:"2026-09-01",asOf:"2026-09-02T01:00:00.000Z",rateLimitRemaining:10,truncated:false,
   orders:[{uuid:"order-1",status:"FINISHED",createdAt:"2026-09-01T22:00:00Z",finishedAt:"2026-09-01T22:10:00Z",total:290,totalPrice:290,totalDiscounts:0,customersCount:2}],
   items:[
    {uuid:"beer-1",orderUuid:"order-1",itemStatus:"ACTIVE",itemName:"Modelo Especial",sku:"MODEL",quantity:2,total:140,createdAt:"2026-09-01T22:00:00Z",categoryName:"Cerveza"},
    {uuid:"cocktail-1",orderUuid:"order-1",itemStatus:"ACTIVE",itemName:"Mojito",sku:"MOJ",quantity:1,total:120,createdAt:"2026-09-01T22:01:00Z",categoryName:"Cocteles"},
    {uuid:"water-1",orderUuid:"order-1",itemStatus:"ACTIVE",itemName:"Water",sku:"WATER",quantity:1,total:30,createdAt:"2026-09-01T22:02:00Z",categoryName:"Agua"},
   ],
   supplies:[
    {uuid:"supply-modelo",name:"Modelo Especial",sku:"MODEL",priceWithTaxes:480,presentationToRecipeMultiplier:24,recipeUnit:"PIECE"},
    {uuid:"supply-rum",name:"Mojito Rum",sku:"RUM",lastPrice:420,presentationToRecipeMultiplier:750,recipeUnit:"ML"},
   ],
   costSource:{status:"CURRENT",asOf:"2026-09-01T18:00:00.000Z",message:"Parrot supply purchase costs loaded."},
  });
  expect(snapshot.alcohol.beer).toMatchObject({sales:140,units:2,matchedSales:140,matchedUnits:2,estimatedCost:40,estimatedGrossProfit:100,grossMarginPct:71.43,costCoveragePct:100});
  expect(snapshot.alcohol.alcohol).toMatchObject({sales:260,units:3,matchedSales:140,matchedUnits:2,estimatedCost:40,estimatedGrossProfit:100,grossMarginPct:71.43,costCoveragePct:53.85});
  expect(snapshot.alcohol.unmatchedItems).toEqual([{name:"Mojito",category:"Cocteles",quantity:1,revenue:120}]);
  expect(snapshot.alcohol.classifiedProducts).toBe(2);
  expect(snapshot.alcohol.matchedProducts).toBe(1);
 });
});
