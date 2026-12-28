import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,it,expect} from 'vitest';
import {InspectionDaySummary} from '@/components/InspectionDaySummary';
import {TurnoverProgressCard} from '@/components/TurnoverProgressCard';
import type {DailyInspectionSummary} from '@/domain/staff-overview';

const date='2026-12-03',asOf=date+'T20:00:00Z';
const summary=(completed=3,awaiting=2):DailyInspectionSummary=>({date,completed:{state:'CURRENT',data:completed,asOf,source:'Saved complete inspection records'},awaiting:{state:'CURRENT',data:awaiting,asOf,source:'Current queue'}});
const html=(value:DailyInspectionSummary|undefined,extra:Partial<React.ComponentProps<typeof InspectionDaySummary>>={})=>renderToStaticMarkup(<InspectionDaySummary date={date} summary={value} testId="summary" now={Date.parse(asOf)} {...extra}/>);

describe('inspection-only card truth',()=>{
 it('shows dynamic saved and awaiting counts for the same operating date, without turnover stages',()=>{
  const text=html(summary());expect(text).toContain('Counts each verified bed separately');expect(text).not.toContain('12-check');expect(text).toContain('3 inspections completed today');expect(text).toContain('2 beds awaiting inspection');expect(text).toContain(date);expect(text).not.toContain('14 inspections');expect(text).not.toContain('READY');expect(text).not.toContain('progressbar');
 });
 it('says no beds awaiting only on confirmed zero, and handles singular counts',()=>{
  expect(html(summary(1,0))).toContain('1 inspection completed today');expect(html(summary(1,0))).toContain('No beds awaiting inspection');expect(html(summary(0,1))).toContain('1 bed awaiting inspection');
 });
 it.each(['RESTRICTED','UNAVAILABLE','INCOMPLETE'] as const)('does not use a count marked %s even if a number is supplied',state=>{
  const value=summary();value.completed.state=state;value.awaiting.state=state;const text=html(value);expect(text).toContain('Saved inspection count unavailable');expect(text).toContain('Awaiting inspection count unconfirmed');expect(text).not.toContain('3 inspections');expect(text).not.toContain('No beds awaiting');
 });
 it('does not turn a legacy missing field, wrong day or unconfirmed day into zero',()=>{
  for(const text of [html(undefined),html({...summary(),date:'2026-12-02'}),html(summary(),{date:undefined})]){expect(text).toContain('Saved inspection count unavailable');expect(text).toContain('Awaiting inspection count unconfirmed');expect(text).not.toContain('No beds awaiting');}
 });
 it('distinguishes pending and retained facts from current queue availability, preserving original clocks',()=>{
  const value=summary(3,0),before=JSON.stringify(value),pending=html(value,{pending:true});expect(pending).toContain('Reading saved inspections');expect(pending).not.toContain('3 inspections');
  const retained=html(value,{retained:true});expect(retained).toContain('Last confirmed · 3 inspections completed today');expect(retained).toContain('Awaiting inspection count unconfirmed · last confirmed 0');expect(retained).not.toContain('No beds awaiting');expect(JSON.stringify(value)).toBe(before);
 });
 it.each([-1,NaN,1.5])('does not display malformed count %s as a fact',value=>{const text=html(summary(value,value));expect(text).toContain('unavailable');expect(text).toContain('unconfirmed')});
 it('expires queue evidence without erasing saved inspections or showing a false empty queue',()=>{
  const value=summary(3,0);expect(html(value,{now:Date.parse(asOf)+300000})).toContain('No beds awaiting inspection');
  const expired=html(value,{now:Date.parse(asOf)+300001});expect(expired).toContain('3 inspections completed today');expect(expired).toContain('Awaiting inspection count unconfirmed');expect(expired).not.toContain('No beds awaiting inspection');
 });
 it('stops calling yesterday today at the operating-day boundary without a new response',()=>{
  expect(html(summary(),{now:Date.parse('2026-12-04T12:59:59Z')})).toContain('3 inspections completed today');
  const changed=html(summary(),{now:Date.parse('2026-12-04T13:00:00Z')});expect(changed).toContain('Saved inspection count unavailable');expect(changed).not.toContain('3 inspections completed today');expect(changed).toContain('Operating day unconfirmed');
 });
 it('leaves the separate Housekeeping page turnover card intact',()=>{
  const stats={total:4,waiting:1,cleaning:0,inspection:1,ready:2,atRisk:0,sameDay:0,percent:50};
  const reception=renderToStaticMarkup(<TurnoverProgressCard stats={stats} sourceState="CURRENT" inspections={summary()} inspectionDate={date} now={Date.parse(asOf)}/>);
  const housekeeping=renderToStaticMarkup(<TurnoverProgressCard mode="housekeeping" stats={stats} sourceState="CURRENT" date={date}/>);
  expect(reception).toContain('3 inspections');expect(reception).not.toContain('2 / 4 READY');expect(reception).not.toContain('Cleaning');expect(reception).not.toContain('progressbar');
  expect(housekeeping).toContain('2 / 4 READY');expect(housekeeping).toContain('Cleaning');expect(housekeeping).toContain('Verified turnover progress');expect(housekeeping).not.toContain('inspections completed today');
 });
});
