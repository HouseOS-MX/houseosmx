import {barSourceHasUsableValues,type BarSourceState} from "@/domain/bar-source-state";

import {barWeekTargets,LEGACY_BAR_GOAL} from "./bar-goals";

// Legacy exports for undated callers.
export const BAR_DAILY_AVERAGE_TARGET_MXN=LEGACY_BAR_GOAL;
export const BAR_WEEKLY_TARGET_MXN=BAR_DAILY_AVERAGE_TARGET_MXN*7;

export type BarWeekGoalStatus="SUCCESS"|"BELOW_TARGET"|"IN_PROGRESS"|"DATA_INCOMPLETE";
export type BarWeekPace="ON_PACE"|"BEHIND_PACE"|"NOT_ENOUGH_CLOSED_DATA";

export type BarWeekGoal={
  dailyTarget:number;
  weeklyTarget:number;
  status:BarWeekGoalStatus;
  pace:BarWeekPace;
  closedDays:number;
  closedDaysAvailable:number;
  closedDayAverage:number|null;
  progressPct:number|null;
  gapToTarget:number|null;
  remainingDays:number;
  remainingDailyNeeded:number|null;
};

type EligibleBarDay={
  status:"COMPLETE"|"LIVE"|"FUTURE"|"UNAVAILABLE"|"INCOMPLETE";
  sourceState?:BarSourceState;
  revenue:number|null;
  orders:number|null;
};

export function confirmedBarWeekFacts(days:EligibleBarDay[]){
  const eligible=days.filter(day=>(day.sourceState?barSourceHasUsableValues(day.sourceState):day.status==="COMPLETE"||day.status==="LIVE")&&day.revenue!==null&&day.orders!==null);
  if(!eligible.length)return{revenue:null,orders:null,averageOrder:null,days:0};
  const revenue=eligible.reduce((sum,day)=>sum+(day.revenue??0),0);
  const orders=eligible.reduce((sum,day)=>sum+(day.orders??0),0);
  return{revenue,orders,averageOrder:orders>0?revenue/orders:revenue===0?0:null,days:eligible.length};
}

export function barWeekGoal(input:{
  currentRevenue:number|null;
  closedRevenue:number|null;
  closedDays:number;
  closedDaysAvailable:number;
  weekComplete?:boolean;
  dailyTarget?:number;
  weekStart?:string;
}):BarWeekGoal{
  const targets=input.weekStart?barWeekTargets(input.weekStart):Array<number>(7).fill(input.dailyTarget??LEGACY_BAR_GOAL);
  const weeklyTarget=targets.reduce((sum,value)=>sum+value,0);
  const closedDays=Math.max(0,Math.min(7,input.closedDays));
  const closedTarget=targets.slice(0,closedDays).reduce((sum,value)=>sum+value,0);
  const dailyTarget=closedDays?closedTarget/closedDays:weeklyTarget/7;
  const closedDaysAvailable=Math.max(0,Math.min(closedDays,input.closedDaysAvailable));
  const closedComplete=input.closedRevenue!==null&&closedDaysAvailable===closedDays;
  const closedDayAverage=closedDays>0&&closedComplete?input.closedRevenue!/closedDays:null;
  const pace:BarWeekPace=closedDayAverage===null?"NOT_ENOUGH_CLOSED_DATA":input.closedRevenue!>=closedTarget?"ON_PACE":"BEHIND_PACE";
  const remainingDays=Math.max(0,7-closedDays);
  const progressPct=input.currentRevenue===null?null:Math.max(0,input.currentRevenue/weeklyTarget*100);
  const gapToTarget=input.currentRevenue===null?null:Math.max(0,weeklyTarget-input.currentRevenue);
  const remainingDailyNeeded=input.currentRevenue===null||remainingDays===0?null:Math.max(0,(weeklyTarget-input.currentRevenue)/remainingDays);
  let status:BarWeekGoalStatus="DATA_INCOMPLETE";
  if(input.currentRevenue!==null){
    if(input.currentRevenue>=weeklyTarget)status="SUCCESS";
    else if(input.weekComplete)status="BELOW_TARGET";
    else status="IN_PROGRESS";
  }
  return{dailyTarget,weeklyTarget,status,pace,closedDays,closedDaysAvailable,closedDayAverage,progressPct,gapToTarget,remainingDays,remainingDailyNeeded};
}
