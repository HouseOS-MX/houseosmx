// Use the date already assigned by the source (CDMX service night or POS calendar day).
// This change begins on a Monday, so prior Monday–Sunday weeks remain intact.
export const BAR_GOALS_FROM = '2026-12-21';
export const LEGACY_BAR_GOAL = 17_000;
export const BAR_GOALS_MON_SUN = [15_000,15_000,18_000,24_000,24_000,29_000,14_000] as const;
const legacyWeek = Array<number>(7).fill(LEGACY_BAR_GOAL);

export function barWeekTargets(date:string):readonly number[]{
  return date >= BAR_GOALS_FROM ? BAR_GOALS_MON_SUN : legacyWeek;
}

export function barDailyGoal(date:string):number{
  const weekday = new Date(date+'T12:00:00Z').getUTCDay();
  return barWeekTargets(date)[(weekday+6)%7];
}

export function barWeeklyGoal(date:string){
  return barWeekTargets(date).reduce((sum,value)=>sum+value,0);
}

export function barPeriodGoal(dates:string[]){
  return dates.reduce((sum,date)=>sum+barDailyGoal(date),0);
}
