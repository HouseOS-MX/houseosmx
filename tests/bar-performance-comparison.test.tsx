import {describe,it,expect} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {barPeriodSummary,barPeriodsOverlap} from '@/domain/bar-performance-comparison';
import {BarPerformanceComparison} from '@/components/BarPerformanceComparison';
import {BarPerformanceReportBody} from '@/components/BarPerformanceReport';
import {emptyBarDay,type BarPerformancePeriod} from '@/domain/bar-performance-report';
import {syntheticBarReference} from './helpers/bar-performance-fixture';
const period=(start='2026-11-28',end=start):BarPerformancePeriod=>{const ref=syntheticBarReference();return{propertyId:ref.propertyId,propertyName:'Apapacho',currency:'MXN',startDate:start,endDate:end,generatedAt:'2026-12-03T14:00:00Z',reference:ref,days:ref.days.filter(d=>d.date>=start&&d.date<=end),comparisons:[],archiveRead:'UNAVAILABLE',target:{amount:17000,basis:'CURRENT_RULE_CALENDAR_DAY',historicalEffectiveDatesVerified:false}}};
describe('independent selected Bar Performance periods',()=>{
 it('puts both selected dates first and attributes missing sales to that night, preserving a covered zero on the other',()=>{const a={...period('2026-11-10'),days:[emptyBarDay('2026-11-10')]},b={...period('2026-11-17'),days:[{...emptyBarDay('2026-11-17'),net:0,checks:0}]};const html=renderToStaticMarkup(<BarPerformanceReportBody report={{...a,comparison:b}}/>);expect(html.indexOf('Selected period comparison')).toBeLessThan(html.indexOf('report-kpis'));expect(html).toContain('Night A · 2026-11-10: sales unavailable on 2026-11-10');expect(html).toContain('Night B · 2026-11-17');expect(html).not.toContain('Night B · 2026-11-17: sales unavailable');expect(html).toMatch(/<th scope="row">Service-night sales<\/th><td>Unavailable<\/td><td>[^<]*0\.00<\/td>/);expect(barPeriodSummary(a).sales).toBeNull();expect(barPeriodSummary(b).sales).toBe(0)});
 it('compares the two selected nights, not an automatically substituted stronger night',()=>{const a=period(),b=period('2026-11-21'),html=renderToStaticMarkup(<BarPerformanceComparison first={a} second={b}/>);expect(html).toContain('Night A · 2026-11-28');expect(html).toContain('Night B · 2026-11-21');expect(html).toContain('400.00');expect(html).toContain('1,000.00');expect(html).not.toContain('2026-11-14');expect(barPeriodSummary(a).nights).toBe(1)});
 it('states unequal night counts and uses per-selected-night arithmetic, not the sum or an average of daily tickets',()=>{const a=period('2026-11-20','2026-11-21'),b=period();expect(barPeriodSummary(a)).toMatchObject({nights:2,sales:1200,salesPerNight:600,checks:12,checksPerNight:6,ticket:100});expect(barPeriodSummary(b).salesPerNight).toBe(400);const html=renderToStaticMarkup(<BarPerformanceComparison first={a} second={b}/>);expect(html).toContain('Unequal ranges');expect(html).toContain('2 selected night(s)');expect(html).toContain('1 selected night(s)');expect(html).toContain('600.00')});
 it('retains partial source denominators and unknown full-period totals rather than filling gaps with zero',()=>{const a=period('2026-11-20','2026-11-21');a.days[1]=emptyBarDay('2026-11-21');const s=barPeriodSummary(a);expect(s.sales).toBeNull();expect(s.salesPerNight).toBeNull();expect(s.taps).toBeNull();expect(s.occupancy).toEqual({value:75,covered:1,total:2});expect(s.countryDays).toBe(1);expect(s.weather).toEqual({value:20,covered:6,total:12});expect(renderToStaticMarkup(<BarPerformanceComparison first={a} second={period()}/>)).toContain('1/2 observed')});
 it('keeps observed zero separate from null and avoids zero-check ticket division',()=>{const a=period();a.days[0]={...a.days[0],net:0,checks:0,taps:0};expect(barPeriodSummary(a)).toMatchObject({sales:0,salesPerNight:0,checks:0,ticket:null,taps:0});});
 it('labels overlapping ranges and keeps country/team, planned/actual and outcome distinctions',()=>{const a=period('2026-11-21','2026-11-28'),b=period();expect(barPeriodsOverlap(a,b)).toBe(true);const html=renderToStaticMarkup(<BarPerformanceComparison first={a} second={b}/>);for(const s of['not independent samples','explicit nationality','residence fallback','not distinct people','Actual attendance','not purchases','not a causal finding'])expect(html).toContain(s)});
});

const country=(code:string,name:string,represented:number,nationality=0)=>({code,name,represented,nationality,residenceFallback:represented-nationality,taps:null});
it('aligns countries by code in both directions and keeps the breakdown',()=>{
 const a=period(), b=period('2026-11-21');
 a.days[0].countries=[country('GB','United Kingdom',26,1),country('AU','Australia',15)];
 b.days[0].countries=[country('AU','Australia',21),country('GB','UK',19),country('CA','Canada',1)];
 const render=(first:BarPerformancePeriod,second:BarPerformancePeriod)=>renderToStaticMarkup(<BarPerformanceComparison first={first} second={second}/>);
 const html=render(a,b);
 expect(html).toContain('United Kingdom</th><td>26<small>1 / 25</small></td><td>19<small>0 / 19</small></td><td>-7</td>');
 expect(html).toContain('<td>+6</td>');
 expect(html).toContain('Canada</th><td>0<small>0 / 0</small></td>');
 expect(render(b,a)).toContain('<td>+7</td>');
 expect(render(a,a)).toContain('<td>0</td>');
});
it('keeps absent data unknown and omits the change for partial or unequal ranges',()=>{
 const a=period('2026-11-20','2026-11-21'),b=period();
 const render=()=>renderToStaticMarkup(<BarPerformanceComparison first={a} second={b}/>).split('Guest counts by country')[1].split('</table>')[0];
 expect(render()).toContain('<td>—</td></tr>');
 a.days[0].countries=null;
 expect(render()).toContain('<td>—</td></tr>');
 b.days[0].countries=null;
 expect(render()).toContain('<td>—</td><td>—</td></tr>');
});

describe('staffing and activities by service night',()=>{
 const render=(first:BarPerformancePeriod,second:BarPerformancePeriod)=>renderToStaticMarkup(<BarPerformanceComparison first={first} second={second}/>).split('Planned staffing and activities')[1];
 it('lines up terrace labels, preserves split shifts and distinguishes roles and overnight dates',()=>{
  const a=period(), b=period('2026-11-21');
  const r=a.days[0].roster![0];
  a.days[0].roster=[{...r,position:'Terrace coverage · Nov 28',person:'Early'},{...r,position:'Terrace coverage · Nov 28',person:'Late'}];
  b.days[0].roster=[{...b.days[0].roster![0],position:'Terrace · Nov 21',person:'Other'}];
  const html=render(a,b);
  expect(html.match(/<th scope="row">Terrace<\/th>/g)).toHaveLength(1);
  for(const s of ['Early','Late','Other','ends 2026-11-29','(-1)'])expect(html).toContain(s);
 });
 it('keeps zero apart from unavailable figures and compares attendance only for a matching activity',()=>{
  const a=period(), b=period('2026-11-21');
  Object.assign(a.days[0].events![0],{unique:null,average:0,peak:5});
  Object.assign(b.days[0].events![0],{unique:32,average:3,peak:4,lead:'Host B'});
  const html=render(a,b);
  for(const s of ['<td>Unknown</td><td>32</td>','Host B','Unconfirmed','(+3)','(-1)','View notes'])expect(html).toContain(s);
  b.days[0].events![0].title='Different event';
  expect(render(a,b)).not.toContain('(+3)');
  b.days[0].events!.push({...a.days[0].events![0],title:'Second event'});
  expect(render(a,b)).toContain('Second event');
 });
 it('retains the extra night in unequal ranges and distinguishes missing from empty lists',()=>{
  const a=period('2026-11-20','2026-11-21'), b=period();
  a.days[0].roster=null;a.days[0].events=null;b.days[0].roster=[];b.days[0].events=[];
  const html=render(a,b);
  for(const s of ['Roster history unavailable.','History unavailable','None published','No night','Synthetic Bar Person','Synthetic activity'])expect(html).toContain(s);
  expect(html).not.toContain('bar-count-change');
 });
});
