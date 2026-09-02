import {describe,expect,it} from "vitest";
import {normalizeParrotSoldItems,parrotRetryDelayMs} from "../src/server/parrot-report-items";

const order=(uuid:string,status="FINISHED")=>({uuid,status});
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

  it("aggregates duplicate item names case-insensitively within the same category",()=>{
    const report=normalizeParrotSoldItems({date:"2026-09-01",asOf:"2026-09-02T00:00:00Z",orders:[order("O-1")],items:[item("O-1","Indio",2,100),item("O-1","indio",1,50)],truncated:false,rateLimitRemaining:null});
    expect(report.items).toHaveLength(1);
    expect(report.items[0]).toMatchObject({name:"Indio",quantity:3,revenue:150});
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
