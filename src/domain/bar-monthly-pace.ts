import {barDailyGoal,barPeriodGoal} from "./bar-goals";
import type {OverviewSeriesPoint} from "@/domain/overview-financial-pulse";

export type BarMonthlyPaceStatus="ABOVE_TARGET"|"ON_TARGET"|"BELOW_TARGET";
export type BarMonthlyPace={
  completedDays:number;
  requiredCompletedDays:number;
  missingCompletedDays:number;
  completedRevenue:number|null;
  averagePerDay:number|null;
  targetPerDay:number;
  percent:number|null;
  status:BarMonthlyPaceStatus|null;
  sourceState:"COMPLETE"|"PARTIAL"|"UNAVAILABLE";
};

// Input is the existing canonical month series. Only accepted closed days enter pace.
export function evaluateBarMonthlyPace(series:OverviewSeriesPoint[],today:string):BarMonthlyPace{
  const monthStart=`${today.slice(0,8)}01`;
  return evaluateBarCompletedDayPace(series,today,monthStart);
}

// Week and month share acceptance, currency precision and strict target status.
export function evaluateBarCompletedDayPace(series:OverviewSeriesPoint[],today:string,start:string):BarMonthlyPace{
  const requiredCompletedDays=Math.max(0,Math.round((Date.parse(`${today}T12:00:00Z`)-Date.parse(`${start}T12:00:00Z`))/86_400_000));
  const byDate=new Map(series.filter(point=>point.date>=start&&point.date<today).map(point=>[point.date,point]));
  const accepted=[...byDate.values()].filter(point=>point.state==="COMPLETE"&&point.value!==null&&Number.isFinite(point.value));
  const completedDays=accepted.length,missingCompletedDays=requiredCompletedDays-completedDays;
  // Compare integer cents to the target for every accepted day: no status tolerance.
  const cents=accepted.reduce((sum,point)=>sum+Math.round((point.value!+Number.EPSILON)*100),0);
  const targetTotal=barPeriodGoal(accepted.map(point=>point.date)),targetCents=targetTotal*100;
  const targetPerDay=completedDays?targetTotal/completedDays:barDailyGoal(today);
  const averagePerDay=completedDays?cents/100/completedDays:null;
  return{
    completedDays,requiredCompletedDays,missingCompletedDays,
    completedRevenue:completedDays?cents/100:null,averagePerDay,targetPerDay,
    percent:averagePerDay===null?null:averagePerDay/targetPerDay*100,
    status:completedDays?(cents>targetCents?"ABOVE_TARGET":cents===targetCents?"ON_TARGET":"BELOW_TARGET"):null,
    sourceState:missingCompletedDays>0?"PARTIAL":completedDays?"COMPLETE":"UNAVAILABLE",
  };
}
