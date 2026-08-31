import {describe,expect,it} from "vitest";
import {APAPACHO_PARROT_SUPPLY_CENTER,normalizeParrotInventory,normalizeParrotSnapshot} from "@/server/parrot";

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

describe("Parrot inventory snapshot",()=>{
 it("surfaces negative stock and missing counts instead of treating them as controlled inventory",()=>{
  const common={supplyCenterUuid:APAPACHO_PARROT_SUPPLY_CENTER.uuid,supplyCenterName:APAPACHO_PARROT_SUPPLY_CENTER.name,supplierName:"Supplier",price:100,priceWithTaxes:116,recipeUnit:"MILLILITER",presentationUnit:"UNIT",presentationToRecipeMultiplier:750};
  const snapshot=normalizeParrotInventory({asOf:"2026-08-31T23:00:00.000Z",rateLimitRemaining:9,truncated:false,rows:[
   {...common,uuid:"negative",name:"Tequila",supplyId:"IN-1",currentCountPresentation:-2,currentCountRecipe:-1500,minCount:null,idealCount:null,lastCountDate:null},
   {...common,uuid:"positive",name:"Gin",supplyId:"IN-2",currentCountPresentation:3,currentCountRecipe:2250,minCount:2,idealCount:5,lastCountDate:"2026-08-31T18:00:00Z",lastPurchaseAt:"2026-08-30T18:00:00Z"},
   {...common,uuid:"other",name:"Ignore me",supplyCenterUuid:"other-center",currentCountPresentation:20,currentCountRecipe:15000,minCount:5,idealCount:10,lastCountDate:"2026-08-31T18:00:00Z"},
  ]});
  expect(snapshot.summary.supplies).toBe(2);
  expect(snapshot.summary.negativeStock).toBe(1);
  expect(snapshot.summary.counted).toBe(1);
  expect(snapshot.summary.neverCounted).toBe(1);
  expect(snapshot.summary.positiveInventoryValue).toBe(300);
  expect(snapshot.trust.status).toBe("BASELINE_REQUIRED");
  expect(snapshot.items.map(item=>[item.name,item.status])).toEqual([["Tequila","NEGATIVE"],["Gin","BELOW_IDEAL"]]);
 });
});
