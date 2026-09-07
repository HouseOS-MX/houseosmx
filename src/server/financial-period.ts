import {aggregateFinancialPeriod,type FinancialPeriodFact} from "@/domain/financial-period";
import {mapWithConcurrency,previousYearPeriod,reportingDates} from "@/domain/reporting-period";
import {getDailyFinancialFact} from "@/server/financial-history";

export async function getFinancialPeriod(startDate:string,endDate:string):Promise<FinancialPeriodFact>{
 const dates=reportingDates(startDate,endDate);
 const results=await mapWithConcurrency(dates,4,date=>getDailyFinancialFact(date));
 return aggregateFinancialPeriod(results.map(result=>result.sync.freshness==="STALE"?{...result.data,sources:{cloudbeds:{...result.data.sources.cloudbeds,status:"PARTIAL" as const},parrot:{...result.data.sources.parrot,status:"PARTIAL" as const}}}:result.data),startDate,endDate);
}

export async function getFinancialPeriodComparison(startDate:string,endDate:string){
 const lastYearPeriod=previousYearPeriod(startDate,endDate);
 const [actual,lastYear]=await Promise.all([getFinancialPeriod(startDate,endDate),getFinancialPeriod(lastYearPeriod.startDate,lastYearPeriod.endDate)]);
 return{actual,lastYear,lastYearStartDate:lastYearPeriod.startDate,lastYearEndDate:lastYearPeriod.endDate};
}
