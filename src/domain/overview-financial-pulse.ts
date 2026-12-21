import type {BarMonthlyPace,BarMonthlyPaceStatus} from "@/domain/bar-monthly-pace";
import type {MonthlyBarDiscounts} from '@/domain/bar-monthly-discounts';

export type OverviewSourceState="LIVE"|"COMPLETE"|"PARTIAL"|"INCOMPLETE"|"MISSING"|"STALE"|"UNAVAILABLE"|"RESTRICTED";
export type OverviewPaceState="ON_PACE"|"WATCH"|"AT_RISK"|"NOT_ESTABLISHED";

export type OverviewSeriesPoint={date:string;value:number|null;state:OverviewSourceState};
export type OverviewRevenuePeriod={
  barDate?:string;
  key:"TODAY"|"WEEK"|"MONTH";
  label:string;
  amount:number|null;
  currency:"MXN";
  state:OverviewSourceState;
  source:string;
  basis:string;
  coverage:{available:number;required:number;label:string};
  pace:{state:OverviewPaceState|BarMonthlyPaceStatus;percent:number|null;expected:number|null;variance:number|null;label:string};
  barMonthlyPace?:BarMonthlyPace;
  monthlyDiscounts?:MonthlyBarDiscounts;
  barWeeklyPace?:BarMonthlyPace;
  comparison:{value:number|null;label:string;fullMonthValue?:number|null;fullMonthLabel?:string};
  series:OverviewSeriesPoint[];
};

export type OverviewRevenueSection={confirmedAt?:string;available:boolean;reason?:string;periods:OverviewRevenuePeriod[]};
export type WeeklyRevenueComponent={
  state:OverviewPaceState;
  percent:number|null;
  currentRevenue:number|null;
  comparisonRevenue:number|null;
  currentDates:string[];
  comparisonDates:string[];
  source:string;
  basis:string;
  reason:string;
};
export type WeeklyRevenuePerformance={
  state:OverviewPaceState;
  reason:string;
  week:{monday:string;sunday:string;completedThrough:string|null;completedDays:number};
  bed:WeeklyRevenueComponent;
  bar:WeeklyRevenueComponent;
  provisional:{date:string;bedRevenue:number|null;bedState:OverviewSourceState;barRevenue:number|null;barState:OverviewSourceState};
};
export type DiscountReviewState="ALERT"|"CLEAR"|"LAST_KNOWN_ALERT"|"LAST_KNOWN_CLEAR"|"UNAVAILABLE";
export type DiscountReview={
  state:DiscountReviewState;
  period:string;
  salesBeforeDiscounts:number|null;
  discounts:number|null;
  ratePct:number|null;
  sourceState:string;
  coverage:string;
  reason:string;
  ruleKey:string;
};

export type OverviewFinancialPulse={
  ok:true;
  property:{id:string;name:string};
  asOf:string;
  bed:OverviewRevenueSection;
  bar:OverviewRevenueSection;
  weeklyRevenuePerformance:WeeklyRevenuePerformance;
  discountReview:DiscountReview|null;
};

const round=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;

export function unavailablePace(reason:string):OverviewRevenuePeriod["pace"]{
  return{state:"NOT_ESTABLISHED",percent:null,expected:null,variance:null,label:reason};
}

export function evaluateWeeklyRevenueComponent(input:{
  current:OverviewSeriesPoint[];
  comparison:OverviewSeriesPoint[];
  source:string;
  basis:string;
}):WeeklyRevenueComponent{
  const unavailable=(reason:string):WeeklyRevenueComponent=>({state:"NOT_ESTABLISHED",percent:null,currentRevenue:null,comparisonRevenue:null,currentDates:input.current.map(point=>point.date),comparisonDates:input.comparison.map(point=>point.date),source:input.source,basis:input.basis,reason});
  if(!input.current.length)return unavailable("No completed service days exist in the current ISO week.");
  if(input.current.length!==input.comparison.length)return unavailable("Equivalent comparison-date coverage is incomplete.");
  const eligible=(point:OverviewSeriesPoint)=>point.value!==null&&point.state==="COMPLETE";
  if(!input.current.every(eligible))return unavailable("One or more current completed service dates are missing or incomplete.");
  if(!input.comparison.every(eligible))return unavailable("One or more comparison service dates are missing or incomplete.");
  const currentRevenue=round(input.current.reduce((sum,point)=>sum+(point.value??0),0));
  const comparisonRevenue=round(input.comparison.reduce((sum,point)=>sum+(point.value??0),0));
  if(comparisonRevenue<=0)return unavailable("The comparable completed period is zero or invalid.");
  const rawPercent=currentRevenue/comparisonRevenue*100,percent=Math.round((rawPercent+Number.EPSILON)*1000)/1000;
  return{state:rawPercent>=100?"ON_PACE":rawPercent>=90?"WATCH":"AT_RISK",percent,currentRevenue,comparisonRevenue,currentDates:input.current.map(point=>point.date),comparisonDates:input.comparison.map(point=>point.date),source:input.source,basis:input.basis,reason:"Complete canonical coverage exists for both equivalent completed-day periods."};
}

export function combineWeeklyRevenueStates(bed:OverviewPaceState,bar:OverviewPaceState,completedDays:number):{state:OverviewPaceState;reason:string}{
  if(completedDays===0)return{state:"NOT_ESTABLISHED",reason:"No completed service days exist in the current ISO week; today remains provisional."};
  if(bed==="NOT_ESTABLISHED"||bar==="NOT_ESTABLISHED")return{state:"NOT_ESTABLISHED",reason:"At least one revenue component lacks complete canonical comparison coverage."};
  if(bed==="AT_RISK"||bar==="AT_RISK")return{state:"AT_RISK",reason:"At least one independently evaluated revenue component is AT RISK."};
  if(bed==="WATCH"||bar==="WATCH")return{state:"WATCH",reason:"At least one revenue component is WATCH and neither is AT RISK."};
  return{state:"ON_PACE",reason:"Bed and Bar revenue are both ON PACE for their approved comparison periods."};
}

export function evaluateBedRevenueYoYPace(input:{
  current:OverviewSeriesPoint[];
  previous:OverviewSeriesPoint[];
  currentLabel:string;
  previousLabel:string;
}):OverviewRevenuePeriod["pace"]{
  const unavailable=(reason:string)=>unavailablePace(`Pace not established · ${reason}`);
  if(!input.current.length)return unavailable("no completed service dates exist yet this month");
  if(input.current.length!==input.previous.length)return unavailable("equivalent prior-year date coverage is incomplete");
  const eligible=(point:OverviewSeriesPoint)=>point.value!==null&&point.state==="COMPLETE";
  if(!input.current.every(eligible))return unavailable("one or more current completed service dates are missing or unavailable");
  if(!input.previous.every(eligible))return unavailable("one or more prior-year completed service dates are missing or unavailable");
  const current=Math.round((input.current.reduce((sum,point)=>sum+(point.value??0),0)+Number.EPSILON)*100)/100;
  const previous=Math.round((input.previous.reduce((sum,point)=>sum+(point.value??0),0)+Number.EPSILON)*100)/100;
  if(previous<=0)return unavailable("the prior-year comparable period is zero or invalid");
  const rawPercent=current/previous*100,percent=Math.round((rawPercent+Number.EPSILON)*1000)/1000;
  return{
    state:rawPercent>=100?"ON_PACE":rawPercent>=90?"WATCH":"AT_RISK",
    percent,
    expected:previous,
    variance:Math.round((current-previous+Number.EPSILON)*100)/100,
    label:`${input.currentLabel} compared with ${input.previousLabel} · completed Cloudbeds service dates only`,
  };
}

export function evaluateDiscountReview(input:{
  propertyId:string;
  period:string;
  revenue:number|null;
  salesBeforeDiscounts:number|null;
  discounts:number|null;
  finishedOrders:number|null;
  eligibleDays:number;
  requiredDays:number;
  sourceState:"LIVE"|"STALE"|"PARTIAL"|"UNAVAILABLE";
  truncated:boolean;
}):DiscountReview{
  const ruleKey=`${input.propertyId}:BAR_DISCOUNT_GT_10:${input.period}`;
  const unavailable=(reason:string):DiscountReview=>({state:"UNAVAILABLE",period:input.period,salesBeforeDiscounts:input.salesBeforeDiscounts,discounts:input.discounts,ratePct:null,sourceState:input.sourceState,coverage:`${input.eligibleDays}/${input.requiredDays} elapsed days eligible`,reason,ruleKey});
  if(input.sourceState==="UNAVAILABLE")return unavailable("Parrot week-to-date source is unavailable.");
  if(input.sourceState==="PARTIAL"||input.eligibleDays!==input.requiredDays)return unavailable("Matching complete/live Parrot coverage is not established for every elapsed day.");
  if(input.truncated)return unavailable("Parrot coverage is truncated.");
  if(input.salesBeforeDiscounts===null||input.discounts===null||input.revenue===null||input.finishedOrders===null)return unavailable("Matching order-level sales and discount fields are unavailable.");
  if(input.salesBeforeDiscounts<=0)return unavailable("Sales before discounts must be positive before a rate can be calculated.");
  if(input.discounts<0||input.revenue<0)return unavailable("Negative refund or adjustment treatment is not established for this review rule.");
  if(Math.abs(input.salesBeforeDiscounts-(input.revenue+input.discounts))>.01)return unavailable("Parrot pre-discount sales do not reconcile to net finished-order sales plus order discounts.");
  const ratePct=round(input.discounts/input.salesBeforeDiscounts*100),above=ratePct>10,stale=input.sourceState==="STALE";
  return{state:stale?(above?"LAST_KNOWN_ALERT":"LAST_KNOWN_CLEAR"):(above?"ALERT":"CLEAR"),period:input.period,salesBeforeDiscounts:input.salesBeforeDiscounts,discounts:input.discounts,ratePct,sourceState:input.sourceState,coverage:`${input.eligibleDays}/${input.requiredDays} elapsed days eligible · ${input.finishedOrders} finished orders`,reason:above?"Discount value is strictly greater than 10% of matching sales before discounts. Review is required; this does not establish misconduct or lost revenue.":"Discount value is not strictly greater than 10% of matching sales before discounts.",ruleKey};
}
