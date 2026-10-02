import {evaluateBarCompletedDayPace} from "@/domain/bar-monthly-pace";
import {operatingWeek} from "@/domain/operating-week";
import type {OverviewSeriesPoint} from "@/domain/overview-financial-pulse";

export function evaluateBarWeeklyPace(series:OverviewSeriesPoint[],today:string){
  return evaluateBarCompletedDayPace(series,today,operatingWeek(today).monday);
}
