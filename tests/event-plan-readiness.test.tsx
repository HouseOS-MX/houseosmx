import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it,vi} from 'vitest';
import type {CalendarEvent,EventPlan} from '@/domain/tools';
vi.mock('next/link',()=>({default:({children,...props}:React.ComponentProps<'a'>)=><a {...props}>{children}</a>}));
import {EventPlanReadiness} from '@/components/EventPlanReadiness';
import {EventExecutionReadinessSummary} from '@/components/EventExecutionReadiness';
import {eventExecutionReadiness} from '@/domain/event-action-readiness';
const event:CalendarEvent={id:'existing-event',type:'EVENT',title:'Synthetic existing Event',date:'2026-10-23',start:'20:00',end:'23:00',location:'Synthetic venue',owner:'Management',status:'PUBLISHED',guestFacing:true};
const plan=(status:EventPlan['status']):EventPlan=>({id:'existing-plan',eventId:event.id,status,intention:'Persisted intent',guestPromise:'Synthetic promise',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:''});
const render=(plans:EventPlan[],extra:Partial<React.ComponentProps<typeof EventPlanReadiness>>={})=>renderToStaticMarkup(<EventPlanReadiness event={event} plans={plans} {...extra}/>);
const text=(html:string)=>html.replace(/<[^>]*>/g,'');
describe('canonical calendar / operating-plan distinction',()=>{
 it('does not label an unpublished plan READY while preserving the action assessment and repair controls',()=>{
  const action={id:'action',task:'Synthetic action',owner:'Manager',department:'Activities' as const,phase:'DURING' as const,status:'OPEN' as const};
  const readiness=eventExecutionReadiness([action],[action]);expect(readiness.state).toBe('READY');
  const html=renderToStaticMarkup(<EventExecutionReadinessSummary readiness={readiness} published={false}/>);
  expect(text(html)).toContain('PLAN NOT PUBLISHED');expect(text(html)).not.toContain('READY');expect(text(html)).toContain('execution readiness is unconfirmed');
  const missing=eventExecutionReadiness([action],[]),repair=renderToStaticMarkup(<EventExecutionReadinessSummary readiness={missing} published={false} canRepair onRestore={()=>{}}/>);
  expect(text(repair)).toContain('Restore live action');
 });
 it('warns on a published Calendar Event with no saved plan',()=>{
  const html=render([], {canOpenBuilder:true});
  expect(text(html)).toContain('Calendar Event: Published');expect(text(html)).toContain('Execution plan: Missing');
  expect(text(html)).toContain('Event scheduled — no published operating plan');
  expect(text(html)).toContain('No execution checklist is available for this Event until its EventPlan has been saved, reviewed and published.');
  expect(text(html)).toContain('Informational Events can remain on the calendar without an operating plan.');
  expect(html).toContain('/tools/events?event=existing-event');
 });
 it.each([['DRAFT','Draft'],['IN_REVIEW','In review'],['ARCHIVED','Archived']] as const)('shows the actual %s plan without representing execution readiness', (status,display)=>{
  const html=render([plan(status)]);
  expect(text(html)).toContain('Execution plan: '+display);expect(text(html)).toContain('Event scheduled — no published operating plan');expect(text(html)).not.toContain('READY');
 });
 it('shows a published plan without claiming that all execution work is ready',()=>{
  const html=render([plan('PUBLISHED')]);expect(text(html)).toContain('Execution plan: Published');expect(text(html)).not.toContain('no published operating plan');expect(text(html)).not.toContain('READY');
 });
 it('does not treat another occurrence plan or an unsaved Builder draft as saved',()=>{
  const other={...plan('DRAFT'),eventId:'other-occurrence'};
  expect(text(render([other]))).toContain('Execution plan: Missing');
 });
 it('does not guess missing or published status when shared state is unavailable or linkage is ambiguous',()=>{
  for(const html of [render([],{confirmed:false}),render([plan('PUBLISHED'),{...plan('DRAFT'),id:'duplicate'}])]){
   expect(text(html)).toContain('Execution plan: Unconfirmed');expect(text(html)).not.toContain('Execution plan: Missing');expect(text(html)).not.toContain('Execution plan: Published');
  }
 });
 it('does not give an unauthorized viewer a Builder link',()=>{
  expect(render([])).not.toContain('href=');expect(render([],{canOpenBuilder:true})).toContain('Open existing Event in Builder');
 });
 it('encodes the existing identity and does not create a duplicate or change canonical data',()=>{
  const selected={...event,id:'existing / ? #'},saved=[{...plan('DRAFT'),eventId:'existing / ? #'}],before=JSON.stringify({selected,saved});
  const html=render(saved,{event:selected,canOpenBuilder:true});
  expect(html).toContain('/tools/events?event=existing%20%2F%20%3F%20%23');expect(JSON.stringify({selected,saved})).toBe(before);
 });
 it('keeps compact warnings usable inside Calendar buttons without nested links or actions',()=>{
  const html=render([],{compact:true,canOpenBuilder:true});expect(text(html)).toContain('Execution plan: Missing');expect(html).not.toContain('<a');expect(html).not.toContain('<button');
 });
 it('does not impose an operating plan gate on a draft informational Event',()=>{
  const html=render([],{event:{...event,status:'DRAFT'}});
  expect(text(html)).toContain('Calendar Event: Draft');expect(text(html)).toContain('Execution plan: Missing');expect(text(html)).not.toContain('Event scheduled');
 });
 it('does not add an Event requirement to unrelated calendar object types',()=>{
  expect(render([],{event:{...event,type:'SPECIAL_DATE'}})).toBe('');
 });
});

