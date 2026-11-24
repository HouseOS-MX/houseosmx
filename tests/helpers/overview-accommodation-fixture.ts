import {buildFilteredAccommodation,type FilteredAccommodationFacts} from '@/domain/accommodation-performance';
import type {OverviewSavedManagement} from '@/domain/overview-historical-revenue';

export const overviewDate='2026-10-21',overviewYesterday='2026-10-20',overviewPropertyId='8335835769864192';
export const overviewDorm:FilteredAccommodationFacts={revenue:10001.23,soldAccommodations:17,rate:10001.23/17,occupancyPct:27.87,sourceCapacity:61};
export const overviewPrivate:FilteredAccommodationFacts={revenue:2345.67,soldAccommodations:3,rate:781.89,occupancyPct:42.86,sourceCapacity:7};
export function overviewAccommodation(date=overviewDate,d:FilteredAccommodationFacts|null=overviewDorm,p:FilteredAccommodationFacts|null=overviewPrivate){
 return buildFilteredAccommodation({scope:{propertyId:overviewPropertyId,startDate:date,endDate:date,currency:'MXN'},serviceState:date===overviewDate?'OPEN':'CLOSED',asOf:'2026-10-21T17:00:00Z',retrievedAt:'2026-10-21T17:01:00Z',dorm:d,private:p});
}
export function overviewAccommodationPayload(){return {ok:true,today:overviewAccommodation(),yesterday:overviewAccommodation(overviewYesterday,{...overviewDorm,revenue:12345.67,rate:12345.67/17},{...overviewPrivate,revenue:3456.78,rate:1152.26})};}
export const overviewManagement={ok:true,currency:'MXN',yesterday:{date:overviewYesterday,status:'LIVE',collected:11000,refunds:20,totalRevenue:13000,roomRevenue:12000,occupancyPct:50,adr:500,revpar:250}};
// The Overview projection has independent historical provenance; the legacy
// management fixture above remains unchanged for its other consumers.
export const overviewSavedManagement:OverviewSavedManagement={...overviewManagement,ok:true,sync:{syncedAt:'2026-10-21T18:00:00Z',freshness:'LIVE'},historicalRevenue:{
 totalRevenue:{value:13000,snapshotAt:'2026-10-21T17:00:00Z',state:'CONFIRMED',source:'DAILY_FINANCIAL_REPORT',partial:false,reason:''},
 roomRevenue:{value:12000,snapshotAt:'2026-10-21T17:00:00Z',state:'CONFIRMED',source:'DAILY_FINANCIAL_REPORT',partial:false,reason:''},
}};
export const overviewFinance={ok:true,date:overviewDate,accounting:{status:'LIVE',message:'Synthetic accounting'},revenueReporting:{status:'LIVE',today:{adr:800,revpar:400},forecastToday:{roomRevenue:14000}},financial:{currency:'MXN',collected:9000,refunds:100,netCollected:8900}};
export function overviewFinanceProjection(collected:number|null=9000,forecast:number|null=14000,reason=''){
 const confirmedAt='2026-10-21T17:58:00Z',base={date:overviewDate,lastAttemptAt:confirmedAt,reason};
 return{ok:true as const,schemaVersion:1 as const,propertyId:overviewPropertyId,date:overviewDate,currency:'MXN',collections:{...base,basis:'TRANSACTION_WINDOW' as const,value:collected===null?null:{currency:'MXN',collected,refunds:100,netCollected:collected-100},confirmedAt:collected===null?null:confirmedAt,outcome:collected===null?'UNAVAILABLE' as const:'CONFIRMED' as const,state:collected===null?'UNAVAILABLE' as const:'CURRENT' as const},forecast:{...base,basis:'DATED_ROOM_FORECAST' as const,value:forecast,confirmedAt:forecast===null?null:confirmedAt,outcome:forecast===null?'UNAVAILABLE' as const:'CONFIRMED' as const,state:forecast===null?'UNAVAILABLE' as const:'CURRENT' as const,reason:forecast===null?'The saved Cloudbeds snapshot contains no usable room-revenue forecast for this date.':''},comparison:{adr:800,revpar:400,confirmedAt}};
}
export const overviewParrot={ok:true,source:'parrot',date:overviewYesterday,asOf:'2026-10-21T17:00:00Z',freshness:'LIVE',summary:{revenue:1234,finishedOrders:10}};
