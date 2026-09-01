export const BAR_DAILY_AVERAGE_TARGET_MXN=17_000;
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

export function barWeekGoal(input:{
  currentRevenue:number|null;
  closedRevenue:number|null;
  closedDays:number;
  closedDaysAvailable:number;
  weekComplete?:boolean;
  dailyTarget?:number;
}):BarWeekGoal{
  const dailyTarget=input.dailyTarget??BAR_DAILY_AVERAGE_TARGET_MXN;
  const weeklyTarget=dailyTarget*7;
  const closedDays=Math.max(0,Math.min(7,input.closedDays));
  const closedDaysAvailable=Math.max(0,Math.min(closedDays,input.closedDaysAvailable));
  const closedComplete=input.closedRevenue!==null&&closedDaysAvailable===closedDays;
  const closedDayAverage=closedDays>0&&closedComplete?input.closedRevenue!/closedDays:null;
  const pace:BarWeekPace=closedDayAverage===null?"NOT_ENOUGH_CLOSED_DATA":closedDayAverage>=dailyTarget?"ON_PACE":"BEHIND_PACE";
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
