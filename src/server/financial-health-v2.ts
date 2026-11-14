import {commercialPolicyErrors,normalizeCommercialWave1Policy,type CommercialWave1Policy,type TargetState} from "@/domain/commercial-wave1";
import {getCanonicalCloudbedsReporting} from "@/server/cloudbeds-sync";
import {buildCommercialWave1ReadModel,getCommercialWave1Policy,getCommercialWave1ReadModel,saveCommercialWave1Policy} from "@/server/commercial-wave1";
import {getSavedRevenueInputs} from './revenue-saved-inputs';
import {getRevenueStrategyReadModel} from './revenue-strategy';

const DAY_MS=86_400_000;
const round=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));
const localDate=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const parse=(date:string)=>Date.parse(`${date}T00:00:00Z`);
const shiftDate=(date:string,days:number)=>new Date(parse(date)+days*DAY_MS).toISOString().slice(0,10);
const monthEnd=(date:string)=>{const [year,month]=date.split("-").map(Number);return new Date(Date.UTC(year,month,0)).toISOString().slice(0,10);};
const daysInMonth=(date:string)=>Number(monthEnd(date).slice(8,10));
const dayOfMonth=(date:string)=>Number(date.slice(8,10));
const monthName=(date:string)=>new Intl.DateTimeFormat("en-US",{timeZone:"UTC",month:"long",year:"numeric"}).format(new Date(`${date.slice(0,7)}-01T00:00:00Z`));
const priorYearEquivalent=(date:string)=>{const [year,month,day]=date.split("-").map(Number);const maxDay=new Date(Date.UTC(year-1,month,0)).getUTCDate();return new Date(Date.UTC(year-1,month-1,Math.min(day,maxDay))).toISOString().slice(0,10);};
const state=(actual:number|null,target:number|null):TargetState=>actual===null||target===null?"UNAVAILABLE":actual>target?"AHEAD":actual<target?"BEHIND":"ON_TARGET";

export type RecoveryDay={
  date:string;
  bookedUnits:number;
  occupancyPct:number|null;
  estimatedBookedRevenue:number|null;
  requiredAverageRevenue:number|null;
  recoveryStrength:"STRONG"|"HELPFUL"|"LIGHT"|"UNAVAILABLE";
};

export type BedFinancialHealth={
  period:string;
  currency:string;
  floor:number|null;
  priorYearFullMonth:number|null;
  growthPct:number|null;
  growthTarget:number|null;
  governingTarget:number|null;
  governingReason:"FLOOR"|"GROWTH"|"BOTH"|"NOT_CONFIGURED";
  actualMTD:number|null;
  priorYearMTD:number|null;
  historicalProgressPct:number|null;
  paceModel:"PRIOR_YEAR_MTD_SHAPE"|"EVEN";
  expectedByToday:number|null;
  paceVariance:number|null;
  paceVariancePct:number|null;
  paceState:TargetState;
  remainingToFloor:number|null;
  remainingToTarget:number|null;
  daysRemainingIncludingToday:number;
  requiredPerRemainingDay:number|null;
  referenceAdr:number|null;
  paceForecast:number|null;
  next14BookedRevenueEstimate:number|null;
  expectedFutureRevenueAtPace:number|null;
  actionableGapAtForecast:number|null;
  floorGapAtForecast:number|null;
  forecastState:TargetState;
  assessment:"FLOOR_SAFE_GROWTH_ON_TRACK"|"FLOOR_SAFE_GROWTH_AT_RISK"|"ECONOMIC_FLOOR_AT_RISK"|"TARGET_ON_TRACK"|"TARGET_AT_RISK"|"NOT_CONFIGURED"|"UNAVAILABLE";
  assessmentLabel:string;
  recoveryDays:RecoveryDay[];
  forecastMethod:string;
  historicalMethod:string;
  diamoStatus:"NOT_CONNECTED";
};

export type FinancialHealthV2ReadModel={
  ok:true;
  asOf:string;
  date:string;
  policy:CommercialWave1Policy;
  policyRevision:number;
  policyActive:boolean;
  policyErrors:string[];
  bedHealth:BedFinancialHealth;
  financial:Awaited<ReturnType<typeof getCommercialWave1ReadModel>>["financial"];
  demand:Awaited<ReturnType<typeof getCommercialWave1ReadModel>>["demand"];
  source:{actuals:string;history:string;forecast:string;demand:string;diamo:string;mutationBoundary:string};
  freshness:{state:'CURRENT'|'LAST_CONFIRMED';confirmedAt:string;ageMs:number};
};

function governingTarget(floor:number|null,growthTarget:number|null){
  if(floor===null&&growthTarget===null)return{value:null,reason:"NOT_CONFIGURED" as const};
  if(floor!==null&&growthTarget!==null){if(Math.abs(floor-growthTarget)<.01)return{value:floor,reason:"BOTH" as const};return floor>growthTarget?{value:floor,reason:"FLOOR" as const}:{value:growthTarget,reason:"GROWTH" as const};}
  return floor!==null?{value:floor,reason:"FLOOR" as const}:{value:growthTarget,reason:"GROWTH" as const};
}

function assessment(input:{floor:number|null;target:number|null;forecast:number|null;reason:BedFinancialHealth["governingReason"]}){
  const {floor,target,forecast,reason}=input;
  if(target===null&&floor===null)return{code:"NOT_CONFIGURED" as const,label:"TARGET NOT CONFIGURED"};
  if(forecast===null)return{code:"UNAVAILABLE" as const,label:"FORECAST UNAVAILABLE"};
  if(floor!==null&&forecast<floor)return{code:"ECONOMIC_FLOOR_AT_RISK" as const,label:"ECONOMIC FLOOR AT RISK"};
  if(reason==="GROWTH"&&target!==null&&forecast<target)return{code:"FLOOR_SAFE_GROWTH_AT_RISK" as const,label:"FLOOR SAFE · GROWTH TARGET AT RISK"};
  if(reason==="GROWTH"&&target!==null&&forecast>=target)return{code:"FLOOR_SAFE_GROWTH_ON_TRACK" as const,label:"FLOOR SAFE · GROWTH TARGET ON TRACK"};
  if(target!==null&&forecast>=target)return{code:"TARGET_ON_TRACK" as const,label:reason==="FLOOR"?"ECONOMIC FLOOR ON TRACK":"TARGET ON TRACK"};
  return{code:"TARGET_AT_RISK" as const,label:"TARGET AT RISK"};
}

function recoveryStrength(estimated:number|null,required:number|null):RecoveryDay["recoveryStrength"]{
  if(estimated===null||required===null||required<=0)return"UNAVAILABLE";
  if(estimated>=required*1.25)return"STRONG";
  if(estimated>=required*.85)return"HELPFUL";
  return"LIGHT";
}

export async function getFinancialHealthV2ReadModel():Promise<FinancialHealthV2ReadModel>{
  const [source,current]=await Promise.all([getSavedRevenueInputs(),getCommercialWave1Policy()]);
  const revenue=await getRevenueStrategyReadModel(source);
  const {asOf,date,management,priorComparableResult,priorFullResult}=source,{policy:rawPolicy,revision}=current,base=buildCommercialWave1ReadModel({...source,revenue},current);
  const priorDate=priorYearEquivalent(date),priorEnd=monthEnd(priorDate);
  const policy=normalizeCommercialWave1Policy(rawPolicy),policyErrors=commercialPolicyErrors(policy),policyActive=policy.status==="PUBLISHED"&&!policyErrors.length;
  const priorComparable=priorComparableResult?.data.monthToDate||null,priorFull=priorFullResult?.data.monthToDate||null;
  const floor=policy.financial.monthlyBedRevenueFloor??null,growthPct=policy.financial.bedRevenueYoYGrowthPct??null;
  const priorYearFullMonth=priorFull?.roomRevenue??null,priorYearMTD=priorComparable?.roomRevenue??null;
  const growthTarget=priorYearFullMonth!==null&&growthPct!==null?round(priorYearFullMonth*(1+growthPct/100)):null;
  const governing=governingTarget(floor,growthTarget),target=governing.value;
  const actualMTD=management.monthToDate.roomRevenue,calendarProgress=dayOfMonth(date)/daysInMonth(date);
  const historicalProgressPct=policy.financial.paceModel==="PRIOR_YEAR_MTD_SHAPE"&&priorYearFullMonth!==null&&priorYearFullMonth>0&&priorYearMTD!==null?round(clamp(priorYearMTD/priorYearFullMonth*100,0,100)):round(calendarProgress*100);
  const progressFraction=historicalProgressPct===null?null:historicalProgressPct/100;
  const expectedByToday=target!==null&&progressFraction!==null?round(target*progressFraction):null;
  const paceVariance=actualMTD!==null&&expectedByToday!==null?round(actualMTD-expectedByToday):null;
  const paceVariancePct=paceVariance!==null&&expectedByToday!==null&&expectedByToday!==0?round(paceVariance/Math.abs(expectedByToday)*100):null;
  const daysRemainingIncludingToday=Math.max(1,daysInMonth(date)-dayOfMonth(date)+1);
  const remainingToFloor=floor!==null&&actualMTD!==null?round(Math.max(0,floor-actualMTD)):null;
  const remainingToTarget=target!==null&&actualMTD!==null?round(Math.max(0,target-actualMTD)):null;
  const requiredPerRemainingDay=remainingToTarget!==null?round(remainingToTarget/daysRemainingIncludingToday):null;
  const referenceAdr=management.monthToDate.adr??management.today.adr??priorFull?.adr??null;
  const paceForecast=actualMTD!==null&&progressFraction!==null&&progressFraction>0?round(actualMTD/progressFraction):null;
  const futureThisMonth=management.forward14.filter(day=>day.date<=monthEnd(date));
  const next14BookedRevenueEstimate=referenceAdr!==null&&futureThisMonth.some(day=>day.bookedUnits!==null)?round(futureThisMonth.reduce((sum,day)=>sum+(day.bookedUnits??0)*referenceAdr,0)):null;
  const expectedFutureRevenueAtPace=paceForecast!==null&&actualMTD!==null?round(Math.max(0,paceForecast-actualMTD)):null;
  const actionableGapAtForecast=target!==null&&paceForecast!==null?round(Math.max(0,target-paceForecast)):null;
  const floorGapAtForecast=floor!==null&&paceForecast!==null?round(Math.max(0,floor-paceForecast)):null;
  const forecastState=state(paceForecast,target);
  const assessed=assessment({floor,target,forecast:paceForecast,reason:governing.reason});
  const recoveryDays:RecoveryDay[]=futureThisMonth.map(day=>{const estimated=referenceAdr!==null&&day.bookedUnits!==null?round(day.bookedUnits*referenceAdr):null;return{date:day.date,bookedUnits:day.bookedUnits??0,occupancyPct:day.occupancyPct,estimatedBookedRevenue:estimated,requiredAverageRevenue:requiredPerRemainingDay,recoveryStrength:recoveryStrength(estimated,requiredPerRemainingDay)}}).sort((a,b)=>(b.estimatedBookedRevenue??-1)-(a.estimatedBookedRevenue??-1));
  const bedHealth:BedFinancialHealth={period:monthName(date),currency:management.currency,floor,priorYearFullMonth,growthPct,growthTarget,governingTarget:target,governingReason:governing.reason,actualMTD,priorYearMTD,historicalProgressPct,paceModel:policy.financial.paceModel,expectedByToday,paceVariance,paceVariancePct,paceState:state(actualMTD,expectedByToday),remainingToFloor,remainingToTarget,daysRemainingIncludingToday,requiredPerRemainingDay,referenceAdr,paceForecast,next14BookedRevenueEstimate,expectedFutureRevenueAtPace,actionableGapAtForecast,floorGapAtForecast,forecastState,assessment:assessed.code,assessmentLabel:assessed.label,recoveryDays,forecastMethod:"Current MTD bed revenue extrapolated through the historical same-month revenue curve. Near-term booked revenue is shown separately using booked units × current/reference ADR; it is not treated as exact reservation revenue.",historicalMethod:policy.financial.paceModel==="PRIOR_YEAR_MTD_SHAPE"?`Cloudbeds same month last year: ${priorDate} MTD share of the completed ${priorEnd} month.`:"Even calendar-day pace.",diamoStatus:"NOT_CONNECTED"};
  return{ok:true,asOf,date,freshness:{state:source.freshness,confirmedAt:source.asOf,ageMs:source.ageMs},policy,policyRevision:revision,policyActive,policyErrors,bedHealth,financial:base.financial,demand:base.demand,source:{actuals:"Cloudbeds Daily Financial · room revenue",history:"Cloudbeds same-month prior-year Daily Financial",forecast:"House OS historical-pace forecast + next-14 booked-unit revenue proxy",demand:"Cloudbeds forward demand + House OS Revenue Strategy",diamo:"Not connected · reserved as future forecast/pricing enrichment",mutationBoundary:"RECOMMEND ONLY · no automatic rate, reservation or inventory mutation"}};
}

export async function saveFinancialHealthV2Policy(policy:CommercialWave1Policy,expectedRevision:number,updatedBy:string){
  return saveCommercialWave1Policy(normalizeCommercialWave1Policy(policy),expectedRevision,updatedBy);
}
