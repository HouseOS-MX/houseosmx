import React,{createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {EventExecutionPlan,EventPlanningTargets} from '@/components/EventExecutionPlan';
import {EventResultsPanel} from '@/components/EventResultsPanel';
import {measureActual,measureVariance,updatePlanningMeasure,updateResultMeasure} from '@/domain/event-execution-plan';
import type {EventPlan,EventSuccessMeasure} from '@/domain/tools';

const measure:EventSuccessMeasure={id:'target-1',name:'Attendance',unit:'guests',metric:'manual',target:40,actual:35,actualVerification:'VERIFIED_MANUAL',actualSource:'Event lead count',actualActor:'Owner',actualRecordedAt:'2026-09-20T10:00:00.000Z',explanation:'Rain reduced walk-ins',successThreshold:'At least 40',planningAssumptions:'Dry weather'};
const plan:EventPlan={id:'plan',eventId:'event',status:'PUBLISHED',intention:'Test',guestPromise:'Test',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'Planning hypothesis',successMeasures:[measure],performance:{participants:35,recordedAt:'2026-09-20T10:00:00.000Z',notes:'Legacy result',facts:{UNIQUE_EVENT_PARTICIPANTS:{value:35,verification:'VERIFIED_MANUAL',source:'Event lead count',actor:'Owner',recordedAt:'2026-09-20T10:00:00.000Z'}}},debrief:{worked:'Team coordination',improve:'Earlier promotion',surprised:'Rain',nextChange:'Covered area',improvementOwner:'Activities',standardRevision:'No'}};
const html=(node:React.ReactElement)=>renderToStaticMarkup(node);

describe('Event Builder planning and Event Command results separation',()=>{
 it('shows planning targets in Builder without result entry',()=>{const value=html(createElement(EventPlanningTargets,{plan,onChange:()=>{}}));expect(value).toContain('Success targets');expect(value).not.toContain('Results and learning');expect(value).not.toContain('Structured debrief')});
 it('keeps Targets outside the Master Execution Plan section',()=>{const value=html(createElement(EventExecutionPlan,{plan,onChange:()=>{}}));expect(value).toContain('Master execution plan');expect(value).not.toContain('Success targets')});
 it('shows target value, unit, threshold and assumptions in Builder',()=>{const value=html(createElement(EventPlanningTargets,{plan,onChange:()=>{}}));for(const label of ['Target value','Unit','Success threshold','Planning assumptions'])expect(value).toContain(label)});
 it('does not expose saved actual or result explanation in Builder',()=>{const value=html(createElement(EventPlanningTargets,{plan,onChange:()=>{}}));expect(value).not.toContain('Rain reduced walk-ins');expect(value).not.toContain('<label>Actual')});
 it('shows approved targets in Command results without duplicate target entry',()=>{const value=html(createElement(EventResultsPanel,{plan,editable:true,onChange:()=>{}}));expect(value).toContain('Approved target');expect(value).not.toContain('Add success target')});
 it('accepts a verified manual zero while retaining unknown distinctly',()=>{expect(measureActual({...measure,actual:0},{})).toBe(0);expect(measureActual({...measure,actual:undefined,actualVerification:'UNKNOWN'},{})).toBeUndefined()});
 it('calculates actual-minus-target variance',()=>{expect(measureVariance(40,35)).toBe(-5);expect(measureVariance(40,undefined)).toBeNull()});
 it('persists the result explanation in Command presentation',()=>{expect(html(createElement(EventResultsPanel,{plan,editable:false}))).toContain('Rain reduced walk-ins')});
 it('retains historical actual and explanation during planning edits',()=>{expect(updatePlanningMeasure(measure,{target:45,planningAssumptions:'Updated plan'})).toMatchObject({target:45,actual:35,explanation:'Rain reduced walk-ins'})});
 it('does not mutate approved planning truth during result edits',()=>{expect(updateResultMeasure(measure,{actual:42,explanation:'Recovered'})).toMatchObject({name:'Attendance',target:40,successThreshold:'At least 40',planningAssumptions:'Dry weather'})});
 it('retains legacy performance and debrief data on the canonical plan',()=>{const changed={...plan,successMeasures:[updatePlanningMeasure(measure,{target:41})]};expect(changed.performance).toEqual(plan.performance);expect(changed.debrief).toEqual(plan.debrief)});
 it('uses canonical occurrence facts for derived target actuals',()=>{expect(measureActual({...measure,metric:'participants',actual:999},plan.performance)).toBe(35)});
 it('keeps structured debrief in Command and out of Builder',()=>{expect(html(createElement(EventResultsPanel,{plan,editable:false}))).toContain('Team coordination');expect(html(createElement(EventPlanningTargets,{plan,onChange:()=>{}}))).not.toContain('Team coordination')});
 it('preserves blank results as unknown instead of fabricating zero',()=>{const blank={...plan,successMeasures:[{...measure,actual:undefined}],performance:{}};expect(html(createElement(EventResultsPanel,{plan:blank,editable:false}))).toContain('Unknown')});
});
