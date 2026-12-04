import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
import {establishClientSecurity,clearClientSecurity} from '@/lib/client-security-context';
import {RecreateBriefPanel} from '@/components/RecreateBriefPanel';
import {planningDefinitionFromBrief} from '@/domain/event-to-activity';
import {recreateCalendarBrief} from '@/domain/calendar-recreation';
import {sourceState,recreatedStandard} from './fixtures/event-to-activity';
import type {AccessProfile} from '@/config/access/permissions';
import type {ToolsState,CalendarEvent} from '@/domain/tools';
import {adoptionDates,adoptionState} from './fixtures/calendar-adoption';
const mocks=vi.hoisted(()=>({state:null as ToolsState|null,profile:null as AccessProfile|null,save:vi.fn(),recover:vi.fn()}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:mocks.profile})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:mocks.state,recreateCalendarBrief:mocks.save,recoverRecreatedBrief:mocks.recover})}));
let view:ReactTestRenderer|undefined;
const text=()=>JSON.stringify(view!.toJSON());
const button=()=>view!.root.findAllByType('button').find(x=>x.children.join('').startsWith('Save recreated'))!;
const review=async()=>{await act(async()=>view!.root.findByProps({'aria-label':'Occurrence planning reviewed'}).props.onChange({target:{checked:true}}));};
async function mount(type:CalendarEvent['type']='SPECIAL_DATE',date='2099-10-23'){
 mocks.state!.calendarEvents[0].type=type;
 await act(async()=>{view=create(<RecreateBriefPanel source={mocks.state!.calendarEvents[0]}/>);});
 await act(async()=>view!.root.findByProps({'aria-expanded':false}).props.onClick());
 await act(async()=>view!.root.findByProps({'aria-label':'Recreation date'}).props.onChange({target:{value:date}}));await review();
}
beforeEach(()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);mocks.state=sourceState();mocks.profile={id:'local',label:'Editor',mode:'USER',permissions:'ALL',properties:['8335835769864192']};
 mocks.save.mockReset().mockImplementation(async input=>{const result=recreateCalendarBrief(mocks.state!,input);mocks.state=result.state;return{eventId:result.eventId,recovered:false};});mocks.recover.mockReset().mockResolvedValue(null);
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals();});
describe('preview-first Recreate as operator workflow',()=>{
 it.each([['EVENT','ACTIVITY'],['ACTIVITY','EVENT'],['SPECIAL_DATE','ACTIVITY'],['SPECIAL_DATE','EVENT']] as const)('%s → %s previews content and finds the confirmed new draft',async(from,to)=>{
  mocks.state!.calendarEvents[0].type=from;
  const std=recreatedStandard(sourceState(),'PUBLISHED');std.activityDefinition=planningDefinitionFromBrief(mocks.state!,mocks.state!.calendarEvents[0].id);mocks.state!.standards=[std];
  await mount(from);await act(async()=>view!.root.findByProps({'aria-label':'Recreate as type'}).props.onChange({target:{value:to}}));
  expect(text()).toContain('Planning preview');expect(text()).toContain('A personal Apapacho memory');expect(text()).toContain('not copied');expect(mocks.save).not.toHaveBeenCalled();
  await review();
  await act(async()=>button().props.onClick());expect(mocks.save).toHaveBeenCalledTimes(1);expect(text()).toContain('Draft saved to canonical shared state');expect(view!.root.findAllByType('a').some(x=>x.children.join('')==='Open saved draft')).toBe(true);
 });
 it('explains the Standard publication gate and links the existing authoring path',async()=>{
  await mount('EVENT');expect(button().props.disabled).toBe(true);expect(text()).toContain('Save a Standard draft');
  expect(view!.root.findAllByType('a').find(x=>x.children.join('')==='Recreate as Activity Standard')!.props.href).toContain('sourceEvent=friday-party');
 });
 it('shows the published Standard fields actually used for an Activity occurrence',async()=>{
  const standard=recreatedStandard(sourceState(),'PUBLISHED');standard.activityDefinition!.title='Governed format';standard.activityDefinition!.start='20:00';standard.activityDefinition!.location='Governed venue';mocks.state!.standards=[standard];
  await mount('EVENT');
  expect(view!.root.findByProps({'aria-label':'Recreation title'}).props.value).toBe('Governed format');
  expect(view!.root.findByProps({'aria-label':'Recreation start'}).props.value).toBe('20:00');
  expect(view!.root.findByProps({'aria-label':'Recreation location'}).props.value).toBe('Governed venue');
 });
 it('retains preview entries and visible error after rejected persistence',async()=>{
  await mount();mocks.save.mockRejectedValueOnce(Error('Canonical save unavailable'));
  await act(async()=>view!.root.findByProps({'aria-label':'Recreation title'}).props.onChange({target:{value:'Reviewed title'}}));await act(async()=>button().props.onClick());
  await review();await act(async()=>button().props.onClick());
  expect(text()).toContain('Canonical save unavailable');expect(view!.root.findByProps({'aria-label':'Recreation title'}).props.value).toBe('Reviewed title');expect(text()).not.toContain('Draft saved to canonical');
 });
 it('blocks repeated clicks during one pending save',async()=>{
  await mount();let finish!:(result:{eventId:string;recovered:boolean})=>void;mocks.save.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
  await act(async()=>{button().props.onClick();button().props.onClick();});expect(mocks.save).toHaveBeenCalledTimes(1);expect(text()).toContain('Saving draft');
  await act(async()=>finish({eventId:'saved-one',recovered:false}));expect(text()).toContain('Open saved draft');
 });
 it('shows same-date overlaps for explicit review instead of rejecting every other calendar item',async()=>{
  mocks.state!.calendarEvents.push({...mocks.state!.calendarEvents[0],id:'protected',type:'EVENT',date:'2099-10-23',title:'Existing party',status:'PUBLISHED'});
  await mount();expect(button().props.disabled).toBe(false);expect(text()).toContain('Overlapping calendar items');expect(text()).toContain('Distinct occurrences can share a date');expect(mocks.save).not.toHaveBeenCalled();
 });
 it('previews adoption into the October 30 published Event with metadata locked and confirmation required',async()=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-22T18:00:00Z'));
  try{
   mocks.state=adoptionState();await mount('SPECIAL_DATE','2026-10-30');
   await act(async()=>view!.root.findByProps({'aria-label':'Recreation destination'}).props.onChange({target:{value:adoptionDates[1][1]}}));
   const attach=()=>view!.root.findAllByType('button').find(b=>b.children.join('')==='Attach planning draft to existing Event')!;
   expect(attach().props.disabled).toBe(true);expect(view!.root.findAllByType('summary').some(row=>row.children.join('').startsWith('19 actions'))).toBe(true);expect(text()).toContain('Distinct recurring activity');expect(text()).toContain('calendar promise');
   expect(view!.root.findByProps({'aria-label':'Recreation title'}).props.disabled).toBe(true);await review();expect(attach().props.disabled).toBe(false);
   const before=structuredClone(mocks.state);await act(async()=>attach().props.onClick());expect(mocks.state!.calendarEvents).toEqual(before.calendarEvents);expect(mocks.state!.eventPlans[1].departmentWork).toHaveLength(19);expect(text()).toContain('Open saved draft');
  }finally{vi.useRealTimers()}
 });
 it('offers canonical recovery after an uncertain Save and never submits a second write to check',async()=>{
  await mount();mocks.save.mockRejectedValueOnce(Error('Save is unconfirmed'));await act(async()=>button().props.onClick());
  expect(text()).toContain('Open expected destination');const check=()=>view!.root.findAllByType('button').find(b=>b.children.join('')==='Check saved draft')!;
  await act(async()=>check().props.onClick());expect(text()).toContain('No matching saved brief');expect(text()).not.toContain('An existing result for this Save');
  mocks.recover.mockResolvedValueOnce('already-committed');await act(async()=>check().props.onClick());expect(text()).toContain('An existing result for this Save attempt');expect(mocks.save).toHaveBeenCalledTimes(1);expect(text()).toContain('Open saved draft');
 });
 it('restores a submitted occurrence after refresh and checks the original attempt without another save',async()=>{
  const values=new Map<string,string>();
  const storage={getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value),removeItem:(key:string)=>values.delete(key),key:(index:number)=>[...values.keys()][index],get length(){return values.size;}};
  vi.stubGlobal('sessionStorage',storage);vi.stubGlobal('window',{sessionStorage:storage});
  establishClientSecurity({id:'recreation-test',role:'Owner'},mocks.profile);
  try{
   await mount();mocks.save.mockRejectedValueOnce(Error('Acknowledgement unavailable'));
   await act(async()=>button().props.onClick());const command=mocks.save.mock.calls[0][0];
   await act(async()=>view!.unmount());
   await act(async()=>{view=create(<RecreateBriefPanel source={mocks.state!.calendarEvents[0]}/>);});
   await act(async()=>view!.root.findByProps({'aria-expanded':false}).props.onClick());
   expect(view!.root.findByProps({'aria-label':'Recreation date'}).props.value).toBe('2099-10-23');
   mocks.recover.mockResolvedValueOnce(command.createdId);
   const check=view!.root.findAllByType('button').find(row=>row.children.join('')==='Check saved draft')!;
   await act(async()=>check.props.onClick());
   expect(mocks.recover).toHaveBeenCalledWith(command);expect(mocks.save).toHaveBeenCalledTimes(1);
   expect(view!.root.findAllByType('a').some(row=>row.props.href==='/tools/calendar?date=2099-10-23')).toBe(true);
  }finally{await act(async()=>clearClientSecurity());}
 });
 it('does not grant creation or Standard authority to an Event editor',async()=>{
  mocks.profile={...mocks.profile!,permissions:['EVENT_EDIT']};await mount('EVENT');expect(button().props.disabled).toBe(true);expect(text()).toContain('Standard authoring authority');expect(view!.root.findAllByType('a').some(x=>String(x.props.href).includes('sourceEvent='))).toBe(false);
 });
});
