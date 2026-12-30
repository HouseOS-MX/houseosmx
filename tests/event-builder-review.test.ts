import {describe,expect,it} from 'vitest';
import {reviewBuilderPlan} from '@/domain/event-builder-review';
import type {EventDepartmentWork,EventPlan,EventSuccessMeasure} from '@/domain/tools';

const action=(id:string):EventDepartmentWork=>({id,department:'Bar',task:'Prepare '+id,status:'OPEN'});
const measure:EventSuccessMeasure={id:'attendance',name:'Attendance',unit:'people',target:60,explanation:''};
const attribution=(id:string)=>({updated:{actorUserId:id,actorName:id,actorRole:'Manager',actorUserCode:'01'}});
function plans(){
 const base:EventPlan={
  id:'plan-rooftop',eventId:'rooftop',status:'PUBLISHED',intention:'Welcome guests',guestPromise:'Live music',
  dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'Staff entrance',
  departmentWork:[action('setup'),action('sound')],successMeasures:[structuredClone(measure)]
 };
 return {base,local:structuredClone(base),saved:structuredClone(base)};
}

describe('Event Builder review against the latest saved plan',()=>{
 it('keeps disjoint edits and a matching change without mutating any of the three plans',()=>{
  const {base,local,saved}=plans();
  local.intention='Meet the hosts';
  local.contentCapture=saved.contentCapture=['Band photo'];
  saved.notes='Rooftop entrance';
  const before=structuredClone({base,local,saved});
  const review=reviewBuilderPlan(base,local,saved);
  expect(review.conflicts).toEqual([]);
  expect(review.apply([])).toEqual({...saved,intention:local.intention});
  expect({base,local,saved}).toEqual(before);
 });

 it('requires an explicit choice for a competing value and retains unrelated changes either way',()=>{
  const {base,local,saved}=plans();
  local.notes='Use the lobby';
  saved.notes='Use the side door';
  saved.guestPromise='Welcome drink';
  local.contingencies=['Rain cover'];
  const review=reviewBuilderPlan(base,local,saved);
  expect(review.conflicts).toHaveLength(1);
  expect(review.conflicts[0]).toMatchObject({label:expect.any(String),allowMine:true,mine:local.notes,saved:saved.notes});
  expect(()=>review.apply([])).toThrow();
  expect(review.apply(['mine'])).toEqual({...saved,notes:local.notes,contingencies:local.contingencies});
  expect(review.apply(['saved'])).toEqual({...saved,contingencies:local.contingencies});
 });

 it('keeps live evidence, observations and status when the planner updates the owner',()=>{
  const {base,local,saved}=plans();
  local.departmentWork![0].owner='Shift lead';
  Object.assign(saved.departmentWork![0],{
   status:'DONE',evidence:'Signed checklist',observation:'All ready',observedBy:'Bar lead',observedAt:'2026-12-31T18:10'
  });
  saved.departmentWork![1].task='Check both speakers';
  const review=reviewBuilderPlan(base,local,saved);
  expect(review.conflicts).toEqual([]);
  expect(review.apply([]).departmentWork).toEqual([{...saved.departmentWork![0],owner:'Shift lead'},saved.departmentWork![1]]);
 });

 it('inserts local actions after their predecessor while retaining the saved order and additions',()=>{
  const {base,local,saved}=plans();
  local.departmentWork![0].scheduledAt='2026-12-31T14:00';
  local.departmentWork!.push(action('lights'),action('microphone'));
  saved.departmentWork!.reverse();
  saved.departmentWork!.splice(1,0,action('door'));
  const review=reviewBuilderPlan(base,local,saved);
  expect(review.conflicts).toEqual([]);
  expect(review.apply([]).departmentWork).toEqual([
   action('sound'),action('lights'),action('microphone'),action('door'),local.departmentWork![0]
  ]);
 });

 it('prevents a local edit from resurrecting an action removed from the saved plan',()=>{
  const {base,local,saved}=plans();
  local.departmentWork![0].task='Prepare both bars';
  local.notes='Keep the back entrance clear';
  saved.departmentWork!.shift();
  const review=reviewBuilderPlan(base,local,saved);
  expect(review.conflicts).toHaveLength(1);
  expect(review.conflicts[0].allowMine).toBe(false);
  expect(()=>review.apply(['mine'])).toThrow();
  expect(review.apply(['saved'])).toEqual({...saved,notes:local.notes});
 });

 it('keeps new execution evidence when the planner removed the original action',()=>{
  const {base,local,saved}=plans();
  local.departmentWork!.shift();
  Object.assign(saved.departmentWork![0],{status:'DONE',evidence:'Setup checked'});
  const review=reviewBuilderPlan(base,local,saved);
  expect(review.conflicts).toHaveLength(1);
  expect(review.conflicts[0].allowMine).toBe(false);
  expect(()=>review.apply(['mine'])).toThrow();
  expect(review.apply(['saved'])).toEqual(saved);
 });

 it('resolves related timing fields together without applying the same choice to a separate conflict',()=>{
  const {base,local,saved}=plans();
  local.notes='Door A';
  saved.notes='Door B';
  Object.assign(local.departmentWork![1],{stage:'prep',scheduledAt:'2026-12-30T15:00'});
  Object.assign(saved.departmentWork![1],{stage:'flight',scheduledAt:'2026-12-31T17:00',owner:'DJ'});
  const review=reviewBuilderPlan(base,local,saved);
  expect(review.conflicts).toHaveLength(2);
  expect(()=>review.apply(['mine'])).toThrow();
  const merged=review.apply(review.conflicts.map(c=>c.mine===local.notes?'saved':'mine'));
  expect(merged.notes).toBe(saved.notes);
  expect(merged.departmentWork![1]).toEqual({...local.departmentWork![1],owner:'DJ'});
 });

 it('blocks competing new actions with the same ID from overwriting one another',()=>{
  const {base,local,saved}=plans();
  local.departmentWork!.push({...action('new'),task:'Set up lights'});
  saved.departmentWork!.push({...action('new'),task:'Test speakers'});
  const review=reviewBuilderPlan(base,local,saved);
  expect(review.conflicts).toHaveLength(1);
  expect(review.conflicts[0].allowMine).toBe(false);
  expect(()=>review.apply(['mine'])).toThrow();
  expect(review.apply(['saved'])).toEqual(saved);
 });

 it('keeps the latest attribution when key order and server authorship differ',()=>{
  const {base,local,saved}=plans();
  base.humanAttribution=local.humanAttribution=attribution('original');
  saved.humanAttribution=attribution('current');
  local.departmentWork![0].task='Prepare both stations';
  local.departmentWork![0].humanAttribution=attribution('original');
  saved.departmentWork![0]={status:'OPEN',task:'Prepare setup',department:'Bar',id:'setup',humanAttribution:attribution('current')};
  const review=reviewBuilderPlan(base,local,saved);
  expect(review.conflicts).toEqual([]);
  const result=review.apply([]);
  expect(result.humanAttribution).toEqual(saved.humanAttribution);
  expect(result.departmentWork![0]).toEqual({...saved.departmentWork![0],task:'Prepare both stations'});
 });

 it('retains the saved results, evidence and debrief when changing a planning target',()=>{
  const {base,local,saved}=plans();
  local.successMeasures![0].target=70;
  saved.successMeasures![0]={...measure,actual:64,actualVerification:'VERIFIED_MANUAL',actualActor:'Door lead',
   actualRecordedAt:'2026-12-31T22:15',actualSource:'Door count',explanation:'Six cancellations',humanAttribution:attribution('counter')};
  saved.performance={participants:64,recordedAt:'2026-12-31T22:15'};
  saved.debrief={worked:'Extra host',improve:'Door lighting',surprised:'Rain',nextChange:'Move sign',improvementOwner:'Bar',standardRevision:''};
  const review=reviewBuilderPlan(base,local,saved);
  expect(review.conflicts).toEqual([]);
  expect(review.apply([])).toEqual({...saved,successMeasures:[{...saved.successMeasures![0],target:70}]});
 });

 it.each(['id','eventId'] as const)('rejects a different %s on either candidate',key=>{
  const {base,local,saved}=plans();
  expect(()=>reviewBuilderPlan(base,{...local,[key]:'other'},saved)).toThrow();
  expect(()=>reviewBuilderPlan(base,local,{...saved,[key]:'other'})).toThrow();
 });

 it.each(['base','local','saved'] as const)('rejects ambiguous row IDs in the %s plan',side=>{
  const rows=plans();
  rows[side].departmentWork!.push(action('setup'));
  expect(()=>reviewBuilderPlan(rows.base,rows.local,rows.saved)).toThrow();
  const targets=plans();
  targets[side].successMeasures!.push({...measure});
  expect(()=>reviewBuilderPlan(targets.base,targets.local,targets.saved)).toThrow();
 });
});
