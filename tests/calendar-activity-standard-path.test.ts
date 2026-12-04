import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import * as React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import CalendarTool from '@/app/tools/calendar/page';
import EventBuilder from '@/app/tools/events/page';
import {generateRecurringActivities,saveRecurringSeries} from '@/domain/activity-recurrence';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';
import type {AccessProfile} from '@/config/access/permissions';
import type {ActivityRecurrenceSeries,StandardTemplateDefinition,ToolsState} from '@/domain/tools';

const mocks=vi.hoisted(()=>({query:new URLSearchParams(),replace:vi.fn(),profile:null as AccessProfile|null,runtime:{} as Record<string,any>}));
vi.mock('next/navigation',()=>({useSearchParams:()=>mocks.query,useRouter:()=>({replace:mocks.replace})}));
vi.mock('next/link',()=>({default:({children,...props}:any)=>React.createElement('a',props,children)}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:mocks.profile,user:{displayName:'Owner'}})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>mocks.runtime}));
vi.mock('@/components/ToolsNav',()=>({ToolsNav:()=>null}));
vi.mock('@/components/Primitives',()=>({PageHeader:()=>null}));
vi.mock('@/components/Wave2EventControlsBridge',()=>({Wave2EventControlsBridge:()=>null}));

const owner:AccessProfile={id:'owner',label:'Owner',mode:'USER',properties:['8335835769864192'],permissions:'ALL'};
const baseStandard=(id='existing',status:StandardTemplateDefinition['status']='PUBLISHED'):StandardTemplateDefinition=>({id,title:'Existing Activity Standard',area:'Activities',version:2,status,owner:'Activities',intent:'Bring guests together',criteria:[],evidence:'Event Command',verifier:'Management',frequency:'Weekly',failureResponse:'Review',changeNote:'v2',activityDefinition:{activityKey:'existing',title:'Existing Activity',start:'20:00',end:'22:00',location:'Rooftop',owner:'Activities',intention:'Bring guests together',guestPromise:'Hosted activity',successMeasures:[],dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],departmentWork:[],notes:''}});
const emptyState=():ToolsState=>({scheduleStatus:'DRAFT',scheduleAssignments:[],schedulePublications:{},people:[],calendarEvents:[],activityRecurrenceSeries:[],eventPlans:[],marketingItems:[],checklists:[],standards:[],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]});
let renderer:ReactTestRenderer|undefined;
const render=async(component=CalendarTool)=>{await act(async()=>{renderer=create(React.createElement(component));});};
const refresh=async(component=CalendarTool)=>{await act(async()=>{renderer!.update(React.createElement(component));});};
const text=()=>JSON.stringify(renderer!.toJSON());
const button=(label:string)=>renderer!.root.findAllByType('button').find(row=>row.children.join('')===label)!;
const link=(label:string)=>renderer!.root.findAllByType('a').find(row=>row.children.join('')===label)!;
const titleInput=()=>renderer!.root.findAllByType('input').find(row=>row.parent?.findAllByType('span').some(span=>span.children.join('')==='Activity title'))!;
const author=async()=>{
 mocks.query=new URLSearchParams('create=activity-standard&from=calendar&date=2026-10-09');
 await render(EventBuilder);
 await act(async()=>titleInput().props.onChange({target:{value:'New Field Activity'}}));
 await act(async()=>button('Create activity standard').props.onClick());
 await refresh(EventBuilder);
 return mocks.runtime.state.standards.at(-1) as StandardTemplateDefinition;
};

beforeEach(()=>{
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('window',{setInterval:()=>1,clearInterval:vi.fn(),setTimeout:vi.fn()});
 vi.stubGlobal('FormData',class {constructor(private fields:Record<string,string>){}get(key:string){return this.fields[key]??null}});
 mocks.query=new URLSearchParams();mocks.profile=owner;mocks.replace.mockReset();
 mocks.runtime={state:emptyState(),addCalendarEvent:vi.fn(),updateCalendarEvent:vi.fn(),setCalendarEventStatus:vi.fn(),generateMarketingForEvent:vi.fn(),saveEventPlanConfirmed:vi.fn(),applyActivityStandardToEvent:vi.fn(),cloneStandardVersion:vi.fn(),saveActivityRecurrence:vi.fn(),refreshActivityRecurrence:vi.fn(),upgradeActivityRecurrence:vi.fn(),saveStandardConfirmed:vi.fn(async(standard:StandardTemplateDefinition,expected:StandardTemplateDefinition|undefined)=>{
  const current=mocks.runtime.state.standards.find((row:StandardTemplateDefinition)=>row.id===standard.id);
  expect(current).toEqual(expected);
  mocks.runtime.state={...mocks.runtime.state,standards:current?mocks.runtime.state.standards.map((row:StandardTemplateDefinition)=>row.id===standard.id?standard:row):[...mocks.runtime.state.standards,standard]};
  return mocks.runtime.state.standards.find((row:StandardTemplateDefinition)=>row.id===standard.id);
 })};
});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.unstubAllGlobals();});

describe('Field A Calendar entry',()=>{
 it.each([1,5,30])('keeps %i published Standards visible alongside one creation action',async count=>{
  mocks.runtime.state.standards=Array.from({length:count},(_,i)=>baseStandard('std-'+i));await render();
  const selector=renderer!.root.findAllByType('select').find(row=>row.props.value==='std-0')!;
  expect(selector.findAllByType('option')).toHaveLength(count);
  expect(renderer!.root.findAllByType('a').filter(row=>row.children.join('')==='+ CREATE NEW ACTIVITY STANDARD')).toHaveLength(1);
 });
 it('zero published Standards provides an explicit non-dead-end creation route',async()=>{await render();expect(text()).toContain('NO PUBLISHED ACTIVITY STANDARDS');expect(link('+ CREATE NEW ACTIVITY STANDARD').props.href).toMatch(/^\/tools\/events\?create=activity-standard&from=calendar&date=/);expect(mocks.runtime.saveStandardConfirmed).not.toHaveBeenCalled();expect(mocks.runtime.addCalendarEvent).not.toHaveBeenCalled();});
 it('keeps drafts out of both the occurrence and recurrence published selectors',async()=>{mocks.runtime.state.standards=[baseStandard('draft','DRAFT'),baseStandard('review','IN_REVIEW'),baseStandard('published')];await render();const ids=renderer!.root.findAllByType('option').map(row=>row.props.value);expect(ids).toContain('published');expect(ids).not.toContain('draft');expect(ids).not.toContain('review');});
 it('carries the chosen date into the canonical builder',async()=>{await render();const date=renderer!.root.findAllByType('input').find(row=>row.props.name==='date')!;await act(async()=>date.props.onChange({target:{value:'2026-10-09'}}));expect(link('+ CREATE NEW ACTIVITY STANDARD').props.href).toContain('date=2026-10-09');});
 it('returns to the retained date and selects the newly published exact Standard ID',async()=>{mocks.query=new URLSearchParams('date=2026-10-09&standard=new');mocks.runtime.state.standards=[baseStandard('existing'),baseStandard('new')];await render();expect(renderer!.root.findAllByType('input').find(row=>row.props.name==='date')!.props.value).toBe('2026-10-09');expect(renderer!.root.findAllByType('select').some(row=>row.props.value==='new')).toBe(true);});
 it('never auto-selects an unpublished return ID',async()=>{mocks.query=new URLSearchParams('standard=draft');mocks.runtime.state.standards=[baseStandard('draft','DRAFT'),baseStandard('published')];await render();expect(renderer!.root.findAllByType('select').some(row=>row.props.value==='draft')).toBe(false);});
 it('selects the returned Standard even if canonical loading follows a stale cached list',async()=>{mocks.query=new URLSearchParams('standard=new');mocks.runtime.state.standards=[baseStandard('old')];await render();mocks.runtime.state={...mocks.runtime.state,standards:[baseStandard('old'),baseStandard('new')]};await refresh();expect(renderer!.root.findAllByType('select').some(row=>row.props.value==='new')).toBe(true);});
 it('pins an occurrence to the selected published ID and version',async()=>{mocks.runtime.state.standards=[baseStandard('new')];await render();await act(async()=>renderer!.root.findAllByType('form')[0].props.onSubmit({preventDefault(){},currentTarget:{date:'2026-10-09',reset:vi.fn()}}));expect(mocks.runtime.addCalendarEvent).toHaveBeenCalledWith(expect.objectContaining({activityStandardId:'new',activityStandardVersion:2,title:'Existing Activity',date:'2026-10-09'}),expect.stringMatching(/^EVT-[a-f0-9-]{36}$/));});
 it('shows honest guidance without granting a scheduling-only user Standard authority',async()=>{mocks.profile={...owner,permissions:['TOOLS','TOOLS_CALENDAR','EVENT_EDIT','EVENT_PUBLISH']};await render();expect(text()).toContain('Ask an authorized manager');expect(renderer!.root.findAllByType('a').some(row=>row.children.join('')==='+ CREATE NEW ACTIVITY STANDARD')).toBe(false);});
 it('does not offer a dead-end builder route when route permission is absent',async()=>{mocks.profile={...owner,permissions:['TOOLS','TOOLS_CALENDAR','STANDARD_EDIT']};await render();expect(text()).toContain('Ask an authorized manager');expect(renderer!.root.findAllByType('a').some(row=>String(row.props.href).includes('create=activity-standard'))).toBe(false);});
});

describe('Field A reuses governed Activity builder',()=>{
 it('opens all canonical fields without creating a Standard, event or plan on navigation',async()=>{mocks.query=new URLSearchParams('create=activity-standard&from=calendar');await render(EventBuilder);for(const label of ['Activity title','Owner','Start','End','Location','Expected attendance','Capacity','Intention','Guest promise','Dependencies','Contingencies','close conditions','Success targets','Master Execution Plan'])expect(text()).toContain(label);expect(mocks.runtime.saveStandardConfirmed).not.toHaveBeenCalled();expect(mocks.runtime.addCalendarEvent).not.toHaveBeenCalled();expect(mocks.runtime.saveEventPlanConfirmed).not.toHaveBeenCalled();expect(renderer!.root.findAllByType('select').some(row=>row.props['aria-label']==='Event occurrence')).toBe(false);});
 it('saves, reviews and publishes the same canonical Standard without a second persistence path',async()=>{
  const first=await author();expect(first.status).toBe('DRAFT');expect(first.version).toBe(1);expect(mocks.replace).toHaveBeenCalledWith(expect.stringContaining('standard='+first.id),{scroll:false});
  await act(async()=>button('Save standard draft').props.onClick());await refresh(EventBuilder);
  await act(async()=>button('Send standard to review').props.onClick());await refresh(EventBuilder);
  expect(mocks.runtime.state.standards).toHaveLength(1);expect(mocks.runtime.state.standards[0].status).toBe('IN_REVIEW');
  await act(async()=>button('Publish standard v1').props.onClick());await refresh(EventBuilder);
  expect(mocks.runtime.state.standards).toHaveLength(1);expect(mocks.runtime.state.standards[0]).toMatchObject({id:first.id,status:'PUBLISHED',version:1});
  const back=link('RETURN TO HOUSE CALENDAR').props.href;expect(back).toContain('date=2026-10-09');expect(back).toContain('standard='+first.id);
  expect(text()).toContain('published. Canonical saved values confirmed.');expect(text()).toContain('RETURN TO HOUSE CALENDAR');expect(mocks.runtime.saveStandardConfirmed).toHaveBeenCalledTimes(4);
  expect(mocks.runtime.state.calendarEvents).toHaveLength(0);expect(mocks.runtime.state.eventPlans).toHaveLength(0);
 });
 it('never edits an existing same-title Standard automatically',async()=>{const prior={...baseStandard(),title:'New Field Activity Activity Standard',activityDefinition:{...baseStandard().activityDefinition!,activityKey:'new-field-activity'}};mocks.runtime.state.standards=[prior];const first=await author();expect(first.id).not.toBe(prior.id);expect(first.version).toBe(1);expect(mocks.runtime.state.standards[0]).toEqual(prior);});
 it('reloads the saved draft by exact ID and continues its lifecycle without duplication',async()=>{
  const first=await author();await act(async()=>renderer!.unmount());mocks.runtime.state=JSON.parse(JSON.stringify(mocks.runtime.state));mocks.query=new URLSearchParams('create=activity-standard&from=calendar&standard='+first.id);await render(EventBuilder);
  expect(titleInput().props.value).toBe('New Field Activity');await act(async()=>button('Save standard draft').props.onClick());expect(mocks.runtime.state.standards).toHaveLength(1);
 });
 it('does not silently create a replacement if the saved ID cannot be loaded',async()=>{mocks.query=new URLSearchParams('create=activity-standard&standard=missing');await render(EventBuilder);expect(button('Create activity standard').props.disabled).toBe(true);await act(async()=>titleInput().props.onChange({target:{value:'Do not duplicate'}}));await act(async()=>button('Create activity standard').props.onClick());expect(mocks.runtime.saveStandardConfirmed).not.toHaveBeenCalled();expect(text()).toContain('Saved Activity Standard is unavailable');});
 it('does not offer publication to an editor without STANDARD_PUBLISH',async()=>{mocks.profile={...owner,permissions:['TOOLS','TOOLS_EVENT_BUILDER','STANDARD_EDIT']};await author();expect(button('Publish standard v1').props.disabled).toBe(true);await act(async()=>button('Publish standard v1').props.onClick());expect(mocks.runtime.state.standards[0].status).toBe('DRAFT');});
 it('blocks direct shortcut authoring for scheduling-only users',async()=>{mocks.profile={...owner,permissions:['TOOLS','TOOLS_EVENT_BUILDER','EVENT_EDIT','EVENT_PUBLISH']};mocks.query=new URLSearchParams('create=activity-standard');await render(EventBuilder);expect(text()).toContain('Ask an authorized manager');expect(button('Create activity standard')).toBeUndefined();expect(mocks.runtime.saveStandardConfirmed).not.toHaveBeenCalled();});
 it('shows canonical save rejection and never claims publication succeeded',async()=>{await author();mocks.runtime.saveStandardConfirmed.mockRejectedValueOnce(new Error('Permission required: STANDARD_PUBLISH.'));await act(async()=>button('Publish standard v1').props.onClick());await refresh(EventBuilder);expect(renderer!.root.findAllByProps({role:'alert'})[0].children.join('')).toContain('STANDARD_PUBLISH');expect(mocks.runtime.state.standards[0].status).toBe('DRAFT');expect(link('RETURN TO HOUSE CALENDAR').props.href).not.toContain('standard=');});
 it('publishes a new Standard usable by the unchanged weekly recurrence engine',async()=>{
  const first=await author();await act(async()=>button('Publish standard v1').props.onClick());const current=mocks.runtime.state as ToolsState;
  const series:ActivityRecurrenceSeries={id:'series',activityKey:first.activityDefinition!.activityKey,title:first.activityDefinition!.title,frequency:'WEEKLY',weekday:5,startDate:'2026-10-09',active:true,skippedDates:[],activityStandardId:first.id,activityStandardVersion:1,createdAt:'2026-10-02T16:00:00Z',createdBy:'Owner',updatedAt:'2026-10-02T16:00:00Z',updatedBy:'Owner'};
  const clock={date:'2026-10-02',time:'10:00',iso:'2026-10-02T16:00:00Z'},generated=saveRecurringSeries(current,series,clock).state;
  expect(generated.calendarEvents.length).toBeGreaterThan(8);expect(generated.calendarEvents.every(row=>row.activityStandardId===first.id&&row.activityStandardVersion===1)).toBe(true);
  expect(generated.eventPlans.every(row=>row.activityStandardId===first.id)).toBe(true);expect(generateRecurringActivities(generated,series.id,clock).created).toBe(0);
 });
 it('preserves canonical Standard fields through reload and draft save',async()=>{const canonical={...baseStandard('saved','DRAFT'),activityDefinition:{...baseStandard().activityDefinition!,expectedAttendance:35,capacity:45,ticketPrice:50,dependencies:['Bar ready'],contingencies:['Rain plan'],contentCapture:['Photo'],closeConditions:['Reset house'],departmentWork:[{id:'work',sourceActionId:'work',department:'Bar' as const,task:'Prepare bar',status:'OPEN' as const}],notes:'Existing instructions'}};mocks.runtime.state.standards=[canonical];mocks.query=new URLSearchParams('create=activity-standard&standard=saved');await render(EventBuilder);await act(async()=>button('Save standard draft').props.onClick());expect(mocks.runtime.state.standards[0].activityDefinition).toMatchObject(canonical.activityDefinition);});
 it('keeps the existing published occurrence locked and uses canonical version cloning',async()=>{const standard=baseStandard();mocks.runtime.state.standards=[standard];mocks.runtime.state.calendarEvents=[{id:'occurrence',type:'ACTIVITY',title:standard.activityDefinition!.title,date:'2026-10-09',start:'20:00',end:'22:00',location:'Rooftop',owner:'Activities',status:'PUBLISHED',guestFacing:true,activityStandardId:standard.id,activityStandardVersion:2}];const before=JSON.stringify(mocks.runtime.state);await render(EventBuilder);expect(titleInput().props.disabled).toBe(true);await act(async()=>button('Create v3 revision').props.onClick());expect(mocks.runtime.cloneStandardVersion).toHaveBeenCalledWith(standard.id);expect(JSON.stringify(mocks.runtime.state)).toBe(before);});
 it('server still denies Standard writes/publication to scheduling-only authority',()=>{const before=emptyState(),actor={id:'real',displayName:'Manager',userCode:'01'},after={...before,standards:[baseStandard()]};expect(sharedToolsDenial(before,after,{...owner,permissions:['EVENT_EDIT','EVENT_PUBLISH']},actor)).toMatch(/STANDARD_EDIT/);expect(sharedToolsDenial(before,after,{...owner,permissions:['STANDARD_EDIT']},actor)).toMatch(/STANDARD_PUBLISH/);});
});
