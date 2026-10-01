import {aggregateFinancialPeriod,type FinancialPeriodFact} from "@/domain/financial-period";
import {mapWithConcurrency,previousYearPeriod,reportingDates} from "@/domain/reporting-period";
import {getDailyFinancialFact} from "@/server/financial-history";
import {financialAccommodationReference,getAccommodationPerformance,MAX_ACCOMMODATION_LIVE_DAYS} from "@/server/accommodation-performance";

export async function getFinancialPeriod(startDate:string,endDate:string):Promise<FinancialPeriodFact>{
 const dates=reportingDates(startDate,endDate);
 const results=await mapWithConcurrency(dates,4,date=>getDailyFinancialFact(date));
 const facts=await mapWithConcurrency(results,4,async result=>({...result.data,accommodation:await getAccommodationPerformance(financialAccommodationReference(result),dates.length<=MAX_ACCOMMODATION_LIVE_DAYS)}));
 return aggregateFinancialPeriod(facts,startDate,endDate);
}

export async function getFinancialPeriodComparison(startDate:string,endDate:string){
 const lastYearPeriod=previousYearPeriod(startDate,endDate);
 const [actual,lastYear]=await Promise.all([getFinancialPeriod(startDate,endDate),getFinancialPeriod(lastYearPeriod.startDate,lastYearPeriod.endDate)]);
 return{actual,lastYear,lastYearStartDate:lastYearPeriod.startDate,lastYearEndDate:lastYearPeriod.endDate};
}
