import {describe,it,expect} from 'vitest';
import {recreateCalendarBrief,recreationDenial,recreationTargetError,type RecreationInput} from '@/domain/calendar-recreation';
import {planningDefinitionFromBrief} from '@/domain/event-to-activity';
import {recurringPlanFromStandard} from '@/domain/activity-recurrence';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';
import {sourceState,recreatedStandard} from './fixtures/event-to-activity';
import type {CalendarEvent} from '@/domain/tools';
const owner={id:'local-editor',label:'Local editor',mode:'USER' as const,permissions:'ALL' as const,properties:['8335835769864192']},actor={id:'local-editor',displayName:'Local editor',userCode:'81'};
const input=(sourceId:string,targetType:'EVENT'|'ACTIVITY'):RecreationInput=>({sourceId,targetType,date:'2099-10-23',title:'Reused party',start:'18:00',end:'23:00',location:'Rooftop',owner:'Activities',planningReviewed:true,createdId:'new-event',standardId:'std-recreated'});
function fixture(type:CalendarEvent['type']){
 const state=sourceState();state.calendarEvents[0].type=type;
 const standard=recreatedStandard(sourceState(),'PUBLISHED');standard.activityDefinition=planningDefinitionFromBrief(state,state.calendarEvents[0].id);state.standards=[standard];
 state.eventPlans[0].humanAttribution={created:{actorUserId:'original',actorName:'Historical author',actorUserCode:'80',actorRole:'General Manager'}};
 state.eventPlans[0].departmentWork![0].humanAttribution={created:{actorUserId:'original',actorName:'Historical author',actorUserCode:'80',actorRole:'General Manager'}};
 state.eventPlans[0].successMeasures![0].humanAttribution={created:{actorUserId:'original',actorName:'Historical author',actorUserCode:'80',actorRole:'General Manager'}};
 return state;
}
describe('governed bidirectional planning recreation',()=>{
 it.each([['EVENT','ACTIVITY'],['ACTIVITY','EVENT'],['SPECIAL_DATE','ACTIVITY'],['SPECIAL_DATE','EVENT']] as const)('%s → %s preserves source and planning, without execution or prior attribution', (from,to)=>{
  const before=fixture(from),snapshot=structuredClone(before),{state,eventId}=recreateCalendarBrief(before,input(before.calendarEvents[0].id,to));
  expect(before).toEqual(snapshot);expect(state.calendarEvents[0]).toEqual(before.calendarEvents[0]);expect(state.eventPlans[0]).toEqual(before.eventPlans[0]);
  const p=state.eventPlans.find(p=>p.eventId===eventId)!;expect(p).toMatchObject({status:'DRAFT',intention:before.eventPlans[0].intention,guestPromise:before.eventPlans[0].guestPromise,dependencies:before.eventPlans[0].dependencies,notes:before.eventPlans[0].notes,recreatedFrom:{eventId:before.calendarEvents[0].id}});
  expect(p.departmentWork).toHaveLength(2);expect(p.departmentWork![0]).toMatchObject({status:'OPEN',daysBefore:1});expect(p.departmentWork![1].dependencyIds).toEqual([p.departmentWork![0].id]);expect(p.departmentWork![0].id).not.toBe(before.eventPlans[0].departmentWork![0].id);
  for(const key of ['evidence','observation','observedAt','observedBy','blockedReason','humanAttribution'])expect(p.departmentWork![0]).not.toHaveProperty(key);
  for(const key of ['debrief','closeoutCompletedAt','humanAttribution'])expect(p).not.toHaveProperty(key);
  for(const key of ['actual','actualVerification','actualSource','actualActor','actualRecordedAt','humanAttribution'])expect(p.successMeasures![0]).not.toHaveProperty(key);
  expect(p.performance).toEqual({capacity:100,ticketPrice:50});expect(p.successMeasures![0].explanation).toBe('');
  expect(recreationDenial(before,state)).toBeNull();expect(sharedToolsDenial(before,state,owner,actor)).toBeNull();
  if(to==='ACTIVITY'){expect(p.activityStandardId).toBe('std-recreated');expect(state.calendarEvents[1].activityStandardVersion).toBe(1);}
  else expect(p.activityStandardId).toBeUndefined();
 });
 it('reuses an existing unused matching draft ID without adding a calendar row',()=>{
  const before=fixture('SPECIAL_DATE'),target={...before.calendarEvents[0],id:'existing',type:'EVENT' as const,date:'2099-10-23',status:'DRAFT' as const};before.calendarEvents.push(target);
  const after=recreateCalendarBrief(before,{...input(before.calendarEvents[0].id,'EVENT'),targetId:'existing'}).state;
  expect(after.calendarEvents).toHaveLength(2);expect(after.eventPlans[1].eventId).toBe('existing');expect(sharedToolsDenial(before,after,owner,actor)).toBeNull();
 });
 it('recognizes the same Activity identity and slot across Standard versions even when its title changed',()=>{
  const before=fixture('SPECIAL_DATE'),previous=structuredClone(before.standards[0]);previous.id='older-standard';previous.version=1;previous.activityDefinition!.title='Earlier public title';before.standards[0].version=2;before.standards.push(previous);
  const values=input(before.calendarEvents[0].id,'ACTIVITY');before.calendarEvents.push({id:'existing-series-occurrence',type:'ACTIVITY',date:values.date,start:previous.activityDefinition!.start,end:previous.activityDefinition!.end,location:previous.activityDefinition!.location,title:previous.activityDefinition!.title,owner:'Activities',status:'PUBLISHED',guestFacing:true,activityStandardId:previous.id,activityStandardVersion:1,recurrenceSeriesId:'preserved-series'});
  expect(()=>recreateCalendarBrief(before,values)).toThrow(/intended occurrence/);expect(before.calendarEvents[1].recurrenceSeriesId).toBe('preserved-series');
 });
 it.each(['ARCHIVED','IN_REVIEW'] as const)('never overwrites a %s target',status=>{
  const before=fixture('SPECIAL_DATE');before.calendarEvents.push({...before.calendarEvents[0],id:'existing',type:'EVENT',date:'2099-10-23',status});
  expect(()=>recreateCalendarBrief(before,{...input(before.calendarEvents[0].id,'EVENT'),targetId:'existing'})).toThrow(/DRAFT/);
 });
 it.each(['plan','schedule','marketing','recurrence'])('rejects an existing draft with %s linkage',kind=>{
  const before=fixture('SPECIAL_DATE'),event={...before.calendarEvents[0],id:'existing',type:'EVENT' as const,date:'2099-10-23',status:'DRAFT' as const};before.calendarEvents.push(event);
  if(kind==='plan')before.eventPlans.push({...before.eventPlans[0],id:'plan-existing',eventId:'existing'});
  if(kind==='schedule')before.scheduleAssignments.push({id:'shift',activityId:'existing'} as never);
  if(kind==='marketing')before.marketingItems.push({id:'marketing',eventId:'existing'} as never);
  if(kind==='recurrence')event.recurrenceSeriesId='series';
  expect(recreationTargetError(before,event)).toBeTruthy();
 });
 it('blocks the same intended occurrence with another proposed ID or cosmetic title',()=>{
  const before=fixture('SPECIAL_DATE'),i=input(before.calendarEvents[0].id,'EVENT'),after=recreateCalendarBrief(before,i).state;
  expect(()=>recreateCalendarBrief(after,{...i,title:'Another title',createdId:'another'})).toThrow(/intended occurrence/);
 });
 it('requires a saved single source plan and a published source-backed Activity Standard',()=>{
  const before=fixture('EVENT'),i=input(before.calendarEvents[0].id,'ACTIVITY');
  before.standards[0].status='DRAFT';expect(()=>recreateCalendarBrief(before,i)).toThrow(/publish/);
  before.standards[0].status='PUBLISHED';before.standards[0].activityDefinition!.sourceEvent!.eventId='foreign';expect(()=>recreateCalendarBrief(before,i)).toThrow(/publish/);
  before.eventPlans=[];expect(()=>recreateCalendarBrief(before,i)).toThrow(/saved Event brief/);
 });
 it.each(['date','target-type','same-source','direction'])('rejects invalid %s',kind=>{
  const before=fixture('SPECIAL_DATE'),i=input(before.calendarEvents[0].id,'EVENT');
  if(kind==='date')i.date='2026-99-99';
  if(kind==='target-type')i.targetType='SPECIAL_DATE' as never;
  if(kind==='same-source')i.targetId=before.calendarEvents[0].id;
  if(kind==='direction')before.calendarEvents[0].type='MAINTENANCE';
  expect(()=>recreateCalendarBrief(before,i)).toThrow();
 });
 it('enforces canonical source, immutable links, no copied actuals and least authority',()=>{
  const before=fixture('SPECIAL_DATE'),after=recreateCalendarBrief(before,input(before.calendarEvents[0].id,'EVENT')).state;
  expect(sharedToolsDenial(before,after,{...owner,permissions:['EVENT_CREATE'] as never},actor)).toMatch(/EVENT_EDIT/);
  expect(sharedToolsDenial(before,after,{...owner,permissions:['EVENT_EDIT'] as never},actor)).toMatch(/EVENT_CREATE/);
  const forged=structuredClone(after);forged.eventPlans[1].performance!.participants=99;expect(recreationDenial(before,forged)).toMatch(/canonical planning/);
  const changed=structuredClone(after);changed.eventPlans[0].notes='Changed source';expect(recreationDenial(before,changed)).toMatch(/source/);
  const removed=structuredClone(after);delete removed.eventPlans[1].recreatedFrom;expect(recreationDenial(after,removed)).toMatch(/immutable/);
 });
 it('does not permit an in-place type rewrite, including a published source',()=>{
  const before=fixture('EVENT'),after=structuredClone(before);after.calendarEvents[0].type='ACTIVITY';expect(sharedToolsDenial(before,after,owner,actor)).toMatch(/Recreate as/);
 });
 it('keeps legacy target definitions without allowing forged targets or unexplained new exclusions',()=>{
  const before=fixture('SPECIAL_DATE'),i=input(before.calendarEvents[0].id,'EVENT');
  const after=recreateCalendarBrief(before,i).state;
  expect(sharedToolsDenial(before,after,owner,actor)).toBeNull();
  const forged=structuredClone(after);forged.eventPlans[1].successMeasures![0].target=999;
  expect(sharedToolsDenial(before,forged,owner,actor)).toMatch(/canonical planning/);
  before.eventPlans[0].departmentWork![0].executionRequired=false;
  const excluded=recreateCalendarBrief(before,i).state;
  expect(sharedToolsDenial(before,excluded,owner,actor)).toMatch(/explicit exclusion reason/);
 });
 it('retains source provenance when a recreated Activity later applies its published Standard',()=>{
  const before=fixture('EVENT'),after=recreateCalendarBrief(before,input(before.calendarEvents[0].id,'ACTIVITY')).state;
  const plan=after.eventPlans[1],published=recurringPlanFromStandard(plan.eventId,before.standards[0],plan);
  expect(published.recreatedFrom).toEqual(plan.recreatedFrom);expect(published.status).toBe('PUBLISHED');
  expect(published.recreationReview).toEqual(plan.recreationReview);
 });
});
