import {calculateAlcoholEconomics} from '@/domain/bar-alcohol';
import {barDashboardDates,type BarDashboardDay} from '@/domain/bar-dashboard-day';
import {getParrotSoldItemsReport} from './parrot-report-items';
import {getParrotInventorySnapshot} from './parrot';
import {getRetainedParrotDaySnapshot} from './parrot-today-fast';

/** Bounded saved-only adapter. No provider calls, source writes or reconciliation. */
export async function getSavedBarDashboardDay(date:string):Promise<BarDashboardDay>{
 const historical=date<barDashboardDates().today;
 const report=await getParrotSoldItemsReport(date,{savedOnly:true,allowRetainedDay:historical}).catch(()=>null);
 if(!report){
  // Order totals can remain useful even when corresponding item detail is absent.
  const retained=historical?await getRetainedParrotDaySnapshot(date):null;
  if(!retained||!Number.isFinite(Date.parse(retained.asOf))||Date.parse(retained.asOf)>Date.now())throw new Error(`Saved Bar data unavailable for ${date}. No provider refresh was requested.`);
  const s=retained.summary;
  return{ok:true,date,asOf:retained.asOf,source:'parrot',sourceState:'INCOMPLETE',salesSourceState:'PROVISIONAL',sourceDays:[{date,asOf:retained.asOf,source:'PROVIDER'}],sales:{netSales:s.revenue,grossSales:s.grossSales,discounts:s.discounts,orders:s.finishedOrders,itemsSold:s.itemsSold,averageOrder:s.averageOrder},summary:{quantity:s.itemsSold,lineRevenue:null},coverage:{itemsComplete:false,hourlyComplete:false,itemsFetched:0,truncated:true},hourlyMix:[],economics:null,salesFreshness:'STALE',itemsFreshness:'STALE',inventoryFreshness:'STALE',warning:'Retained order totals only · closed-day item detail and cost estimates unavailable. Original source time retained.'};
 }
 const inventory=await getParrotInventorySnapshot({savedOnly:true}).catch(()=>null);
 const missingItemDetail=report.financial.finishedOrders>0&&report.coverage.itemsFetched===0;
 const itemsComplete=report.coverage.itemsComplete&&!missingItemDetail;
 const hourlyComplete=historical&&itemsComplete&&report.coverage.hourlyComplete&&!report.coverage.truncated;
 const hours=new Map(report.hourlyMix.map(row=>[row.hour,row]));
 const hourlyMix=hourlyComplete?Array.from({length:24},(_,hour)=>{const label=`${String(hour).padStart(2,'0')}:00`;return hours.get(label)??{hour:label,beer:0,other:0}}):report.hourlyMix;
 const economics=report.items.length||itemsComplete?calculateAlcoholEconomics({items:report.items,supplies:inventory?.items??[],costSource:{status:inventory?(inventory.freshness==='STALE'?'STALE':'CURRENT'):'UNAVAILABLE',asOf:inventory?.asOf??null,message:historical?'Historical sales estimated using the currently retained supply-price snapshot, not historical purchase costs. Only cost-matched sales contribute to estimated profit and margin.':inventory?'Parrot supply prices are current. Only direct piece/unit matches are costed.':'Saved supply prices unavailable; cost estimates are unavailable.'}}):null;
 const f=report.financial;
 return{ok:true,date,asOf:report.asOf,source:'parrot',sourceState:missingItemDetail?'INCOMPLETE':report.sourceState,salesSourceState:report.coverage.source==='ARCHIVE'?'CLOSED':historical?'PROVISIONAL':report.sourceState,sourceDays:[{date,asOf:report.asOf,source:report.coverage.source}],coverage:{...report.coverage,itemsComplete,hourlyComplete},summary:{...report.summary,lineRevenue:missingItemDetail?null:report.summary.lineRevenue},sales:{netSales:f.netSales,grossSales:f.grossSales,discounts:f.discounts,orders:f.finishedOrders,itemsSold:f.itemsSold,averageOrder:f.averageOrder},economics,hourlyMix,salesFreshness:report.freshness,itemsFreshness:report.freshness,inventoryFreshness:inventory?.freshness??'STALE',warning:[report.warning,inventory?.warning,missingItemDetail?'Saved order totals have no item-line evidence; quantities, hourly coverage and profit are unavailable.':null,!inventory?'Saved supply costs unavailable; sales and hourly coverage are independent.':null].filter(Boolean).join(' ')||undefined};
}
