import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {EventPlanningTargets} from '@/components/EventExecutionPlan';
import {eventResultBasis,executionPlanError,hasParticipationBasis,measureActual,measureActualFact,measureSourceDescription,participationBasis,updatePlanningMeasure} from '@/domain/event-execution-plan';
import type {AccessProfile} from '@/config/access/permissions';
import type {ActivityStandardDefinition,EventPlan,EventSuccessMeasure,StandardTemplateDefinition} from '@/domain/tools';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';

const actor={id:'synthetic-owner',displayName:'Synthetic Owner',userCode:'01'};
const owner:AccessProfile={id:'owner',label:'Owner',mode:'USER',properties:['8335835769864192'],permissions:'ALL'};
const legacy:EventSuccessMeasure={id:'attendance',metric:'participationRate',name:'Attendance',unit:'percentage',target:50,denominator:'UNIQUE_EVENT_PARTICIPANTS',measurementScope:'FULL_NIGHT_BAR',explanation:'Retain this note'};
const corrected=updatePlanningMeasure(legacy,participationBasis);
const plan=(metric=legacy):EventPlan=>({id:'p',eventId:'e',status:'PUBLISHED',intention:'Test',guestPromise:'Test',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'',successMeasures:[metric]});
const activity:ActivityStandardDefinition={activityKey:'synthetic',title:'Synthetic show',start:'18:00',end:'23:00',location:'Synthetic',owner:'Synthetic Lead',intention:'Synthetic',guestPromise:'Synthetic',successMeasures:[legacy],dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],departmentWork:[],notes:''};
const standard:StandardTemplateDefinition={id:'original',title:'Synthetic',area:'Activities',version:1,status:'PUBLISHED',owner:'Synthetic Owner',intent:'Synthetic',criteria:[],evidence:'Synthetic',verifier:'Management',frequency:'Weekly',failureResponse:'Review',changeNote:'Original',activityDefinition:activity};
const sample=(value:number,source:string)=>({value,source,verification:'VERIFIED_SOURCE' as const,recordedAt:'2026-01-02T03:04:05Z'});

describe('Participation rate planning safeguards',()=>{
 it('switches to a percentage per occurrence and keeps the calculation fixed when editing',()=>{
  const selected=updatePlanningMeasure({...legacy,metric:'eventRevenue',numerator:'FULL_NIGHT_BAR_REVENUE'},{metric:'participationRate'});
  expect(hasParticipationBasis(selected)).toBe(true);
  expect(updatePlanningMeasure(selected,{target:65,unit:'MXN',measurementScope:'FULL_NIGHT_BAR',denominator:'PEAK_ATTENDANCE'})).toMatchObject({...participationBasis,target:65});
  expect(updatePlanningMeasure(legacy,{metric:'participants',denominator:'AVERAGE_ATTENDANCE'}).denominator).toBe('AVERAGE_ATTENDANCE');
 });
 it('offers an explicit correction without changing existing records, target value or notes',()=>{
  const html=(m:EventSuccessMeasure)=>renderToStaticMarkup(<EventPlanningTargets plan={plan(m)} onChange={()=>{}}/>);
  expect(html(legacy)).toContain('data-review-measure="attendance"');
  expect(html(legacy)).toContain('Use guests in house');
  expect(html(corrected)).not.toContain('Use guests in house');
  expect(html(corrected)).toMatch(/Unit<input[^>]*readOnly=""[^>]*value="%"/i);
  expect(corrected).toMatchObject({...participationBasis,target:50,explanation:legacy.explanation});
  expect(legacy.denominator).toBe('UNIQUE_EVENT_PARTICIPANTS');
  expect(eventResultBasis(legacy)).not.toBe(legacy);
  expect(eventResultBasis(corrected)).toBe(corrected);
 });
 it('uses the right population even if a legacy measure reaches the calculation directly',()=>{
  const facts={UNIQUE_EVENT_PARTICIPANTS:sample(30,'Door count'),GUESTS_IN_HOUSE:sample(120,'House count')};
  expect(measureActual(legacy,{facts})).toBe(25);
  expect(measureActualFact(legacy,{facts})).toMatchObject({source:'Door count + House count',value:25});
  expect(measureSourceDescription(legacy)).toContain('divided by verified guests in house');
  expect(measureActual(legacy,{facts:{UNIQUE_EVENT_PARTICIPANTS:facts.UNIQUE_EVENT_PARTICIPANTS}})).toBeUndefined();
  expect(measureActual(legacy,{facts:{...facts,GUESTS_IN_HOUSE:sample(0,'House count')}})).toBeUndefined();
  expect(measureActual(legacy,{facts:{...facts,UNIQUE_EVENT_PARTICIPANTS:sample(0,'Door count')}})).toBe(0);
 });
 it('accepts unrelated legacy changes, requires correction on a new, changed or newly published target',()=>{
  const p=plan();
  expect(executionPlanError({...p,notes:'Revised food schedule'},p)).toBeNull();
  expect(executionPlanError(plan({...legacy,explanation:'Updated result notes'}),p)).toBeNull();
  expect(executionPlanError(p)).toMatch(/Use guests in house/);
  expect(executionPlanError(plan({...legacy,target:75}),p)).toMatch(/Use guests in house/);
  expect(executionPlanError(p,{...p,status:'DRAFT'})).toMatch(/Use guests in house/);
  expect(executionPlanError(plan(corrected),p)).toBeNull();
  for(const changed of [{unit:'MXN'},{numerator:'FULL_NIGHT_BAR_REVENUE' as const},{measurementScope:'FULL_NIGHT_BAR' as const},{denominator:'AVERAGE_ATTENDANCE' as const}]){
   expect(executionPlanError(plan({...corrected,...changed}),plan(corrected))).toMatch(/Use guests in house/);
  }
 });
 it('enforces participation on the shared write path, even if the Builder is bypassed',()=>{
  const prior={eventPlans:[plan()]};
  expect(sharedToolsDenial(prior,{eventPlans:[plan({...legacy,target:69})]},owner,actor)).toMatch(/Use guests in house/);
  expect(sharedToolsDenial(prior,{eventPlans:[plan(corrected)]},owner,actor)).toBeNull();
  expect(sharedToolsDenial(prior,{eventPlans:[{...plan(),notes:'A different detail'}]},owner,actor)).toBeNull();
 });
 it('allows a Standard revision to open before fixing the copied target but rejects invalid publication',()=>{
  const before={standards:[standard]},draft={...standard,id:'draft',version:2,status:'DRAFT' as const};
  const proposed={standards:[standard,draft]},published={...draft,status:'PUBLISHED' as const};
  expect(sharedToolsDenial({standards:[]},before,owner,actor)).toMatch(/Use guests in house/);
  expect(sharedToolsDenial(before,proposed,owner,actor)).toBeNull();
  expect(sharedToolsDenial(proposed,{standards:[standard,published]},owner,actor)).toMatch(/Use guests in house/);
  expect(sharedToolsDenial(proposed,{standards:[standard,{...published,activityDefinition:{...activity,successMeasures:[corrected]}}]},owner,actor)).toBeNull();
 });
});
