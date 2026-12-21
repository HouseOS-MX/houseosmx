import {describe,it,expect} from 'vitest';
import {barDailyGoal,barWeeklyGoal} from '@/domain/bar-goals';
import {barWeekGoal} from '@/domain/bar-performance';
import {barGoalStreak,emptyBarDay} from '@/domain/bar-performance-report';
import {evaluateBarMonthlyPace} from '@/domain/bar-monthly-pace';
import {assessClosedBarKpi} from '@/domain/overview-kpi-performance';

describe('Apapacho daily Bar goals',()=>{
  it('keeps history and repeats across the year boundary',()=>{
    expect(barDailyGoal('2026-12-20')).toBe(17000);
    expect(barWeeklyGoal('2026-12-20')).toBe(119000);
    expect(['2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03'].map(barDailyGoal))
      .toEqual([15000,15000,18000,24000,24000,29000,14000]);
    expect(barWeeklyGoal('2027-01-03')).toBe(139000);
    expect(assessClosedBarKpi(null,'2026-12-26','UNAVAILABLE').target?.value).toBe(29000);
  });
  it('paces against closed weekdays and uses the full sum for success',()=>{
    const week={weekStart:'2026-12-21',closedRevenue:30000,closedDays:2,closedDaysAvailable:2,currentRevenue:120000};
    expect(barWeekGoal(week)).toMatchObject({status:'IN_PROGRESS',pace:'ON_PACE',weeklyTarget:139000,gapToTarget:19000});
    expect(barWeekGoal({...week,currentRevenue:139000})).toMatchObject({status:'SUCCESS'});
  });
  it('matches only available, completed dates, including old and new rates',()=>{
    const dates=['2026-12-20','2026-12-21','2026-12-23','2026-12-24'];
    const series=dates.map((date,i)=>({date,value:[17000,15000,18000,0][i],state:'COMPLETE' as const}));
    expect(evaluateBarMonthlyPace(series,dates[3])).toMatchObject({completedDays:3,targetPerDay:50000/3,percent:100,status:'ON_TARGET',sourceState:'PARTIAL'});
  });
  it('checks each preceding date against its own goal when counting a streak',()=>{
    const days=['2026-12-20','2026-12-21','2026-12-22','2026-12-23'].map((date,i)=>({...emptyBarDay(date),calendarNet:[17000,15000,14999,17000][i]}));
    expect(barGoalStreak(days[3].date,days)).toEqual({count:2,complete:true});
  });
});
