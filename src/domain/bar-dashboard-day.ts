import type {AlcoholEconomics} from './bar-alcohol';
import type {BarHourlyDrinkMix} from './bar-drink-mix';
import type {BarSourceState} from './bar-source-state';
import {barCalendarDate,shiftBarDate} from './bar-replenishment';

export function barDashboardDates(now=new Date()){
 const today=barCalendarDate(now),yesterday=shiftBarDate(today,-1);
 return{today,yesterday};
}
export type BarDashboardDay={ok:true;date:string;asOf:string;source:'parrot';sourceState:BarSourceState;salesSourceState?:BarSourceState;sourceDays:Array<{date:string;asOf:string;source:'ARCHIVE'|'PROVIDER'}>;coverage:{itemsComplete:boolean;hourlyComplete:boolean;itemsFetched:number;truncated:boolean};summary:{quantity:number;lineRevenue:number|null};sales:{netSales:number;grossSales:number;discounts:number;orders:number;itemsSold:number;averageOrder:number};economics:AlcoholEconomics|null;hourlyMix:BarHourlyDrinkMix[];salesFreshness:'LIVE'|'STALE';itemsFreshness:'LIVE'|'STALE';inventoryFreshness:'LIVE'|'STALE';warning?:string};
export type BarDashboardDayResult=BarDashboardDay|{ok:false;date:string;error:string};
