export type CommercialPolicyStatus="DRAFT"|"PUBLISHED";
export type TargetState="ON_TARGET"|"AHEAD"|"BEHIND"|"NOT_CONFIGURED"|"UNAVAILABLE";
export type FinancialPaceModel="PRIOR_YEAR_MTD_SHAPE"|"EVEN";

export type PrivateRoomPricingRule={
  daysBefore:number;
  maxBookedPct:number;
  priceChangePct:number;
};

export type CommercialWave1Policy={
  schemaVersion:1;
  status:CommercialPolicyStatus;
  title:string;
  currency:string;
  updatedAt:string;
  updatedBy:string;
  financial:{
    /** Economic floor for accommodation/bed revenue. This is not a stretch target. */
    monthlyBedRevenueFloor:number|null;
    /** Strategic accommodation/bed-revenue growth ambition versus the same month last year. */
    bedRevenueYoYGrowthPct:number|null;
    /** How House OS determines where the month should be by today's date. */
    paceModel:FinancialPaceModel;
    /** Optional whole-property targets retained for broader financial control. */
    dailyRevenueTarget:number|null;
    weeklyRevenueTarget:number|null;
    monthlyRevenueTarget:number|null;
    adrYoYGrowthPct:number|null;
    revparYoYGrowthPct:number|null;
    revenueYoYGrowthPct:number|null;
    investmentPayback:{
      enabled:boolean;
      investmentAmount:number|null;
      repaidToDate:number|null;
      targetDate:string|null;
    };
  };
  demand:{
    enabled:boolean;
    lookaheadDays:number;
    pickupAlertUnits:number|null;
    pickupAlertPctPoints:number|null;
    highSeasonOccupancyPct:number|null;
    lowSeasonOccupancyPct:number|null;
    privateRoomPricingEnabled:boolean;
    privateRoomRules:PrivateRoomPricingRule[];
  };
};

export type TargetEvaluation={
  id:string;
  label:string;
  actual:number|null;
  target:number|null;
  variance:number|null;
  variancePct:number|null;
  state:TargetState;
  unit:"MONEY"|"PERCENT";
  note:string;
};

export type GrowthEvaluation={
  id:string;
  label:string;
  actual:number|null;
  priorYear:number|null;
  growthPct:number|null;
  targetGrowthPct:number|null;
  state:TargetState;
  note:string;
};

export type DemandSnapshotDay={date:string;bookedUnits:number;occupancyPct:number};
export type DemandSnapshot={observedDate:string;observedAt:string;days:DemandSnapshotDay[]};
export type PickupSignal={
  date:string;
  daysOut:number;
  bookedUnits:number;
  previousBookedUnits:number;
  pickupUnits:number;
  occupancyPct:number;
  previousOccupancyPct:number;
  pickupPctPoints:number;
  alert:boolean;
  reason:string;
};

export const defaultCommercialWave1Policy=(now=new Date().toISOString()):CommercialWave1Policy=>({
  schemaVersion:1,
  status:"DRAFT",
  title:"Apapacho Financial + Demand Targets",
  currency:"MXN",
  updatedAt:now,
  updatedBy:"OWNER",
  financial:{
    monthlyBedRevenueFloor:500000,
    bedRevenueYoYGrowthPct:10,
    paceModel:"PRIOR_YEAR_MTD_SHAPE",
    dailyRevenueTarget:null,
    weeklyRevenueTarget:null,
    monthlyRevenueTarget:null,
    adrYoYGrowthPct:10,
    revparYoYGrowthPct:10,
    revenueYoYGrowthPct:null,
    investmentPayback:{enabled:false,investmentAmount:null,repaidToDate:null,targetDate:null},
  },
  demand:{
    enabled:true,
    lookaheadDays:60,
    pickupAlertUnits:null,
    pickupAlertPctPoints:null,
    highSeasonOccupancyPct:null,
    lowSeasonOccupancyPct:null,
    privateRoomPricingEnabled:true,
    privateRoomRules:[
      {daysBefore:7,maxBookedPct:60,priceChangePct:-10},
      {daysBefore:3,maxBookedPct:75,priceChangePct:-10},
    ],
  },
});

/** Keep persisted Wave 1 documents backward compatible as the policy grows. */
export function normalizeCommercialWave1Policy(value:Partial<CommercialWave1Policy>|null|undefined):CommercialWave1Policy{
  const defaults=defaultCommercialWave1Policy();
  const financial=(value?.financial||{}) as Partial<CommercialWave1Policy["financial"]>;
  const demand=(value?.demand||{}) as Partial<CommercialWave1Policy["demand"]>;
  return{
    ...defaults,
    ...value,
    schemaVersion:1,
    financial:{
      ...defaults.financial,
      ...financial,
      monthlyBedRevenueFloor:financial.monthlyBedRevenueFloor===undefined?defaults.financial.monthlyBedRevenueFloor:financial.monthlyBedRevenueFloor,
      bedRevenueYoYGrowthPct:financial.bedRevenueYoYGrowthPct===undefined?defaults.financial.bedRevenueYoYGrowthPct:financial.bedRevenueYoYGrowthPct,
      paceModel:financial.paceModel||defaults.financial.paceModel,
      investmentPayback:{...defaults.financial.investmentPayback,...(financial.investmentPayback||{})},
    },
    demand:{...defaults.demand,...demand,privateRoomRules:Array.isArray(demand.privateRoomRules)?demand.privateRoomRules:defaults.demand.privateRoomRules},
  };
}

const pct=(actual:number,target:number)=>target===0?null:Math.round(((actual-target)/Math.abs(target))*10000)/100;
const round=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;

export function evaluateTarget(input:{id:string;label:string;actual:number|null;target:number|null;unit?:"MONEY"|"PERCENT";note?:string}):TargetEvaluation{
  const {id,label,actual,target}=input;
  if(target===null)return{id,label,actual,target,variance:null,variancePct:null,state:"NOT_CONFIGURED",unit:input.unit||"MONEY",note:input.note||"Target has not been published."};
  if(actual===null)return{id,label,actual,target,variance:null,variancePct:null,state:"UNAVAILABLE",unit:input.unit||"MONEY",note:input.note||"Source actual is unavailable."};
  const variance=round(actual-target),variancePct=pct(actual,target);
  return{id,label,actual,target,variance,variancePct,state:variance>0?"AHEAD":variance<0?"BEHIND":"ON_TARGET",unit:input.unit||"MONEY",note:input.note||"Actual compared with published target."};
}

export function evaluateGrowth(input:{id:string;label:string;actual:number|null;priorYear:number|null;targetGrowthPct:number|null;note?:string}):GrowthEvaluation{
  const {id,label,actual,priorYear,targetGrowthPct}=input;
  if(targetGrowthPct===null)return{id,label,actual,priorYear,growthPct:null,targetGrowthPct,state:"NOT_CONFIGURED",note:input.note||"YoY target has not been published."};
  if(actual===null||priorYear===null||priorYear===0)return{id,label,actual,priorYear,growthPct:null,targetGrowthPct,state:"UNAVAILABLE",note:input.note||"Current or prior-year source value is unavailable."};
  const growthPct=round((actual-priorYear)/Math.abs(priorYear)*100),delta=round(growthPct-targetGrowthPct);
  return{id,label,actual,priorYear,growthPct,targetGrowthPct,state:delta>0?"AHEAD":delta<0?"BEHIND":"ON_TARGET",note:input.note||"Year-over-year growth compared with published growth target."};
}

const parseDate=(value:string)=>Date.parse(`${value}T00:00:00Z`);
const daysBetween=(from:string,to:string)=>Math.round((parseDate(to)-parseDate(from))/86_400_000);

export function evaluatePickup(current:DemandSnapshot,previous:DemandSnapshot|null,policy:CommercialWave1Policy["demand"]):PickupSignal[]{
  if(!previous)return[];
  const old=new Map(previous.days.map(day=>[day.date,day]));
  return current.days.map(day=>{
    const prior=old.get(day.date);if(!prior)return null;
    const pickupUnits=day.bookedUnits-prior.bookedUnits,pickupPctPoints=round(day.occupancyPct-prior.occupancyPct),daysOut=daysBetween(current.observedDate,day.date);
    const unitHit=policy.pickupAlertUnits!==null&&pickupUnits>=policy.pickupAlertUnits;
    const pctHit=policy.pickupAlertPctPoints!==null&&pickupPctPoints>=policy.pickupAlertPctPoints;
    const alert=policy.enabled&&daysOut>=0&&daysOut<=policy.lookaheadDays&&(unitHit||pctHit);
    return{date:day.date,daysOut,bookedUnits:day.bookedUnits,previousBookedUnits:prior.bookedUnits,pickupUnits,occupancyPct:day.occupancyPct,previousOccupancyPct:prior.occupancyPct,pickupPctPoints,alert,reason:alert?`Pickup exceeded published demand threshold: +${pickupUnits} units / +${pickupPctPoints} occupancy points.`:"No published pickup threshold crossed."};
  }).filter((row):row is PickupSignal=>Boolean(row));
}

export function commercialPolicyErrors(policy:CommercialWave1Policy){
  const errors:string[]=[];
  const normalized=normalizeCommercialWave1Policy(policy);
  const nonNegative=[normalized.financial.monthlyBedRevenueFloor,normalized.financial.dailyRevenueTarget,normalized.financial.weeklyRevenueTarget,normalized.financial.monthlyRevenueTarget,normalized.financial.investmentPayback.investmentAmount,normalized.financial.investmentPayback.repaidToDate];
  if(nonNegative.some(value=>value!==null&&(!Number.isFinite(value)||value<0)))errors.push("Financial target amounts must be zero or greater.");
  for(const value of [normalized.financial.bedRevenueYoYGrowthPct,normalized.financial.adrYoYGrowthPct,normalized.financial.revparYoYGrowthPct,normalized.financial.revenueYoYGrowthPct])if(value!==null&&!Number.isFinite(value))errors.push("YoY growth targets must be numeric.");
  if(!["PRIOR_YEAR_MTD_SHAPE","EVEN"].includes(normalized.financial.paceModel))errors.push("Financial pace model is invalid.");
  if(!Number.isFinite(normalized.demand.lookaheadDays)||normalized.demand.lookaheadDays<1||normalized.demand.lookaheadDays>365)errors.push("Demand look-ahead must be 1–365 days.");
  for(const value of [normalized.demand.pickupAlertUnits,normalized.demand.pickupAlertPctPoints,normalized.demand.highSeasonOccupancyPct,normalized.demand.lowSeasonOccupancyPct])if(value!==null&&(!Number.isFinite(value)||value<0))errors.push("Demand thresholds must be zero or greater.");
  if(normalized.demand.highSeasonOccupancyPct!==null&&normalized.demand.highSeasonOccupancyPct>100)errors.push("High-season occupancy threshold cannot exceed 100%.");
  if(normalized.demand.lowSeasonOccupancyPct!==null&&normalized.demand.lowSeasonOccupancyPct>100)errors.push("Low-season occupancy threshold cannot exceed 100%.");
  for(const rule of normalized.demand.privateRoomRules){if(rule.daysBefore<0||rule.maxBookedPct<0||rule.maxBookedPct>100||!Number.isFinite(rule.priceChangePct))errors.push("Private-room pricing rules contain invalid values.");}
  return[...new Set(errors)];
}
