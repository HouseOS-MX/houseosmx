import {aggregateAccommodationPeriod,unavailableAccommodation,type AccommodationPerformance} from "@/domain/accommodation-performance";
import type {DailyFinancialFact,FinancialCompleteness,FinancialSourceStatus} from "@/domain/financial";
import type {FinancialTargetConfig} from "@/domain/financial-targets";
import {daysInMonth,percentChange,pointTarget,upliftTarget} from "@/domain/financial-targets";
import {reportingDates} from "@/domain/reporting-period";
import type {BarSourceState} from "@/domain/bar-source-state";

export type FinancialPeriodDailyRow={date:string;completeness:FinancialCompleteness;accommodation?:AccommodationPerformance;barSourceState?:BarSourceState;roomRevenue:number|null;barRevenue:number|null;houseRevenue:number|null;occupancyPct:number|null;adr:number|null;revpar:number|null;grossSales:number|null;discounts:number|null;orders:number|null;itemsSold:number|null};
export type FinancialPeriodFact={schemaVersion:1;property:{id:string;name:string};startDate:string;endDate:string;days:number;asOf:string;currency:string;completeness:FinancialCompleteness;accommodation?:AccommodationPerformance;revenue:{roomRevenue:number|null;barRevenue:number|null;houseRevenue:number|null;roomSharePct:number|null;barSharePct:number|null};rooms:{occupancyPct:number|null;adr:number|null;revpar:number|null;occupiedRoomNights:number|null;availableRoomNights:number|null;denominatorCoverageDays:number};bar:{grossSales:number|null;discounts:number|null;orders:number|null;itemsSold:number|null;averageOrder:number|null};sources:{cloudbeds:{status:FinancialSourceStatus;days:number;message:string};parrot:{status:FinancialSourceStatus;sourceState?:BarSourceState;days:number;message:string}};daily:FinancialPeriodDailyRow[]};
export type FinancialPeriodTargetRow={key:string;label:string;actual:number|null;lastYear:number|null;changePct:number|null;target:number|null;targetRule:string;kind:"money"|"percent"};

const round=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
const pct=(part:number,total:number)=>total>0?round(part/total*100):null;
const sumComplete=(values:Array<number|null>)=>values.every(value=>value!==null)?round((values as number[]).reduce((sum,value)=>sum+value,0)):null;
const sourceStatus=(statuses:FinancialSourceStatus[]):FinancialSourceStatus=>statuses.every(status=>status==="LIVE")?"LIVE":statuses.some(status=>status==="LIVE"||status==="PARTIAL")?"PARTIAL":statuses.some(status=>status==="AUTH_REQUIRED")?"AUTH_REQUIRED":"UNAVAILABLE";
function periodBarState(states:Array<BarSourceState|undefined>):BarSourceState{
 const known=states.filter((state):state is BarSourceState=>Boolean(state));
 if(!known.length)return"UNAVAILABLE";
 if(known.some(state=>state==="UNAVAILABLE"))return"UNAVAILABLE";
 if(known.some(state=>state==="INCOMPLETE"))return"INCOMPLETE";
 if(known.some(state=>state==="LAST CONFIRMED"))return"LAST CONFIRMED";
 if(known.some(state=>state==="PROVISIONAL"))return"PROVISIONAL";
 if(known.some(state=>state==="LIVE"))return"LIVE";
 return"CLOSED";
}
function dailyBarState(fact:DailyFinancialFact):BarSourceState{
 if(fact.sources.parrot.sourceState)return fact.sources.parrot.sourceState;
 if(fact.sources.parrot.basis==="CLOSED_DAY_ARCHIVE"&&fact.sources.parrot.status==="LIVE")return"CLOSED";
 if(fact.sources.parrot.basis==="LIVE_INTRADAY"&&fact.sources.parrot.status==="LIVE")return"LIVE";
 if(fact.sources.parrot.status==="PARTIAL")return"LAST CONFIRMED";
 return fact.sources.parrot.status==="UNAVAILABLE"?"UNAVAILABLE":"INCOMPLETE";
}

function roomDenominators(fact:DailyFinancialFact){
 const occupied=fact.rooms.soldRoomNights,available=fact.rooms.availableRoomNights;
 return{occupied:typeof occupied==="number"&&Number.isInteger(occupied)&&occupied>=0?occupied:null,available:typeof available==="number"&&Number.isInteger(available)&&available>=0?available:null};
}

export function aggregateFinancialPeriod(facts:DailyFinancialFact[],startDate:string,endDate:string):FinancialPeriodFact{
 if(!facts.length)throw new Error("Financial period requires at least one daily fact.");
 const ordered=[...facts].sort((a,b)=>a.date.localeCompare(b.date));
 const roomRevenue=sumComplete(ordered.map(f=>f.revenue.roomRevenue)),barRevenue=sumComplete(ordered.map(f=>f.revenue.barRevenue));
 const houseRevenue=roomRevenue!==null&&barRevenue!==null?round(roomRevenue+barRevenue):null;
 const grossSales=sumComplete(ordered.map(f=>f.bar.grossSales)),discounts=sumComplete(ordered.map(f=>f.bar.discounts)),orders=sumComplete(ordered.map(f=>f.bar.orders)),itemsSold=sumComplete(ordered.map(f=>f.bar.itemsSold));
 const denominators=ordered.map(roomDenominators);
 const denominatorCoverageDays=denominators.filter(row=>row.occupied!==null&&row.available!==null).length;
 const occupiedRoomNights=sumComplete(denominators.map(row=>row.occupied));
 const availableRoomNights=sumComplete(denominators.map(row=>row.available));
 const single=ordered.length===1?ordered[0]:null;
 const adr=single?single.rooms.adr:roomRevenue!==null&&occupiedRoomNights!==null&&occupiedRoomNights>0?round(roomRevenue/occupiedRoomNights):null;
 const revpar=single?single.rooms.revpar:roomRevenue!==null&&availableRoomNights!==null&&availableRoomNights>0?round(roomRevenue/availableRoomNights):null;
 const occupancyPct=single?single.rooms.occupancyPct:occupiedRoomNights!==null&&availableRoomNights!==null&&availableRoomNights>0?pct(occupiedRoomNights,availableRoomNights):null;
 // Financial total completeness remains independent of accommodation/rate coverage.
 const completeness:FinancialCompleteness=ordered.every(f=>f.completeness==="COMPLETE")?"COMPLETE":ordered.some(f=>f.completeness!=="UNAVAILABLE")?"PARTIAL":"UNAVAILABLE";
 const accommodation=aggregateAccommodationPeriod(ordered.map(f=>f.accommodation??unavailableAccommodation({propertyId:f.property.id,date:f.date,currency:f.currency,roomRevenue:f.revenue.roomRevenue,asOf:f.asOf,freshness:"LAST_CONFIRMED"},"CLOSED","No exact category evidence accompanies this retained daily financial fact.")),startDate,endDate);
 const cloudbedsStatuses=ordered.map(f=>f.sources.cloudbeds.status),parrotStatuses=ordered.map(f=>f.sources.parrot.status);
 const parrotSourceState=periodBarState(ordered.map(dailyBarState));
 const cloudbedsDays=cloudbedsStatuses.filter(s=>s==="LIVE"||s==="PARTIAL").length,parrotDays=parrotStatuses.filter(s=>s==="LIVE"||s==="PARTIAL").length;
 return{schemaVersion:1,property:ordered[0].property,startDate,endDate,days:ordered.length,asOf:new Date().toISOString(),currency:ordered[0].currency,completeness,accommodation,revenue:{roomRevenue,barRevenue,houseRevenue,roomSharePct:houseRevenue!==null&&roomRevenue!==null?pct(roomRevenue,houseRevenue):null,barSharePct:houseRevenue!==null&&barRevenue!==null?pct(barRevenue,houseRevenue):null},rooms:{occupancyPct,adr,revpar,occupiedRoomNights,availableRoomNights,denominatorCoverageDays},bar:{grossSales,discounts,orders,itemsSold,averageOrder:barRevenue!==null&&orders!==null&&orders>0?round(barRevenue/orders):null},sources:{cloudbeds:{status:sourceStatus(cloudbedsStatuses),days:cloudbedsDays,message:`Cloudbeds Daily Financial facts available for ${cloudbedsDays}/${ordered.length} service days. Single-day property metrics are directly reported by Cloudbeds. Multi-day ADR, RevPAR and occupancy require exact source room-night denominators; rates and median inventory are never inverted into counts.`},parrot:{status:sourceStatus(parrotStatuses),sourceState:parrotSourceState,days:parrotDays,message:`Parrot finished-order sales facts available for ${parrotDays}/${ordered.length} service days · ${parrotSourceState}.`}},daily:ordered.map(f=>({date:f.date,completeness:f.completeness,accommodation:f.accommodation,barSourceState:dailyBarState(f),roomRevenue:f.revenue.roomRevenue,barRevenue:f.revenue.barRevenue,houseRevenue:f.revenue.houseRevenue,occupancyPct:f.rooms.occupancyPct,adr:f.rooms.adr,revpar:f.rooms.revpar,grossSales:f.bar.grossSales,discounts:f.bar.discounts,orders:f.bar.orders,itemsSold:f.bar.itemsSold}))};
}

function configuredHouseTarget(config:FinancialTargetConfig,startDate:string,endDate:string,lastYear:number|null){
 const dates=reportingDates(startDate,endDate),days=dates.length;
 if(days===1&&config.dailyHouseRevenueTarget)return{target:config.dailyHouseRevenueTarget,rule:"Daily management target"};
 if(days===7&&config.weeklyHouseRevenueTarget)return{target:config.weeklyHouseRevenueTarget,rule:"Weekly management target"};
 const wholeMonth=startDate.slice(0,7)===endDate.slice(0,7)&&startDate.endsWith("-01")&&Number(endDate.slice(8,10))===daysInMonth(startDate);
 if(wholeMonth&&config.monthlyHouseRevenueTarget)return{target:config.monthlyHouseRevenueTarget,rule:"Monthly management target"};
 if(config.dailyHouseRevenueTarget)return{target:round(config.dailyHouseRevenueTarget*days),rule:`Daily target × ${days} days`};
 if(config.monthlyHouseRevenueTarget){const target=dates.reduce((sum,date)=>sum+config.monthlyHouseRevenueTarget!/daysInMonth(date),0);return{target:round(target),rule:"Monthly target prorated by selected days"};}
 if(config.weeklyHouseRevenueTarget)return{target:round(config.weeklyHouseRevenueTarget/7*days),rule:"Weekly target prorated by selected days"};
 return{target:upliftTarget(lastYear,config.houseRevenueUpliftPct),rule:`LY +${config.houseRevenueUpliftPct}%`};
}

export function financialPeriodTargetRows(actual:FinancialPeriodFact,lastYear:FinancialPeriodFact,config:FinancialTargetConfig):FinancialPeriodTargetRow[]{
 const house=configuredHouseTarget(config,actual.startDate,actual.endDate,lastYear.revenue.houseRevenue);
 return[
  {key:"adr",label:"Cloudbeds Blended ADR",actual:actual.rooms.adr,lastYear:lastYear.rooms.adr,changePct:percentChange(actual.rooms.adr,lastYear.rooms.adr),target:upliftTarget(lastYear.rooms.adr,config.adrUpliftPct),targetRule:`LY +${config.adrUpliftPct}%`,kind:"money"},
  {key:"revpar",label:"Blended Property RevPAR",actual:actual.rooms.revpar,lastYear:lastYear.rooms.revpar,changePct:percentChange(actual.rooms.revpar,lastYear.rooms.revpar),target:upliftTarget(lastYear.rooms.revpar,config.revparUpliftPct),targetRule:`LY +${config.revparUpliftPct}%`,kind:"money"},
  {key:"occupancy",label:"Property occupancy",actual:actual.rooms.occupancyPct,lastYear:lastYear.rooms.occupancyPct,changePct:percentChange(actual.rooms.occupancyPct,lastYear.rooms.occupancyPct),target:pointTarget(lastYear.rooms.occupancyPct,config.occupancyUpliftPts),targetRule:`LY ${config.occupancyUpliftPts>=0?"+":""}${config.occupancyUpliftPts} pts`,kind:"percent"},
  {key:"roomRevenue",label:"Room revenue",actual:actual.revenue.roomRevenue,lastYear:lastYear.revenue.roomRevenue,changePct:percentChange(actual.revenue.roomRevenue,lastYear.revenue.roomRevenue),target:upliftTarget(lastYear.revenue.roomRevenue,config.roomRevenueUpliftPct),targetRule:`LY +${config.roomRevenueUpliftPct}%`,kind:"money"},
  {key:"houseRevenue",label:"House revenue",actual:actual.revenue.houseRevenue,lastYear:lastYear.revenue.houseRevenue,changePct:percentChange(actual.revenue.houseRevenue,lastYear.revenue.houseRevenue),target:house.target,targetRule:house.rule,kind:"money"},
 ];
}
