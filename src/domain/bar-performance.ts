export const BAR_DAILY_AVERAGE_TARGET_MXN=17_000;
export const BAR_WEEKLY_TARGET_MXN=BAR_DAILY_AVERAGE_TARGET_MXN*7;

export type BarWeekGoalStatus="SUCCESS"|"BELOW_TARGET"|"ON_PACE"|"BEHIND_PACE"|"DATA_INCOMPLETE";

export type BarWeekGoal={
  dailyTarget:number;
  weeklyTarget:number;
  elapsedDays:number;
  availableElapsedDays:number;
  currentAverage:number|null;
  targetToDate:number;
  remainingDailyNeeded:number|null;
  status:BarWeekGoalStatus;
};

export function barWeekGoal(input:{revenue:number|null;elapsedDays:number;availableElapsedDays:number;weekComplete:boolean;dailyTarget?:number}):BarWeekGoal{
  const dailyTarget=input.dailyTarget??BAR_DAILY_AVERAGE_TARGET_MXN;
  const weeklyTarget=dailyTarget*7;
  const elapsedDays=Math.max(1,Math.min(7,input.elapsedDays));
  const availableElapsedDays=Math.max(0,Math.min(elapsedDays,input.availableElapsedDays));
  const completeData=input.revenue!==null&&availableElapsedDays===elapsedDays;
  const currentAverage=completeData?input.revenue!/elapsedDays:null;
  const targetToDate=dailyTarget*elapsedDays;
  const remainingDays=7-elapsedDays;
  const remainingDailyNeeded=completeData&&remainingDays>0?Math.max(0,(weeklyTarget-input.revenue!)/remainingDays):null;
  let status:BarWeekGoalStatus="DATA_INCOMPLETE";
  if(completeData){
    if(input.revenue!>=weeklyTarget)status="SUCCESS";
    else if(input.weekComplete)status="BELOW_TARGET";
    else status=input.revenue!>=targetToDate?"ON_PACE":"BEHIND_PACE";
  }
  return{dailyTarget,weeklyTarget,elapsedDays,availableElapsedDays,currentAverage,targetToDate,remainingDailyNeeded,status};
}
