import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {EventCloseoutStatus} from '@/components/EventCloseoutStatus';
import {EventResultsPanel} from '@/components/EventResultsPanel';
import {eventCloseout,eventResultsComplete,debriefProgress} from '@/domain/event-closeout';
import {eventResultBasis,measureActual,measureActualFact,updatePlanningMeasure} from '@/domain/event-execution-plan';
import type {CalendarEvent,EventPlan} from '@/domain/tools';
import {recoveryPlan,recoveryDebrief} from './fixtures/lucha-results-recovery';

const event:CalendarEvent={id:'one',type:'EVENT',date:'2026-12-07',start:'19:00',end:'22:00',location:'Bar',title:'Synthetic quiz',owner:'Event Lead',status:'PUBLISHED',guestFacing:false};
const fact=(value:number,source:string)=>({value,source,verification:'VERIFIED_SOURCE' as const,recordedAt:'2026-12-08T03:00:00Z'});
const saved=():EventPlan=>({...recoveryPlan(),eventId:event.id,debrief:{...recoveryDebrief,improvementOwner:'',improvementOwnerId:undefined},performance:{facts:{
 FULL_NIGHT_BAR_REVENUE:fact(16090,'POS'),EVENT_ATTRIBUTED_BAR_REVENUE:fact(2820,'Event ledger'),
 UNIQUE_EVENT_PARTICIPANTS:fact(30,'Count'),GUESTS_IN_HOUSE:fact(103,'In house')
}}});

describe('Saved event closeout',()=>{
 it.each(['EVENT','ACTIVITY'] as const)('uses verified event facts for %s without changing historical definitions or scoring unlike targets',type=>{
  const plan=saved(),before=structuredClone(plan);
  const close=eventCloseout({...event,type},plan,new Date('2026-12-10'));
  expect(close).toMatchObject({resultsComplete:true,debriefComplete:false,status:'OVERDUE'});
  const [rate,,spend]=plan.successMeasures!.map(eventResultBasis);
  expect(measureActual(rate,plan.performance)).toBeCloseTo(29.1262,3);
  expect(measureActualFact(rate,plan.performance!)).toMatchObject({source:'Count + In house'});
  expect(measureActualFact(spend,plan.performance!)).toMatchObject({value:94,source:'Event ledger + Count'});
  const html=renderToStaticMarkup(<EventResultsPanel plan={plan} editable={false}/>);
  expect(html).toContain('29.1%');
  expect(html).toContain('$94.00 MXN per participant');
  expect(html).toContain('Not comparable');
  expect(html).not.toContain('100.0%');
  expect(plan).toEqual(before);
 });
 it('shows the remaining field and accepts an owner-only completion',()=>{
  const plan=saved();
  const html=renderToStaticMarkup(<EventCloseoutStatus plan={plan} event={event} canEditDebrief/>);
  expect(html).toContain('Saved · 4 of 5');
  expect(html).toContain('href="#event-debrief-improvementOwner"');
  expect(html).not.toContain('>Missing<');
  plan.debrief!.improvementOwner='Assigned person';
  expect(eventCloseout(event,plan,new Date('2026-12-10')).status).toBe('COMPLETE');
  expect(debriefProgress({...plan.debrief!,standardRevisionNeeded:true,standardRevision:''}).missing).toEqual([['standardRevision','Standard revision review note']]);
 });
 it('requires event evidence even with full-night sales and preserves unverified results as partial',()=>{
  const p=saved();
  delete p.performance!.facts!.EVENT_ATTRIBUTED_BAR_REVENUE;
  expect(eventResultsComplete(p)).toBe(false);
  const html=renderToStaticMarkup(<EventCloseoutStatus plan={p} event={event}/>);
  expect(html).toContain('Saved · incomplete');
  expect(html).toContain('Average guest spend');
  expect(html).not.toContain('href="#event-debrief-');
 });
 it('handles a missing definition, zeroes, missing occupancy and unverified inputs',()=>{
  const p=saved(),facts=p.performance!.facts!;
  const basis=eventResultBasis({id:'s',name:'Spend',explanation:'Event spend',metric:'averageGuestSpend',unit:'pesos'});
  expect(measureActual(basis,p.performance)).toBe(94);
  facts.EVENT_ATTRIBUTED_BAR_REVENUE!.value=0;
  expect(eventResultsComplete(p)).toBe(true);
  facts.GUESTS_IN_HOUSE!.value=0;
  expect(eventResultsComplete(p)).toBe(false);
  facts.GUESTS_IN_HOUSE={value:103,verification:'UNKNOWN'};
  expect(eventResultsComplete(p)).toBe(false);
  facts.UNIQUE_EVENT_PARTICIPANTS!.value=0;
  expect(measureActual(basis,p.performance)).toBeUndefined();
 });
 it('defaults new participation targets to occupancy without changing attendance counts',()=>{
  const base={id:'a',name:'Guests',explanation:'Attendance',unit:'people',denominator:'PEAK_ATTENDANCE' as const};
  expect(updatePlanningMeasure(base,{metric:'participationRate'})).toMatchObject({denominator:'GUESTS_IN_HOUSE',unit:'%'});
  expect(eventResultBasis({...base,metric:'participants'}).denominator).toBe('PEAK_ATTENDANCE');
 });
});
