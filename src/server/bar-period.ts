import {calculateAlcoholEconomics,type AlcoholEconomics} from "@/domain/bar-alcohol";
import type {BarHourlyDrinkMix} from "@/domain/bar-drink-mix";
import {MAX_BAR_DETAIL_DAYS,mapWithConcurrency,reportingDates} from "@/domain/reporting-period";
import {getParrotInventorySnapshot} from "@/server/parrot";
import {getParrotSoldItemsReport,type ParrotSoldItem} from "@/server/parrot-report-items";
import type {BarSourceState} from "@/domain/bar-source-state";

type BarFinancialSummary={netSales:number;grossSales:number;discounts:number;finishedOrders:number;itemsSold:number;averageOrder:number};
export type BarPeriodItemsReport={ok:true;source:"parrot";startDate:string;endDate:string;days:number;asOf:string;freshness:"LIVE"|"STALE";sourceState:BarSourceState;sourceDays:Array<{date:string;asOf:string;source:"ARCHIVE"|"PROVIDER"}>;warning?:string;financial:BarFinancialSummary;daily:Array<{date:string}&BarFinancialSummary>;summary:{distinctItems:number;quantity:number;lineRevenue:number};items:ParrotSoldItem[];hourlyMix:BarHourlyDrinkMix[];coverage:{daysLoaded:number;ordersFetched:number;itemsFetched:number;truncated:boolean;rateLimitRemaining:number|null;itemsComplete:boolean;hourlyComplete:boolean};economics:AlcoholEconomics;inventoryFreshness:"LIVE"|"STALE";};
const round=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
const mexicoDate=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
function periodState(states:BarSourceState[]):BarSourceState{if(states.some(state=>state==="UNAVAILABLE"))return"UNAVAILABLE";if(states.some(state=>state==="INCOMPLETE"))return"INCOMPLETE";if(states.some(state=>state==="LAST CONFIRMED"))return"LAST CONFIRMED";if(states.some(state=>state==="PROVISIONAL"))return"PROVISIONAL";if(states.some(state=>state==="LIVE"))return"LIVE";return"CLOSED"}

export async function getBarPeriodItemsReport(startDate:string,endDate:string):Promise<BarPeriodItemsReport>{
 const dates=reportingDates(startDate,endDate,MAX_BAR_DETAIL_DAYS);
 const [reports,inventory]=await Promise.all([mapWithConcurrency(dates,2,date=>getParrotSoldItemsReport(date)),getParrotInventorySnapshot({onDemand:endDate<mexicoDate()})]);
 const today=mexicoDate(),itemsComplete=reports.every(report=>report.coverage.itemsComplete&&!report.coverage.truncated),hourlyComplete=itemsComplete&&reports.every(report=>report.coverage.hourlyComplete)&&endDate<today;
 const states=reports.map(report=>!report.coverage.itemsComplete||!report.coverage.hourlyComplete||report.coverage.truncated?"INCOMPLETE" as const:report.sourceState);
 const itemMap=new Map<string,ParrotSoldItem>();
 const hourMap=new Map<string,{beer:number;other:number}>();
 for(const report of reports){for(const item of report.items){const key=`${item.name.toLocaleLowerCase("es-MX")}::${(item.category||"").toLocaleLowerCase("es-MX")}`;const current=itemMap.get(key)||{name:item.name,category:item.category,quantity:0,revenue:0};current.quantity+=item.quantity;current.revenue+=item.revenue;itemMap.set(key,current)}for(const row of report.hourlyMix){const current=hourMap.get(row.hour)||{beer:0,other:0};current.beer+=row.beer;current.other+=row.other;hourMap.set(row.hour,current)}}
 const items=[...itemMap.values()].map(item=>({...item,quantity:round(item.quantity),revenue:round(item.revenue)})).sort((a,b)=>b.quantity-a.quantity||b.revenue-a.revenue||a.name.localeCompare(b.name,"es"));
 // Only a complete calendar-day population proves an absent clock hour was zero.
 const hourlyMix=Array.from({length:24},(_,hour)=>{const label=`${String(hour).padStart(2,"0")}:00`,row=hourMap.get(label);return row?{hour:label,beer:round(row.beer),other:round(row.other)}:hourlyComplete?{hour:label,beer:0,other:0}:null}).filter((row):row is BarHourlyDrinkMix=>row!==null);
 const warnings=[...new Set([...reports.map(report=>report.warning),inventory.warning].filter((value):value is string=>Boolean(value)))];
 const freshness=reports.some(report=>report.freshness==="STALE")?"STALE" as const:"LIVE" as const;
 const netSales=round(reports.reduce((sum,report)=>sum+report.financial.netSales,0)),grossSales=round(reports.reduce((sum,report)=>sum+report.financial.grossSales,0)),discounts=round(reports.reduce((sum,report)=>sum+report.financial.discounts,0)),finishedOrders=reports.reduce((sum,report)=>sum+report.financial.finishedOrders,0),itemsSold=round(reports.reduce((sum,report)=>sum+report.financial.itemsSold,0));
 const financial={netSales,grossSales,discounts,finishedOrders,itemsSold,averageOrder:finishedOrders?round(netSales/finishedOrders):0};
 const daily=reports.map(report=>({date:report.date,...report.financial}));
 const economics=calculateAlcoholEconomics({items,supplies:inventory.items.map(item=>({name:item.name,sku:item.sku,price:item.price,priceWithTaxes:item.priceWithTaxes,presentationUnit:item.presentationUnit,recipeUnit:item.recipeUnit,presentationToRecipeMultiplier:item.presentationToRecipeMultiplier})),costSource:{status:inventory.freshness==="STALE"?"STALE":"CURRENT",asOf:inventory.asOf,message:startDate===endDate&&endDate===today?"Parrot supply prices are current. Only direct piece/unit matches are costed.":"Selected-period historical sales are costed against the current Parrot supply-price snapshot. Treat this as an estimate until purchase-cost history is stored."}});
 return{ok:true,source:"parrot",startDate,endDate,days:dates.length,asOf:new Date().toISOString(),freshness,sourceState:periodState(states),sourceDays:reports.map(report=>({date:report.date,asOf:report.asOf,source:report.coverage.source})),warning:warnings.length?warnings.join(" | "):undefined,financial,daily,summary:{distinctItems:items.length,quantity:itemsSold,lineRevenue:round(items.reduce((sum,item)=>sum+item.revenue,0))},items,hourlyMix,coverage:{daysLoaded:reports.length,ordersFetched:reports.reduce((sum,report)=>sum+report.coverage.ordersFetched,0),itemsFetched:reports.reduce((sum,report)=>sum+report.coverage.itemsFetched,0),truncated:reports.some(report=>report.coverage.truncated),itemsComplete,hourlyComplete,rateLimitRemaining:reports.map(report=>report.coverage.rateLimitRemaining).filter((value):value is number=>value!==null).sort((a,b)=>a-b)[0]??null},economics,inventoryFreshness:inventory.freshness};
}
