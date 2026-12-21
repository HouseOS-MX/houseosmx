import {describe,it,expect} from 'vitest';
import {barReportDaily,dailyColumns,dailyValues} from '@/domain/bar-report-daily';
const day=(date:string,netSales:number)=>({date,netSales,grossSales:netSales+200,discounts:200,finishedOrders:5,itemsSold:9,sourceState:"CLOSED" as const});
describe('Bar Report daily summary',()=>{
  it('uses net sales and the target of each selected date, even across a goal change',()=>{
    const rows=barReportDaily('2026-12-20','2026-12-21',[day('2026-12-21',7500),day('2026-12-20',18700),day('2026-12-22',400)]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({weekday:'Sun',goal:17000,reachedPct:110,remaining:0,averageOrder:3740});
    expect(rows[1]).toMatchObject({weekday:'Mon',goal:15000,reachedPct:50,remaining:7500});
    expect(dailyValues(rows[1])).toEqual(['2026-12-21',7500,7700,200,5,9,'Mon',15000,50,7500,1500,'CLOSED']);
    expect(dailyValues(rows[1])).toHaveLength(dailyColumns.length);
  });
  it('keeps absent and incomplete days distinct from confirmed zero sales',()=>{
    const rows=barReportDaily('2026-12-14','2026-12-16',[{...day('2026-12-14',0),finishedOrders:0},{...day('2026-12-16',6000),sourceState:'INCOMPLETE'}]);
    expect(rows[0]).toMatchObject({reachedPct:0,remaining:17000,averageOrder:null});
    expect(rows[1]).toMatchObject({date:'2026-12-15',netSales:null,goal:17000,remaining:null,reachedPct:null,sourceState:'UNAVAILABLE'});
    expect(rows[2]).toMatchObject({netSales:6000,reachedPct:null,remaining:null});
  });
  it('keeps cents, uses a single day and covers long ranges without inventing sales',()=>{
    const date='2026-12-21';
    expect(barReportDaily(date,date,[day(date,14999.99)])[0]).toMatchObject({reachedPct:99.9,remaining:0.01});
    expect(barReportDaily(date,date,[day(date,15000)])[0]).toMatchObject({reachedPct:100,remaining:0});
    expect(barReportDaily('2026-10-01',date,[])).toHaveLength(82);
    expect(barReportDaily('',date,[])).toEqual([]);
  });
});
