import {startTestDraftSession} from './helpers/staff-draft-session';
import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {rolePermissions} from '@/config/access/permissions';
import type {CalendarEvent} from '@/domain/tools';
const model=vi.hoisted(()=>({role:'Reception' as 'Reception'|'Owner',runtime:{} as any}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:{id:'SYN',properties:['8335835769864192'],permissions:rolePermissions[model.role]},user:{id:'SYN-ACTOR',role:model.role}})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>model.runtime}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
import EventsPage from '@/app/operations/events/page';
const row=(id:string,date:string,patch:Partial<CalendarEvent>={}):CalendarEvent=>({id,title:`Synthetic ${id}`,date,start:'20:00',end:'23:00',type:'EVENT',status:'PUBLISHED',guestFacing:false,location:'Synthetic rooftop',owner:'Activities',...patch});
let tree:ReactTestRenderer|undefined,fetcher:ReturnType<typeof vi.fn>,focus:EventTarget;
const mount=async()=>{await act(async()=>{tree=create(<EventsPage/>)});};
const list=()=>tree!.root.findAllByType('section').find(s=>s.findAllByType('h3').some(h=>h.children.join('')==='Event instances'))!;
const ids=()=>list().findAllByType('a').filter(a=>a.children.join('')==='Command').map(a=>a.props.href);
const choose=async(name:string)=>act(async()=>tree!.root.findAllByType('button').find(b=>b.children.join('')===name)!.props.onClick());
beforeEach(()=>{startTestDraftSession();
 vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-02T16:00:00Z'));vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);focus=new EventTarget();
 vi.stubGlobal('window',{addEventListener:focus.addEventListener.bind(focus),removeEventListener:focus.removeEventListener.bind(focus),setInterval,clearInterval});vi.stubGlobal('document',new EventTarget());
 fetcher=vi.fn(async()=>Response.json({ok:false}));vi.stubGlobal('fetch',fetcher);model.role='Reception';
 model.runtime={state:{calendarEvents:[row('past/old one','2026-11-01'),row('today','2026-11-02'),row('future','2026-11-03'),row('overnight','2026-11-01',{start:'23:00',end:'11:00'}),row('hidden-archive','2026-11-02',{status:'ARCHIVED'})],eventPlans:[{id:'SYN-PLAN',eventId:'past/old one',status:'PUBLISHED',performance:{participants:12}}]},addCalendarEvent:vi.fn(async()=>{})};
});
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;vi.useRealTimers();vi.unstubAllGlobals();});
describe('Event Command period controls',()=>{
 it.each(['LOADING','OFFLINE','RESTRICTED'])('does not present an unconfirmed %s read as a missing event or an empty programme',async status=>{
  model.runtime.sync={status,revision:0};model.runtime.state.calendarEvents=[];
  await mount();
  const output=JSON.stringify(tree!.toJSON());
  expect(output).toContain(status==='LOADING'?'Loading events and briefs':'Could not confirm the event list');
  expect(output).not.toContain('No event instance exists');
  expect(output).not.toContain('No event results are recorded');
 });
 it('defaults to current/upcoming and announces the view without a new source request',async()=>{await mount();expect(ids()).toEqual(['/operations/events/overnight','/operations/events/today','/operations/events/future']);expect(tree!.root.findByProps({role:'status'}).children.join('')).toContain('3 of 4');expect(fetcher).not.toHaveBeenCalled();});
 it('switches Past/All/current with unchanged event links and source history',async()=>{
  const before=JSON.stringify(model.runtime.state);await mount();await choose('Past');expect(ids()).toEqual(['/operations/events/past%2Fold%20one']);expect(JSON.stringify(tree!.toJSON())).toContain('12');await choose('All');expect(ids()).toHaveLength(4);expect(ids()).not.toContain('/operations/events/hidden-archive');await choose('Current / Upcoming');expect(ids()).toHaveLength(3);expect(JSON.stringify(model.runtime.state)).toBe(before);expect(model.runtime.addCalendarEvent).not.toHaveBeenCalled();expect(fetcher).not.toHaveBeenCalled();
 });
 it('preserves read-only Reception controls and Owner creation permissions',async()=>{await mount();expect(tree!.root.findAllByType('form')).toHaveLength(0);await act(async()=>tree!.unmount());model.role='Owner';await mount();expect(tree!.root.findAllByType('form')).toHaveLength(1);await choose('Past');await choose('All');expect(fetcher).toHaveBeenCalledTimes(1);expect(fetcher.mock.calls[0][0]).toBe('/api/revenue/opportunities');});
 it('retains a directly linked past occurrence independently of list selection',async()=>{await mount();const before=JSON.stringify(model.runtime.state.calendarEvents[0]);await choose('All');const href=ids().find(x=>x.includes('past%2F'));await choose('Current / Upcoming');expect(href).toBe('/operations/events/past%2Fold%20one');expect(JSON.stringify(model.runtime.state.calendarEvents[0])).toBe(before);expect(model.runtime.state.eventPlans[0].status).toBe('PUBLISHED');});
 it('updates automatically at the end of an older overnight event without polling',async()=>{await mount();await act(async()=>{await vi.advanceTimersByTimeAsync(60*60*1000+1)});expect(ids()).not.toContain('/operations/events/overnight');await choose('Past');expect(ids()).toContain('/operations/events/overnight');expect(fetcher).not.toHaveBeenCalled();});
 it('rechecks a suspended tab on focus at the 07:00 operating rollover',async()=>{vi.setSystemTime(new Date('2026-11-02T12:59:00Z'));await mount();expect(ids()).toContain('/operations/events/past%2Fold%20one');vi.setSystemTime(new Date('2026-11-02T13:01:00Z'));await act(async()=>{focus.dispatchEvent(new Event('focus'))});expect(ids()).not.toContain('/operations/events/past%2Fold%20one');expect(ids()).toContain('/operations/events/overnight');});
 it('resets a fresh page to the default while preserving the canonical records',async()=>{await mount();await choose('Past');await act(async()=>tree!.unmount());await mount();expect(ids()).toContain('/operations/events/today');expect(ids()).not.toContain('/operations/events/past%2Fold%20one');expect(model.runtime.state.calendarEvents).toHaveLength(5);});
 it('shows a truthful empty-view message without claiming saved events do not exist',async()=>{model.runtime.state.calendarEvents=[row('future','2026-11-03')];await mount();await choose('Past');expect(JSON.stringify(tree!.toJSON())).toContain('No past event instances in this view.');expect(JSON.stringify(tree!.toJSON())).toContain('Choose another period');});
 it('shows All only after a confirmed draft creation so the new draft cannot disappear behind the filter',async()=>{
  model.role='Owner';await mount();const reset=vi.fn();vi.stubGlobal('FormData',class{get(key:string){return ({title:'Synthetic historical draft',date:'2026-10-31',start:'20:00',end:'23:00',location:'Synthetic rooftop',owner:'Activities'} as Record<string,string>)[key]??''}});
  model.runtime.addCalendarEvent.mockImplementation(async()=>{model.runtime.state.calendarEvents.push(row('new-past','2026-10-31',{status:'DRAFT'}))});
  await act(async()=>{await tree!.root.findByType('form').props.onSubmit({preventDefault(){},currentTarget:{reset}})});
  expect(reset).toHaveBeenCalledOnce();expect(ids()).toContain('/operations/events/new-past');expect(JSON.stringify(tree!.toJSON())).toContain('Event draft saved. Showing All events');
 });
 it('filters the programme without changing results and resets search on a period change',async()=>{
  await mount();
  await choose('All');
  const search=tree!.root.findByProps({type:'search'});
  await act(async()=>search.props.onChange({target:{value:'future'}}));
  expect(ids()).toEqual(['/operations/events/future']);
  expect(tree!.root.findByProps({'aria-label':'Results by event'}).findByType('a').props.href).toBe('/operations/events/past%2Fold%20one');
  await choose('Past');
  expect(ids()).toEqual(['/operations/events/past%2Fold%20one']);
  expect(tree!.root.findByProps({type:'search'}).props.value).toBe('');
  expect(model.runtime.state.calendarEvents).toHaveLength(5);
  expect(fetcher).not.toHaveBeenCalled();
 });
 it('retains the selected filter and entered form when draft creation fails',async()=>{
  model.role='Owner';await mount();await choose('Past');const reset=vi.fn();vi.stubGlobal('FormData',class{get(){return 'Synthetic'}});model.runtime.addCalendarEvent.mockRejectedValue(Error('Synthetic save rejected'));
  await act(async()=>{await tree!.root.findByType('form').props.onSubmit({preventDefault(){},currentTarget:{reset}})});
  expect(reset).not.toHaveBeenCalled();expect(ids()).toEqual(['/operations/events/past%2Fold%20one']);expect(tree!.root.findByProps({role:'alert'}).children).toContain('Synthetic save rejected');
 });
});
