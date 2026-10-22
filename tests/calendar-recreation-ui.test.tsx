import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
import {RecreateBriefPanel} from '@/components/RecreateBriefPanel';
import {planningDefinitionFromBrief} from '@/domain/event-to-activity';
import {recreateCalendarBrief} from '@/domain/calendar-recreation';
import {sourceState,recreatedStandard} from './fixtures/event-to-activity';
import type {AccessProfile} from '@/config/access/permissions';
import type {ToolsState,CalendarEvent} from '@/domain/tools';
const mocks=vi.hoisted(()=>({state:null as ToolsState|null,profile:null as AccessProfile|null,save:vi.fn()}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:mocks.profile})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:mocks.state,recreateCalendarBrief:mocks.save})}));
let view:ReactTestRenderer|undefined;
const text=()=>JSON.stringify(view!.toJSON());
const button=()=>view!.root.findAllByType('button').find(x=>x.children.join('').startsWith('Save recreated'))!;
async function mount(type:CalendarEvent['type']='SPECIAL_DATE'){
 mocks.state!.calendarEvents[0].type=type;
 await act(async()=>{view=create(<RecreateBriefPanel source={mocks.state!.calendarEvents[0]}/>);});
 await act(async()=>view!.root.findByProps({'aria-expanded':false}).props.onClick());
 await act(async()=>view!.root.findByProps({'aria-label':'Recreation date'}).props.onChange({target:{value:'2099-10-23'}}));
}
beforeEach(()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);mocks.state=sourceState();mocks.profile={id:'local',label:'Editor',mode:'USER',permissions:'ALL',properties:['8335835769864192']};
 mocks.save.mockReset().mockImplementation(async input=>{const result=recreateCalendarBrief(mocks.state!,input);mocks.state=result.state;return result.eventId;});
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals();});
describe('preview-first Recreate as operator workflow',()=>{
 it.each([['EVENT','ACTIVITY'],['ACTIVITY','EVENT'],['SPECIAL_DATE','ACTIVITY'],['SPECIAL_DATE','EVENT']] as const)('%s → %s previews content and finds the confirmed new draft',async(from,to)=>{
  mocks.state!.calendarEvents[0].type=from;
  const std=recreatedStandard(sourceState(),'PUBLISHED');std.activityDefinition=planningDefinitionFromBrief(mocks.state!,mocks.state!.calendarEvents[0].id);mocks.state!.standards=[std];
  await mount(from);await act(async()=>view!.root.findByProps({'aria-label':'Recreate as type'}).props.onChange({target:{value:to}}));
  expect(text()).toContain('Planning preview');expect(text()).toContain('A personal Apapacho memory');expect(text()).toContain('not copied');expect(mocks.save).not.toHaveBeenCalled();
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
  expect(text()).toContain('Canonical save unavailable');expect(view!.root.findByProps({'aria-label':'Recreation title'}).props.value).toBe('Reviewed title');expect(text()).not.toContain('Draft saved to canonical');
 });
 it('blocks repeated clicks during one pending save',async()=>{
  await mount();let finish!:(id:string)=>void;mocks.save.mockImplementationOnce(()=>new Promise<string>(resolve=>{finish=resolve}));
  await act(async()=>{button().props.onClick();button().props.onClick();});expect(mocks.save).toHaveBeenCalledTimes(1);expect(text()).toContain('Saving draft');
  await act(async()=>finish('saved-one'));expect(text()).toContain('Open saved draft');
 });
 it('shows a published collision without enabling a duplicate save',async()=>{
  mocks.state!.calendarEvents.push({...mocks.state!.calendarEvents[0],id:'protected',type:'EVENT',date:'2099-10-23',title:'Existing party',status:'PUBLISHED'});
  await mount();expect(button().props.disabled).toBe(true);expect(text()).toContain('published parties need Control adoption review');expect(mocks.save).not.toHaveBeenCalled();
 });
 it('does not grant creation or Standard authority to an Event editor',async()=>{
  mocks.profile={...mocks.profile!,permissions:['EVENT_EDIT']};await mount('EVENT');expect(button().props.disabled).toBe(true);expect(text()).toContain('Standard authoring authority');expect(view!.root.findAllByType('a').some(x=>String(x.props.href).includes('sourceEvent='))).toBe(false);
 });
});
