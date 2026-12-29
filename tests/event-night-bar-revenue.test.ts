import React,{createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import TestRenderer,{act} from 'react-test-renderer';
import {describe,expect,it} from 'vitest';
import {EventResultsPanel} from '@/components/EventResultsPanel';
import {eventBarServiceDate,eventNightPerformance,type EventNightBarRevenue} from '@/domain/event-night-bar-revenue';
import {measureActual,measureActualFact,measureVariance,plannedNightBarTarget} from '@/domain/event-execution-plan';
import type {CalendarEvent,EventPlan,EventActualFact} from '@/domain/tools';

const at='2026-10-02T13:15:00Z';
const fact=(value:number):EventActualFact=>({value,verification:'VERIFIED_SOURCE',source:'Parrot closed report',recordedAt:at,revenueSalesBasis:'NET_FINISHED_ORDER_SALES'});
const night=(value=12340):EventNightBarRevenue=>({serviceDate:'2026-10-01',state:'VERIFIED_SOURCE',basis:'NET_FINISHED_ORDER_SALES',explanation:'Complete service date 00:00–23:59 America/Mexico_City; whole Bar day.',fact:fact(value)});
const event=(patch:Partial<CalendarEvent>={}):CalendarEvent=>({id:'e',title:'Activity',type:'ACTIVITY',date:'2026-10-01',start:'19:30',end:'23:00',location:'Bar',owner:'Activities',status:'PUBLISHED',guestFacing:true,...patch});
const plan=():EventPlan=>({id:'p',eventId:'e',status:'PUBLISHED',intention:'Welcome',guestPromise:'Welcome',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'',performance:{eventRevenue:888,facts:{FULL_NIGHT_BAR_REVENUE:{...fact(15000),revenueSalesBasis:undefined},EVENT_ATTRIBUTED_BAR_REVENUE:fact(2340)}},successMeasures:[{id:'night',name:'Nightly target',unit:'MXN',metric:'eventRevenue',measurementScope:'FULL_NIGHT_BAR',numerator:'FULL_NIGHT_BAR_REVENUE',target:12000,actual:999999,explanation:'Compared with the approved target'}]});
const headline=(s:string)=>s.split('aria-label="Whole-night Bar performance"')[1].split('</section>')[0];
const html=(p=plan(),n:EventNightBarRevenue|null=night(),editable=false)=>renderToStaticMarkup(createElement(EventResultsPanel,{plan:p,nightBarRevenue:n??undefined,editable}));

describe('Field B nightly Bar result',()=>{
 it('puts the clear nightly label and net basis before event attribution and attendance',()=>{const s=html();expect(s).toContain('BAR REVENUE FOR THE NIGHT');expect(s).toContain('FULL-NIGHT BAR REVENUE');expect(s).toContain('NET FINISHED-ORDER SALES');expect(s.indexOf('BAR REVENUE FOR THE NIGHT')).toBeLessThan(s.indexOf('EVENT-ATTRIBUTED BAR REVENUE'));expect(s.indexOf('EVENT-ATTRIBUTED BAR REVENUE')).toBeLessThan(s.indexOf('Unique event participants'));expect(s).not.toContain('Gross revenue')});
 it('uses the full-night source value while retaining a distinct attributed value',()=>{const p=eventNightPerformance(plan().performance,night());expect(p.facts?.FULL_NIGHT_BAR_REVENUE?.value).toBe(12340);expect(p.facts?.EVENT_ATTRIBUTED_BAR_REVENUE?.value).toBe(2340);expect(html()).toContain('$12,340');expect(html()).toContain('$2,340')});
 it('never infers attribution from a night total or legacy revenue',()=>{const p=plan();delete p.performance!.facts!.EVENT_ATTRIBUTED_BAR_REVENUE;const effective=eventNightPerformance(p.performance,night());expect(measureActual({...p.successMeasures![0],numerator:'EVENT_ATTRIBUTED_BAR_REVENUE'},effective)).toBeUndefined();expect(html(p)).toContain('Only revenue explicitly attributed')});
 it('uses the identical fact for headline, full-night target actual and provenance',()=>{const p=plan(),n=night(),effective=eventNightPerformance(p.performance,n),m=p.successMeasures![0];expect(effective.facts?.FULL_NIGHT_BAR_REVENUE).toBe(n.fact);expect(measureActualFact(m,effective)).toBe(n.fact);expect(measureActual(m,effective)).toBe(12340);expect(measureVariance(m.target,measureActual(m,effective))).toBe(340);const s=html(p,n);for(const text of ['Target','Actual','Variance','+$340','Parrot closed report',at,'Compared with the approved target'])expect(s).toContain(text)});
 it('shows verified source and complete service-date provenance without manual re-entry',()=>{const s=html(plan(),night(),true);expect(s).toContain('VERIFIED SOURCE');expect(s).toContain('America/Mexico_City');expect(s).toContain('00:00–23:59');expect(s).not.toContain('aria-label="BAR REVENUE FOR THE NIGHT value"');expect(s).not.toContain('aria-label="Nightly target actual"')});
 it('preserves a verified explicit zero and the correct negative variance',()=>{const n=night(0),p=plan(),effective=eventNightPerformance(p.performance,n);expect(measureActual(p.successMeasures![0],effective)).toBe(0);expect(measureVariance(12000,0)).toBe(-12000);expect(html(p,n)).toContain('$0.00');expect(html(p,n)).toContain('-$12,000')});
 it('leaves missing and unavailable truth unknown rather than using legacy or unverified values',()=>{const p=plan();p.performance!.facts!.FULL_NIGHT_BAR_REVENUE={value:456,verification:'UNKNOWN'};const n:EventNightBarRevenue={...night(),state:'UNKNOWN',fact:undefined,explanation:'Canonical source unavailable'};expect(measureActual(p.successMeasures![0],eventNightPerformance(p.performance,n))).toBeUndefined();expect(html(p,n)).toContain('Canonical source unavailable')});
 it('does not relabel a recorded gross or unspecified sales basis as a nightly net Actual',()=>{for(const basis of ['GROSS_BEFORE_DISCOUNTS',undefined] as const){const p=plan();p.performance!.facts!.FULL_NIGHT_BAR_REVENUE={...fact(15000),revenueSalesBasis:basis};expect(measureActual(p.successMeasures![0],eventNightPerformance(p.performance))).toBeUndefined();const s=html(p,null);expect(s).toContain('Recorded value:');expect(s).toContain('SALES BASIS NOT CONFIRMED');expect(s).not.toContain('NET FINISHED-ORDER SALES');expect(p.performance!.facts!.FULL_NIGHT_BAR_REVENUE.value).toBe(15000)}});
 it('supports a verified manual net fact when a canonical report cannot be established',()=>{const p=plan();p.performance!.facts!.FULL_NIGHT_BAR_REVENUE={...fact(2500),verification:'VERIFIED_MANUAL',actor:'Event lead',source:'Verified close ledger'};const n:EventNightBarRevenue={...night(),state:'UNKNOWN',fact:undefined,explanation:'Exact night unavailable'};expect(measureActual(p.successMeasures![0],eventNightPerformance(p.performance,n))).toBe(2500);expect(html(p,n)).toContain('VERIFIED MANUAL');expect(html(p,n,true)).toContain('Nightly Bar sales basis')});
 it('projects source truth without migrating any stored fact, legacy history, planning or debrief',()=>{const p=plan(),before=JSON.stringify(p);eventNightPerformance(p.performance,night());html(p);expect(JSON.stringify(p)).toBe(before);expect(p.performance?.eventRevenue).toBe(888);expect(p.performance?.facts?.FULL_NIGHT_BAR_REVENUE?.value).toBe(15000);expect(p.successMeasures?.[0].actual).toBe(999999)});
 it('keeps planning, debrief and stored history unchanged while editing result explanations',()=>{const p=plan();let changed:EventPlan|undefined;let renderer:TestRenderer.ReactTestRenderer;act(()=>{renderer=TestRenderer.create(createElement(EventResultsPanel,{plan:p,nightBarRevenue:night(),editable:true,onChange:next=>{changed=next}}))});const input=renderer!.root.findAllByType('textarea').find(row=>row.props.placeholder==='Explain the result or why the actual is still unknown.')!;act(()=>input.props.onChange({target:{value:'New explanation'}}));expect(changed?.performance).toEqual(p.performance);expect(changed?.debrief).toEqual(p.debrief);expect(changed?.successMeasures?.[0]).toEqual({...p.successMeasures![0],explanation:'New explanation'});act(()=>renderer!.unmount())});
 it('maps the dated Bar calendar day without inventing or correcting Activity times',()=>{for(const patch of [{},{start:'TBD',end:'00:00'},{end:'02:00',endDate:'2026-10-02'},{endDate:'2026-10-03'},{start:'27:00'},{start:undefined}] as Partial<CalendarEvent>[]){const occurrence=event(patch),before=JSON.stringify(occurrence);expect(eventBarServiceDate(occurrence)).toBe('2026-10-01');expect(JSON.stringify(occurrence)).toBe(before);}for(const patch of [{date:'2026-02-30'},{date:'2026-99-99'},{type:'SPECIAL_DATE'}] as Partial<CalendarEvent>[])expect(eventBarServiceDate(event(patch))).toBeNull()});
 it('uses the full-night planning target and variance without rewriting saved data',()=>{const p=plan(),before=JSON.stringify(p),s=html(p);expect(s).toContain('Brief target');expect(s).not.toContain('$17,000');expect(s).toContain('Whole-night net sales');expect(s).toContain('Variance vs nightly target');expect(headline(s)).toContain('+$340');expect(headline(s)).toContain('$12,000');expect(JSON.stringify(p)).toBe(before)});
 it('keeps the reported night, event attribution and legacy planning target independent',()=>{const p=plan();p.successMeasures=[{id:'legacy',name:'Bar revenue',unit:'MXN',metric:'eventRevenue',target:15000,explanation:''}];p.performance!.facts!.EVENT_ATTRIBUTED_BAR_REVENUE=fact(13350);const before=JSON.stringify(p),s=html(p,night(21160));expect(s).toContain('$21,160');expect(s).toContain('+$4,160');expect(s).toContain('$13,350');expect(s).toContain('$15,000');expect(s).toContain('-$1,650');expect(s).toContain('No revenue basis was saved with this historical target');expect(s).toContain('existing event-attributed calculation is retained');expect(measureActual(p.successMeasures![0],eventNightPerformance(p.performance,night(21160)))).toBe(13350);expect(JSON.stringify(p)).toBe(before)});
 it('does not turn unknown nightly sales into zero or a target result',()=>{const p=plan();delete p.performance!.facts!.FULL_NIGHT_BAR_REVENUE;const n:EventNightBarRevenue={...night(),state:'UNKNOWN',fact:undefined,explanation:'Partial coverage · no complete night'};const s=html(p,n);const comparator=s.slice(s.indexOf('aria-label="Whole-night Bar performance"'),s.indexOf('</section>',s.indexOf('aria-label="Whole-night Bar performance"')));expect(comparator).toContain('$12,000');expect(comparator.match(/Unknown/g)).toHaveLength(2);expect(comparator).not.toContain('$0');expect(s).toContain('Partial coverage');expect(s).toContain('$2,340')});
 it('shows a confirmed zero as zero and preserves the full negative nightly variance',()=>{const s=html(plan(),night(0));expect(s).toContain('$0.00');expect(headline(s)).toContain('-$12,000')});
 it('does not substitute the nightly total into an explicitly event-attributed target',()=>{const p=plan();p.successMeasures![0]={...p.successMeasures![0],numerator:'EVENT_ATTRIBUTED_BAR_REVENUE',measurementScope:'OCCURRENCE'};expect(measureActual(p.successMeasures![0],eventNightPerformance(p.performance,night(21160)))).toBe(2340);const s=html(p,night(21160));expect(s).toContain('Saved planning target · event-attributed Bar revenue');expect(s).not.toContain('No revenue basis was saved')});
 it('uses the saved NYE pesos target, even while the Bar source loads, and isolates the next brief on the same date',()=>{
  const p=plan(),m=p.successMeasures![0],serviceDate='2026-12-31';
  Object.assign(m,{name:'Bar revenue',target:123000,unit:'pesos'});
  const before=JSON.stringify(p),n={...night(126000),serviceDate};
  const loading=renderToStaticMarkup(createElement(EventResultsPanel,{plan:p,eventDate:serviceDate,editable:false}));
  expect(headline(loading)).toContain('$123,000.00');expect(headline(loading)).not.toContain('$24,000');
  const results=html(p,n);expect(headline(results)).toContain('$123,000.00');expect(headline(results)).toContain('+$3,000.00');
  expect(results.match(/\+\$3,000.00/g)).toHaveLength(2);expect(results).not.toContain('$24,000');
  const second=plan();second.successMeasures![0].target=17000;
  expect(headline(html(second,n))).toContain('$17,000.00');
  expect(headline(html({...second,successMeasures:[]},n))).toContain('$24,000.00');
  expect(JSON.stringify(p)).toBe(before);
 });
 it('never promotes an attributed or unrelated manual measure into the nightly target',()=>{
  const p=plan(),base=p.successMeasures![0];
  const attributed={...base,numerator:'EVENT_ATTRIBUTED_BAR_REVENUE' as const},manual={...base,metric:'manual' as const};
  const results=headline(html({...p,successMeasures:[attributed,{...manual,id:'m'}]},{...night(),serviceDate:'2026-12-31'}));
  expect(results).toContain('$24,000.00');expect(results).toContain('-$11,660.00');
  expect(plannedNightBarTarget([{...base,numerator:undefined,target:0}])).toEqual({source:'brief',target:0});
  expect(plannedNightBarTarget([{...base,target:undefined}])).toEqual({source:'daily'});
 });
 it('accepts equal whole-night targets once, flags conflicts and keeps variance unknown when a target needs review',()=>{
  const p=plan(),base=p.successMeasures![0],duplicate={...base,id:'second'};
  expect(plannedNightBarTarget([base,duplicate])).toEqual({source:'brief',target:12000});
  for(const other of [{...duplicate,target:16000},{...duplicate,unit:'USD'},{...duplicate,target:-5},{...duplicate,target:Infinity}]){
   expect(plannedNightBarTarget([base,other])).toEqual({source:'review'});
  }
  const results=headline(html({...p,successMeasures:[base,{...duplicate,target:16000}]}));
  expect(results).toContain('Review full-night targets in Event Builder');expect(results).not.toContain('$17,000');
  expect(results.match(/Unknown/g)).toHaveLength(2);expect(results).toContain('$12,340.00');
 });
});
