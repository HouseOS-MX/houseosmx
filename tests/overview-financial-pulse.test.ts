import {describe,expect,it} from "vitest";
import {evaluateBedRevenueYoYPace,evaluateDiscountReview,type OverviewSeriesPoint} from "@/domain/overview-financial-pulse";

const base={propertyId:"8335835769864192",period:"2026-09-07 → 2026-09-13",revenue:9000,salesBeforeDiscounts:10000,discounts:1000,finishedOrders:20,eligibleDays:7,requiredDays:7,sourceState:"LIVE" as const,truncated:false};

describe("Overview Bar discount review",()=>{
  it("does not alert at exactly ten percent and alerts strictly above",()=>{
    expect(evaluateDiscountReview(base)).toMatchObject({state:"CLEAR",ratePct:10});
    expect(evaluateDiscountReview({...base,revenue:8800,discounts:1200})).toMatchObject({state:"ALERT",ratePct:12});
  });

  it("preserves a last-known result when the same eligible snapshot becomes stale",()=>{
    expect(evaluateDiscountReview({...base,revenue:8800,discounts:1200,sourceState:"STALE"})).toMatchObject({state:"LAST_KNOWN_ALERT",ratePct:12});
    expect(evaluateDiscountReview({...base,sourceState:"STALE"})).toMatchObject({state:"LAST_KNOWN_CLEAR",ratePct:10});
  });

  it("withholds a rate for zero denominators, incomplete coverage, truncation, and unknown refund treatment",()=>{
    expect(evaluateDiscountReview({...base,revenue:0,salesBeforeDiscounts:0,discounts:0})).toMatchObject({state:"UNAVAILABLE",ratePct:null});
    expect(evaluateDiscountReview({...base,eligibleDays:6})).toMatchObject({state:"UNAVAILABLE",ratePct:null});
    expect(evaluateDiscountReview({...base,truncated:true})).toMatchObject({state:"UNAVAILABLE",ratePct:null});
    expect(evaluateDiscountReview({...base,revenue:-100,salesBeforeDiscounts:900,discounts:1000})).toMatchObject({state:"UNAVAILABLE",ratePct:null});
  });

  it("requires pre-discount sales to reconcile to the same net finished orders plus order discounts",()=>{
    const result=evaluateDiscountReview({...base,salesBeforeDiscounts:10100});
    expect(result).toMatchObject({state:"UNAVAILABLE",ratePct:null});
    expect(result.reason).toContain("do not reconcile");
  });

  it("uses one stable property, rule, and period identity across refreshes",()=>{
    const first=evaluateDiscountReview({...base,revenue:8800,discounts:1200});
    const second=evaluateDiscountReview({...base,revenue:9000,discounts:1000});
    expect(first.ruleKey).toBe(second.ruleKey);
  });
});

const point=(date:string,value:number|null,state:OverviewSeriesPoint["state"]="COMPLETE"):OverviewSeriesPoint=>({date,value,state});

describe("Overview Bed Revenue YoY pace",()=>{
  const input=(current:number,previous:number)=>({current:[point("2026-09-01",current)],previous:[point("2025-09-01",previous)],currentLabel:"2026-09-01 → 2026-09-01",previousLabel:"2025-09-01 → 2025-09-01"});
  it("uses the approved 100 and 90 percent boundaries",()=>{
    expect(evaluateBedRevenueYoYPace(input(100,100))).toMatchObject({state:"ON_PACE",percent:100,expected:100,variance:0});
    expect(evaluateBedRevenueYoYPace(input(90,100))).toMatchObject({state:"WATCH",percent:90});
    expect(evaluateBedRevenueYoYPace(input(99999,100000))).toMatchObject({state:"WATCH",percent:99.999});
    expect(evaluateBedRevenueYoYPace(input(89.99,100))).toMatchObject({state:"AT_RISK",percent:89.99});
  });
  it("requires every current and prior-year completed service date",()=>{
    expect(evaluateBedRevenueYoYPace({...input(100,100),current:[point("2026-09-01",null,"MISSING")]}).state).toBe("NOT_ESTABLISHED");
    expect(evaluateBedRevenueYoYPace({...input(100,100),previous:[point("2025-09-01",null,"UNAVAILABLE")]}).state).toBe("NOT_ESTABLISHED");
    expect(evaluateBedRevenueYoYPace({...input(100,100),previous:[]}).state).toBe("NOT_ESTABLISHED");
  });
  it("does not manufacture a first-day or zero-baseline comparison",()=>{
    expect(evaluateBedRevenueYoYPace({...input(100,100),current:[],previous:[]})).toMatchObject({state:"NOT_ESTABLISHED",percent:null});
    expect(evaluateBedRevenueYoYPace(input(0,0))).toMatchObject({state:"NOT_ESTABLISHED",percent:null});
  });
});
