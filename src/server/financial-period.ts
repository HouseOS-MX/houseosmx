import {aggregateFinancialPeriod,type FinancialPeriodFact} from "@/domain/financial-period";
import {mapWithConcurrency,previousYearPeriod,reportingDates} from "@/domain/reporting-period";
import {getDailyFinancialFact} from "@/server/financial-history";
import {getAccommodationPerformance} from "@/server/accommodation-performance";

export async function getFinancialPeriod(startDate:string,endDate:string):Promise<FinancialPeriodFact>{
 const dates=reportingDates(startDate,endDate);
 const [results,accommodation]=await Promise.all([mapWithConcurrency(dates,4,date=>getDailyFinancialFact(date)),getAccommodationPerformance(startDate,endDate)]);
 return {...aggregateFinancialPeriod(results.map(result=>result.data),startDate,endDate),accommodation};
}

export async function getFinancialPeriodComparison(startDate:string,endDate:string){
 const lastYearPeriod=previousYearPeriod(startDate,endDate);
 const [actual,lastYear]=await Promise.all([getFinancialPeriod(startDate,endDate),getFinancialPeriod(lastYearPeriod.startDate,lastYearPeriod.endDate)]);
 return{actual,lastYear,lastYearStartDate:lastYearPeriod.startDate,lastYearEndDate:lastYearPeriod.endDate};
}
