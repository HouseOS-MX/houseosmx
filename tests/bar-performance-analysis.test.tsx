import {it,expect} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {analyzeNights} from '@/domain/bar-night-analysis';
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
 expect(html(a(),b())).toContain('4,117.5 more');
 expect(analyzeNights(b(),a())).toMatchObject({delta:-4117.5,strongest:{hour:19,delta:-4725}});
 expect(html(b(),a())).toContain('4,117.5 less');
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
