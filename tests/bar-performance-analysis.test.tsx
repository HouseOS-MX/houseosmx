import {it,expect} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {analyzeNights,analyzePeriods,weeklyBarComparison} from '@/domain/bar-night-analysis';
import {emptyBarDay,type BarReportDay,type BarPerformancePeriod} from '@/domain/bar-performance-report';
import {BarNightAnalysis} from '@/components/BarNightAnalysis';
import {syntheticBarReference} from './helpers/bar-performance-fixture';

function fixture(date:string,rows:number[][]){
 const day=emptyBarDay(date);
 day.hours=day.hours.map(h=>{
  const [,net,paid,zero]=rows.find(r=>r[0]===h.hour)??[h.hour,0,0,0];
  return {...h,net,positiveChecks:paid,zeroChecks:zero,checks:paid+zero,products:paid?[{name:'Lager',category:'Beer',net,units:paid+zero,zeroUnits:zero}]:[]};
 });
 day.net=rows.reduce((s,r)=>s+r[1],0);
 day.checks=rows.reduce((s,r)=>s+r[2]+r[3],0);
 return day;
}
const a=()=>fixture('2026-12-03',[[14,3600,35,7],[17,3900,35,6],[19,2100,16,5],[20,2975,28,2],[22,4000,34,4],[23,3087.5,30,3]]);
const b=()=>fixture('2026-12-10',[[14,2800,29,1],[17,3300,30,0],[19,4920,28,3],[20,4880,33,0],[22,3600,30,0],[23,4100,22,0],[0,180,2,0]]);
function period(d:BarReportDay):BarPerformancePeriod{
 const ref=syntheticBarReference();
 return {propertyId:ref.propertyId,propertyName:'Apapacho',currency:'MXN',startDate:d.date,endDate:d.date,generatedAt:ref.capturedAt,reference:ref,days:[d],comparisons:[],archiveRead:'AVAILABLE',target:{amount:17000,basis:'CURRENT_RULE_CALENDAR_DAY',historicalEffectiveDatesVerified:false}};
}
const html=(x:BarReportDay,y:BarReportDay)=>renderToStaticMarkup(<BarNightAnalysis first={period(x)} second={period(y)}/>);
it('separates zero tickets, reconciles effects and follows selection order',()=>{
 const r=analyzeNights(a(),b())!;
 expect(r).toMatchObject({delta:4117.5,checksA:{paid:178,zero:27},checksB:{paid:174,zero:4},strongest:{hour:19,delta:4725}});
 expect(r.volume!+r.ticketImpact!).toBeCloseTo(r.delta);
 expect(r.checksB!.ticket).toBeCloseTo(136.67);
 expect(html(a(),b())).toContain('4,117.50 more');
 expect(analyzeNights(b(),a())).toMatchObject({delta:-4117.5,strongest:{hour:19,delta:-4725}});
 expect(html(b(),a())).toContain('4,117.50 less');
});
it('excludes missing product hours symmetrically and keeps header totals',()=>{
 const x=a(),y=b();
 y.hours.find(h=>h.hour===0)!.products=null;
 x.hours.find(h=>h.hour===19)!.products=null;
 expect(analyzeNights(x,y)).toMatchObject({delta:4117.5,missing:2,unmatchedA:2100,unmatchedB:5100,gapA:0,gapB:0});
 expect(html(x,y)).toContain('excludes 2 hours');
});
it('ranks both directions, excludes zero units and leaves any residual unallocated',()=>{
 const x=a(),y=b();
 y.hours.find(h=>h.hour===19)!.products=[{name:'Spritz',category:'Cocktails',units:33,zeroUnits:5,net:4900}];
 expect(analyzeNights(x,y)).toMatchObject({gapB:20,up:[{name:'Spritz',delta:4900,after:{units:28}}],down:[{name:'Lager',delta:-802.5}]});
 expect(html(x,y)).toContain('unallocated');
});
it('handles zero bases, same dates and incomplete hours without inventing comparisons',()=>{
 const x=fixture('2026-12-01',[]);
 expect(html(x,x)).toContain('two different nights');
 expect(html(x,b())).not.toMatch(/NaN|Infinity|more \(/);
 expect(html(x,fixture('2026-12-02',[]))).toContain('Sales were equal');
 x.hours[2].net=null;
 expect(analyzeNights(x,b())).toBeNull();
 expect(html(a(),emptyBarDay('2026-12-12'))).toContain('complete hourly sales');
});
it('compares across midnight and withholds an unreliable paying average',()=>{
 const y=fixture('2026-12-02',[[23,130,1,1],[0,200,2,0]]);
 y.hours.find(h=>h.hour===0)!.positiveChecks=null;
 expect(analyzeNights(fixture('2026-12-01',[]),y)).toMatchObject({strongest:{hour:23,delta:330},checksB:null,volume:null});
});

function range(...days:BarReportDay[]):BarPerformancePeriod{
 return {...period(days[0]),endDate:days.at(-1)!.date,days};
}
const rangeHtml=(first:BarPerformancePeriod,second:BarPerformancePeriod)=>renderToStaticMarkup(<BarNightAnalysis first={first} second={second}/>);
it('uses completed weekdays across month boundaries and the CDMX 07:00 cutoff',()=>{
 expect(weeklyBarComparison(new Date('2026-12-11T13:00:00Z'))).toEqual({start:'2026-12-07',end:'2026-12-10',previousStart:'2026-11-30',previousEnd:'2026-12-03'});
 expect(weeklyBarComparison(new Date('2026-12-11T12:59:59Z')).end).toBe('2026-12-09');
 expect(weeklyBarComparison(new Date('2026-12-14T13:00:00Z'))).toEqual({start:'2026-12-07',end:'2026-12-13',previousStart:'2026-11-30',previousEnd:'2026-12-06'});
});
it('pools checks, matches weekdays and includes after-midnight sales',()=>{
 const first=range(fixture('2026-12-01',[[23,100,1,1]]),fixture('2026-12-02',[[0,300,6,2]]));
 const second=range(fixture('2026-12-08',[[0,600,4,0]]),fixture('2026-12-09',[[23,400,2,0]]));
 const r=analyzePeriods(first,second)!;
 expect(r).toMatchObject({delta:600,perNight:false,checksA:{paid:7,zero:3},checksB:{paid:6,zero:0},bigDay:{delta:500},strongest:{hour:23,delta:600}});
 expect(r.checksA!.ticket).toBeCloseTo(400/7);
 expect(r.up[0]).toMatchObject({name:'Lager',before:{units:7},after:{units:6},delta:600});
 expect(rangeHtml(first,second)).toContain('Period B sold MX$600 more');
 expect(analyzePeriods(second,first)?.delta).toBe(-600);
});
it('uses nightly rates for unequal lengths and matched product hours',()=>{
 const first=range(fixture('2026-12-01',[[19,100,1,1]]),fixture('2026-12-02',[[19,300,6,2]]));
 const second=range(fixture('2026-12-08',[[19,250,1,0]]));
 const r=analyzePeriods(first,second)!;
 expect(r).toMatchObject({perNight:true,delta:50,checksA:{paid:3.5,zero:1.5},salesA:200,finishedA:5,strongest:{delta:50},bigDay:null});
 expect(r.checksA!.ticket).toBeCloseTo(400/7);
 expect(r.volume!+r.ticketImpact!).toBeCloseTo(50);
 expect(r.categories[0].delta).toBe(50);
 expect(r.up[0].before.units).toBe(3.5);
 expect(rangeHtml(first,second)).toContain('MX$50 more per night');
 first.days[1].hours.find(h=>h.hour===19)!.products=null;
 expect(analyzePeriods(first,second)).toMatchObject({missing:1,unmatchedA:200,unmatchedB:250,up:[],delta:50});
});
it('keeps incomplete nights unknown and marks overlap or identical selections',()=>{
 const first=range(fixture('2026-12-01',[]),fixture('2026-12-02',[]));
 expect(rangeHtml(first,first)).toContain('two different periods');
 expect(rangeHtml(first,range(first.days[0]))).toContain('periods overlap');
 expect(analyzePeriods({...first,days:first.days.slice(0,1)},range(a()))).toBeNull();
 first.days[1].hours.pop();
 expect(rangeHtml(first,range(a()))).toContain('complete hourly sales for both periods');
});
it('distinguishes all checks from paying checks and uses dated guest totals',()=>{
 const first=a(),second=b();
 first.guests=107;second.guests=109;
 const body=html(first,second);
 for(const figure of ['95.91','110.46','133.6','136.67','183.76','218.17','4,725'])expect(body).toContain(figure);
 expect(body).toContain('Average including zero-peso checks');
 expect(body).toContain('Average paying check');
 expect(body).toContain('23 of the 27 fewer checks');
});

it('breaks a tie in favor of a displayed time band',()=>{
 const x=fixture('2026-12-01',[[19,100,1,1]]),y=fixture('2026-12-02',[[19,300,6,2]]);
 expect(analyzeNights(x,y)?.strongest).toMatchObject({hour:19,delta:200});
});
