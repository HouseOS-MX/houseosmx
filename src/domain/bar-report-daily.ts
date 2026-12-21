import {barDailyGoal} from './bar-goals';
import {barSourceHasUsableValues,type BarSourceState} from './bar-source-state';
import {MAX_REPORT_DAYS,periodDays,reportingDates,validServiceDate} from './reporting-period';

type SalesDay = {
  date:string; netSales:number|null; grossSales:number|null; discounts:number|null;
  finishedOrders:number|null; itemsSold:number|null; sourceState:BarSourceState;
};
const weekday=new Intl.DateTimeFormat("en-US",{weekday:"short",timeZone:"UTC"});

export function barReportDaily(start:string,end:string,days:SalesDay[]){
  if(!validServiceDate(start)||!validServiceDate(end)||start>end||periodDays(start,end)>MAX_REPORT_DAYS)return [];
  const byDate=new Map(days.map(row=>[row.date,row]));
  return reportingDates(start,end).map(date=>{
    const row=byDate.get(date);
    const goal=barDailyGoal(date);
    const sourceState=row?.netSales==null?"UNAVAILABLE":row.sourceState;
    const netSales=row?.netSales??null;
    const cents=netSales!==null&&barSourceHasUsableValues(sourceState)?Math.round(netSales*100):null;
    const remaining=cents===null?null:Math.max(0,goal*100-cents)/100;
    const percent=cents===null?null:Math.round(cents*10/goal)/10;
    const finishedOrders=row?.finishedOrders??null;
    return {
      date,weekday:weekday.format(new Date(date+"T12:00:00Z")),sourceState,
      netSales,goal,remaining,
      // Never round a shortfall up to a completed goal.
      reachedPct:percent!==null&&remaining?Math.min(percent,99.9):percent,
      grossSales:row?.grossSales??null,discounts:row?.discounts??null,
      finishedOrders,itemsSold:row?.itemsSold??null,
      averageOrder:netSales!==null&&finishedOrders?Math.round(netSales*100/finishedOrders)/100:null
    };
  });
}
export type BarReportDay=ReturnType<typeof barReportDaily>[number];

export const dailyColumns=["Date","Net sales","Gross sales","Discounts","Orders","Items sold","Weekday","Goal","Reached %","Left to sell","Average order","Status"];
export function dailyValues(r:BarReportDay){
  return [r.date,r.netSales,r.grossSales,r.discounts,r.finishedOrders,r.itemsSold,r.weekday,r.goal,r.reachedPct,r.remaining,r.averageOrder,r.sourceState].map(v=>v??"");
}
