import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import CalendarTool from '@/app/tools/calendar/page';
import type {ToolsState} from '@/domain/tools';

const mocks=vi.hoisted(()=>({runtime:{} as any}));
vi.mock('next/navigation',()=>({useSearchParams:()=>new URLSearchParams('date=2026-10-23')}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:{permissions:'ALL'},user:{id:'local-owner'}})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>mocks.runtime}));
vi.mock('@/components/ToolsNav',()=>({ToolsNav:()=>null}));
vi.mock('@/components/Primitives',()=>({PageHeader:()=>null}));
vi.mock('@/components/ActivityRecurrencePanel',()=>({ActivityRecurrencePanel:()=>null}));
vi.mock('@/components/PublishedCalendarOwnerCorrection',()=>({PublishedCalendarOwnerCorrection:()=>null}));

let renderer:ReactTestRenderer|undefined;
const fixture=():ToolsState=>({scheduleStatus:'DRAFT',scheduleAssignments:[],schedulePublications:{},people:[],calendarEvents:[{id:'local-event',title:'Local published Event',type:'EVENT',date:'2026-10-23',start:'19:00',end:'23:00',status:'PUBLISHED',location:'Local',owner:'Management',promise:'Original Calendar promise',guestFacing:true}],eventPlans:[],activityRecurrenceSeries:[],marketingItems:[],checklists:[],standards:[],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]});
const text=()=>JSON.stringify(renderer!.toJSON());
const select=async()=>{await act(async()=>{renderer=create(<CalendarTool/>)});await act(async()=>renderer!.root.findAllByType('button').find(row=>row.props.className?.includes('calendar-week-card'))!.props.onClick())};
beforeEach(()=>{vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{setInterval:()=>1,clearInterval:vi.fn()});mocks.runtime={state:fixture(),sync:{status:'SYNCED',revision:12},addCalendarEvent:vi.fn(),updateCalendarEvent:vi.fn(),setCalendarEventStatus:vi.fn(),generateMarketingForEvent:vi.fn()}});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.unstubAllGlobals()});

describe('Calendar publication and saved-plan linkage',()=>{
 it.each(['LOADING','OFFLINE','CONFLICT','SAVING','RESTRICTED'])('does not infer plan absence from a %s read and recovers on canonical arrival',async(status)=>{
  mocks.runtime.sync.status=status;await select();
  const label=()=>renderer!.root.findByProps({'aria-label':'Saved Event Plan'}).children.join('');
  expect(label()).not.toContain('No saved plan linked');
  expect(label().toLowerCase()).toContain(status.toLowerCase());
  mocks.runtime.state={...mocks.runtime.state,eventPlans:[{id:'original-plan',eventId:'local-event',status:'PUBLISHED',intention:'Retained preparation'}]};
  mocks.runtime.sync.status='SYNCED';const before=JSON.stringify(mocks.runtime.state);await act(async()=>renderer!.update(<CalendarTool/>));
  expect(label()).toContain('PUBLISHED');expect(label()).not.toContain('unavailable');
  expect(JSON.stringify(mocks.runtime.state)).toBe(before);expect(mocks.runtime.updateCalendarEvent).not.toHaveBeenCalled();
 });
 it.each(['LOADING','OFFLINE'])('qualifies retained plan status during %s without discarding its identity or history',async(status)=>{
  mocks.runtime.state={...mocks.runtime.state,eventPlans:[{id:'original-plan',eventId:'local-event',status:'PUBLISHED',intention:'Retained preparation',debrief:{worked:'Retained history'}}]};
  const before=JSON.stringify(mocks.runtime.state);await select();mocks.runtime.sync.status=status;await act(async()=>renderer!.update(<CalendarTool/>));
  const label=renderer!.root.findByProps({'aria-label':'Saved Event Plan'}).children.join('');
  expect(label).toContain('PUBLISHED');expect(label).toContain('retained');expect(label).toContain(status.toLowerCase());expect(label).not.toContain('No saved plan linked');
  expect(JSON.stringify(mocks.runtime.state)).toBe(before);
 });
 it('shows missing plan truth independently of Calendar publication and preserves exact navigation IDs',async()=>{
  const before=JSON.stringify(mocks.runtime.state);await select();
  expect(text()).toContain('No saved plan linked');expect(text()).toContain('PUBLISHED');
  const hrefs=renderer!.root.findAllByType('a').map(row=>row.props.href);
  expect(hrefs).toContain('/tools/events?event=local-event');expect(hrefs).toContain('/operations/events/local-event');
  expect(JSON.stringify(mocks.runtime.state)).toBe(before);expect(mocks.runtime.setCalendarEventStatus).not.toHaveBeenCalled();
 });
 it('shows a stored plan status when it appears without changing the published Event',async()=>{
  await select();mocks.runtime.state={...mocks.runtime.state,eventPlans:[{id:'original-plan',eventId:'local-event',status:'PUBLISHED',intention:'Retained preparation'}]};
  const before=JSON.stringify(mocks.runtime.state);await act(async()=>renderer!.update(<CalendarTool/>));
  expect(text()).not.toContain('No saved plan linked');
  expect(renderer!.root.findByProps({'aria-label':'Saved Event Plan'}).children.join('')).toContain('PUBLISHED');
  expect(JSON.stringify(mocks.runtime.state)).toBe(before);expect(mocks.runtime.updateCalendarEvent).not.toHaveBeenCalled();
 });
});

