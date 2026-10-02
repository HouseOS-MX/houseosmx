import {buildFilteredAccommodation,type FilteredAccommodationFacts} from '@/domain/accommodation-performance';
import {buildDailyFinancialFact} from '@/domain/financial';
import {defaultFinancialTargetConfig,financialTargetRows,targetPace} from '@/domain/financial-targets';

export const date='2026-10-01',lyDate='2025-10-01',propertyId='8335835769864192';
export const dorm:FilteredAccommodationFacts={revenue:3000,soldAccommodations:10,rate:300,occupancyPct:10,sourceCapacity:100};
export const privateFacts:FilteredAccommodationFacts={revenue:2000,soldAccommodations:2,rate:1000,occupancyPct:33.33,sourceCapacity:6};
export function accommodation(serviceDate=date,d:FilteredAccommodationFacts|null=dorm,p:FilteredAccommodationFacts|null=privateFacts){
 return buildFilteredAccommodation({scope:{propertyId,startDate:serviceDate,endDate:serviceDate,currency:'MXN'},serviceState:serviceDate===date?'OPEN':'CLOSED',asOf:'2026-10-01T18:00:00Z',retrievedAt:'2026-10-01T18:01:00Z',dorm:d,private:p});
}
export function financial(serviceDate=date){
 return {...buildDailyFinancialFact({property:{id:propertyId,name:'Apapacho'},date:serviceDate,asOf:'2026-10-01T18:00:00Z',currency:'MXN',
  cloudbeds:{status:'LIVE',message:'Existing revenue source',roomRevenue:5000,totalRevenue:5100,itemsAndServicesRevenue:100,adjustments:0,occupancyPct:99,adr:999,revpar:888},
  parrot:{status:'LIVE',message:'Existing Bar source',basis:'LIVE_INTRADAY',revenue:600,grossSales:650,discounts:50,orders:6,itemsSold:6,averageOrder:100}
 }),accommodation:accommodation(serviceDate)};
}
export function payload(){
 const actual=financial(),lastYear=financial(lyDate),config={...defaultFinancialTargetConfig};
 return{ok:true,date,lastYearDate:lyDate,actual,lastYear,config,rows:financialTargetRows(actual,lastYear,config),pace:targetPace(config,date),revision:2};
}
