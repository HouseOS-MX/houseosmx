import type {DailyFinancialFact} from "@/domain/financial";

export type FinancialTargetConfig={
  schemaVersion:1;
  adrUpliftPct:number;
  revparUpliftPct:number;
  occupancyUpliftPts:number;
  roomRevenueUpliftPct:number;
  houseRevenueUpliftPct:number;
  dailyHouseRevenueTarget:number|null;
  weeklyHouseRevenueTarget:number|null;
  monthlyHouseRevenueTarget:number|null;
  investmentToRecover:number|null;
  investmentRecoveryMonths:number|null;
};

export const defaultFinancialTargetConfig:FinancialTargetConfig={
  schemaVersion:1,
  adrUpliftPct:10,
  revparUpliftPct:10,
  occupancyUpliftPts:0,
  roomRevenueUpliftPct:0,
  houseRevenueUpliftPct:0,
  dailyHouseRevenueTarget:null,
  weeklyHouseRevenueTarget:null,
  monthlyHouseRevenueTarget:null,
  investmentToRecover:null,
  investmentRecoveryMonths:null,
};

const finite=(value:unknown,fallback:number)=>typeof value==="number"&&Number.isFinite(value)?value:fallback;
const nullablePositive=(value:unknown)=>typeof value==="number"&&Number.isFinite(value)&&value>0?value:null;
export function normalizeFinancialTargetConfig(value:unknown):FinancialTargetConfig{
  const row=value&&typeof value==="object"&&!Array.isArray(value)?value as Partial<FinancialTargetConfig>:{};
  return{
    schemaVersion:1,
    adrUpliftPct:finite(row.adrUpliftPct,10),
    revparUpliftPct:finite(row.revparUpliftPct,10),
    occupancyUpliftPts:finite(row.occupancyUpliftPts,0),
    roomRevenueUpliftPct:finite(row.roomRevenueUpliftPct,0),
    houseRevenueUpliftPct:finite(row.houseRevenueUpliftPct,0),
    dailyHouseRevenueTarget:nullablePositive(row.dailyHouseRevenueTarget),
    weeklyHouseRevenueTarget:nullablePositive(row.weeklyHouseRevenueTarget),
    monthlyHouseRevenueTarget:nullablePositive(row.monthlyHouseRevenueTarget),
    investmentToRecover:nullablePositive(row.investmentToRecover),
    investmentRecoveryMonths:nullablePositive(row.investmentRecoveryMonths),
  };
}
export function previousYearDate(date:string){
  const [year,month,day]=date.split("-").map(Number);if(!year||!month||!day)return date;
  const candidate=new Date(Date.UTC(year-1,month-1,day,12));
  if(candidate.getUTCMonth()!==month-1)return `${year-1}-02-28`;
  return candidate.toISOString().slice(0,10);
}
export const percentChange=(actual:number|null|undefined,baseline:number|null|undefined)=>actual==null||baseline==null||baseline===0?null:Math.round(((actual-baseline)/Math.abs(baseline)*100+Number.EPSILON)*100)/100;
export const upliftTarget=(baseline:number|null|undefined,upliftPct:number)=>baseline==null?null:Math.round((baseline*(1+upliftPct/100)+Number.EPSILON)*100)/100;
export const pointTarget=(baseline:number|null|undefined,points:number)=>baseline==null?null:Math.round((baseline+points+Number.EPSILON)*100)/100;
export const daysInMonth=(date:string)=>{const [y,m]=date.split("-").map(Number);return y&&m?new Date(Date.UTC(y,m,0)).getUTCDate():30};
export function targetPace(config:FinancialTargetConfig,date:string){
  const days=daysInMonth(date),monthly=config.monthlyHouseRevenueTarget;
  return{
    daily:config.dailyHouseRevenueTarget??(monthly?Math.round(monthly/days*100)/100:null),
    weekly:config.weeklyHouseRevenueTarget??(monthly?Math.round(monthly*7/days*100)/100:null),
    monthly,
    dailyDerived:config.dailyHouseRevenueTarget==null&&monthly!==null,
    weeklyDerived:config.weeklyHouseRevenueTarget==null&&monthly!==null,
    investmentMonthlyContribution:config.investmentToRecover&&config.investmentRecoveryMonths?Math.round(config.investmentToRecover/config.investmentRecoveryMonths*100)/100:null,
  };
}
export function financialTargetRows(actual:DailyFinancialFact,lastYear:DailyFinancialFact,config:FinancialTargetConfig){
  return[
    {key:"adr",label:"ADR",actual:actual.rooms.adr,lastYear:lastYear.rooms.adr,changePct:percentChange(actual.rooms.adr,lastYear.rooms.adr),target:upliftTarget(lastYear.rooms.adr,config.adrUpliftPct),targetRule:`LY +${config.adrUpliftPct}%`,kind:"money" as const},
    {key:"revpar",label:"RevPAR",actual:actual.rooms.revpar,lastYear:lastYear.rooms.revpar,changePct:percentChange(actual.rooms.revpar,lastYear.rooms.revpar),target:upliftTarget(lastYear.rooms.revpar,config.revparUpliftPct),targetRule:`LY +${config.revparUpliftPct}%`,kind:"money" as const},
    {key:"occupancy",label:"Occupancy",actual:actual.rooms.occupancyPct,lastYear:lastYear.rooms.occupancyPct,changePct:percentChange(actual.rooms.occupancyPct,lastYear.rooms.occupancyPct),target:pointTarget(lastYear.rooms.occupancyPct,config.occupancyUpliftPts),targetRule:`LY ${config.occupancyUpliftPts>=0?"+":""}${config.occupancyUpliftPts} pts`,kind:"percent" as const},
    {key:"roomRevenue",label:"Room revenue",actual:actual.revenue.roomRevenue,lastYear:lastYear.revenue.roomRevenue,changePct:percentChange(actual.revenue.roomRevenue,lastYear.revenue.roomRevenue),target:upliftTarget(lastYear.revenue.roomRevenue,config.roomRevenueUpliftPct),targetRule:`LY +${config.roomRevenueUpliftPct}%`,kind:"money" as const},
    {key:"houseRevenue",label:"House revenue",actual:actual.revenue.houseRevenue,lastYear:lastYear.revenue.houseRevenue,changePct:percentChange(actual.revenue.houseRevenue,lastYear.revenue.houseRevenue),target:upliftTarget(lastYear.revenue.houseRevenue,config.houseRevenueUpliftPct),targetRule:`LY +${config.houseRevenueUpliftPct}%`,kind:"money" as const},
  ];
}
