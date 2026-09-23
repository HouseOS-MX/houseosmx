import {describe,expect,it} from "vitest";
import {normalizeParrotSoldItems,parrotRetryDelayMs} from "../src/server/parrot-report-items";
import {beerNamesFromInventoryState,isBeerSoldItem,peakDrinkHour} from "../src/domain/bar-drink-mix";

const order=(uuid:string,status="FINISHED",patch:Record<string,unknown>={})=>({uuid,status,...patch});
const item=(orderUuid:string,itemName:string,quantity:number,total:number,patch:Record<string,unknown>={})=>({orderUuid,itemName,quantity,total,itemStatus:"ACTIVE",categoryName:"Bar",...patch});

describe("Parrot sold items report",()=>{
  it("returns every distinct sold item instead of a top-eight slice",()=>{
    const orders=[order("O-1")];
    const items=Array.from({length:12},(_,index)=>item("O-1",`Item ${index+1}`,index+1,(index+1)*50));
    const report=normalizeParrotSoldItems({date:"2026-09-01",asOf:"2026-09-02T00:00:00Z",orders,items,truncated:false,rateLimitRemaining:9});
    expect(report.items).toHaveLength(12);
    expect(report.summary.distinctItems).toBe(12);
    expect(report.summary.quantity).toBe(78);
    expect(report.items[0].name).toBe("Item 12");
  });

  it("only includes active item lines belonging to finished orders",()=>{
    const orders=[order("FIN"),order("CANCELLED","CANCELLED")];
    const items=[item("FIN","Victoria",2,120),item("CANCELLED","Corona",3,180),item("FIN","Refunded line",1,50,{itemStatus:"CANCELLED"})];
    const report=normalizeParrotSoldItems({date:"2026-09-01",asOf:"2026-09-02T00:00:00Z",orders,items,truncated:false,rateLimitRemaining:null});
    expect(report.items).toEqual([{name:"Victoria",category:"Bar",quantity:2,revenue:120}]);
  });

  it("derives order totals and sold-item detail from the same finished-order population",()=>{
    const orders=Array.from({length:84},(_,index)=>order(`O-${index+1}`,"FINISHED",{total:index===83?1630:100,totalPrice:index===0?130:index===83?1630:100,totalDiscounts:index===0?30:0}));
    const items=orders.map((row,index)=>item(row.uuid,"Bar item",index<64?2:1,index<64?120:60));
    const report=normalizeParrotSoldItems({date:"2026-09-22",asOf:"2026-09-23T12:00:00Z",orders,items,truncated:false,rateLimitRemaining:8});
    expect(report.financial).toEqual({netSales:9930,grossSales:9960,discounts:30,finishedOrders:84,itemsSold:148,averageOrder:118.21});
    expect(report.summary.quantity).toBe(148);
    expect(report.coverage.ordersFetched).toBe(84);
  });

  it("aggregates duplicate item names case-insensitively within the same category",()=>{
    const report=normalizeParrotSoldItems({date:"2026-09-01",asOf:"2026-09-02T00:00:00Z",orders:[order("O-1")],items:[item("O-1","Indio",2,100),item("O-1","indio",1,50)],truncated:false,rateLimitRemaining:null});
    expect(report.items).toHaveLength(1);
    expect(report.items[0]).toMatchObject({name:"Indio",quantity:3,revenue:150});
  });

  it("builds hourly Beer versus Everything else quantities from the same sold-item truth",()=>{
    const report=normalizeParrotSoldItems({
      date:"2026-09-01",asOf:"2026-09-02T00:00:00Z",orders:[order("O-1")],truncated:false,rateLimitRemaining:7,
      inventoryBeerNames:["Corona","Cuvana"],
      items:[
        item("O-1","Corona",3,180,{categoryName:"Beer-wine",createdAt:"2026-09-02T02:15:00Z"}),
        item("O-1","Margarita",2,220,{categoryName:"Apapacho Classics and Specials",createdAt:"2026-09-02T02:30:00Z"}),
        item("O-1","Cuvana",1,60,{categoryName:"Beer-wine",createdAt:"2026-09-02T03:05:00Z"}),
      ],
    });
    expect(report.hourlyMix).toEqual([{hour:"20:00",beer:3,other:2},{hour:"21:00",beer:1,other:0}]);
    expect(peakDrinkHour(report.hourlyMix)).toEqual({hour:"20:00",beer:3,other:2});
  });

  it("does not treat Parrot's mixed Beer-wine category as proof that an item is beer",()=>{
    expect(isBeerSoldItem("House red wine","Beer-wine",[])).toBe(false);
    expect(isBeerSoldItem("XX Lager","Beer-wine",[])).toBe(true);
  });

  it("uses live inventory category truth to recognize beer names",()=>{
    const names=beerNamesFromInventoryState({items:[{name:"Cuvana",category:"Cerveza"},{name:"Red wine",category:"Vino"}]});
    expect(names).toEqual(["Cuvana"]);
    expect(isBeerSoldItem("Cuvana","Beer-wine",names)).toBe(true);
  });

  it("honors Parrot's retry-after seconds with a safety buffer",()=>{
    expect(parrotRetryDelayMs("10",null)).toBe(10_500);
  });

  it("recovers the wait period from Parrot's Too Many Requests message",()=>{
    expect(parrotRetryDelayMs(null,"Too Many Requests: wait at least 10 seconds")).toBe(10_500);
  });

  it("uses a conservative default when Parrot omits retry timing",()=>{
    expect(parrotRetryDelayMs(null,"Too Many Requests")).toBe(10_500);
  });
});
