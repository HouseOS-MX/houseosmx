import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {AccessProfile} from '@/config/access/permissions';
import {calendarSupportState} from './fixtures/calendar-draft-support';
import type {EventPlan,ToolsState} from '@/domain/tools';
const mocks=vi.hoisted(()=>({state:null as ToolsState|null,profile:null as AccessProfile|null,sync:'SYNCED',publish:vi.fn(),eventId:'local-event'}));
vi.mock('next/navigation',()=>({useSearchParams:()=>new URLSearchParams('date=2026-08-14'),useParams:()=>({id:mocks.eventId})}));
vi.mock('next/link',()=>({default:({children,...props}:React.ComponentProps<'a'>)=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:mocks.profile,user:{id:'synthetic-manager',displayName:'Synthetic Manager'}})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:mocks.state,sync:{status:mocks.sync},setCalendarEventStatus:mocks.publish,refreshToolsConfirmed:vi.fn()})}));
vi.mock('@/components/ToolsNav',()=>({ToolsNav:()=>null}));
vi.mock('@/components/Primitives',()=>({PageHeader:()=>null}));
vi.mock('@/components/ActivityRecurrencePanel',()=>({ActivityRecurrencePanel:()=>null}));
import CalendarTool from '@/app/tools/calendar/page';
import EventCommandPage from '@/app/operations/events/[id]/page';
let view:ReactTestRenderer|undefined;
const text=()=>{const flatten=(node:any):string=>node===null?'':typeof node==='string'?node:Array.isArray(node)?node.map(flatten).join(''):flatten(node.children);return flatten(view!.toJSON());};
const button=(title:string)=>view!.root.findAllByType('button').find(row=>row.children.join('')===title)!;
const mount=async(element:React.ReactElement)=>act(async()=>{view=create(element)});
beforeEach(()=>{
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('window',{setInterval:()=>1,clearInterval:vi.fn(),sessionStorage:{getItem:()=>null,setItem:()=>{},removeItem:()=>{}}});
 mocks.state=calendarSupportState();mocks.state.eventPlans=mocks.state.eventPlans.filter(p=>p.eventId!=='local-event');
 mocks.profile={id:'synthetic-manager',label:'Manager',mode:'USER',permissions:'ALL',properties:'ALL'};mocks.sync='SYNCED';mocks.publish=vi.fn();
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({ok:true,revision:2,event:mocks.state!.calendarEvents[0],plan:mocks.state!.eventPlans.find(p=>p.eventId==='local-event')||null,approvedActions:[],requirements:[],requirementsState:'AVAILABLE',requirementCounts:null,nightBarRevenue:{state:'UNKNOWN'},canEditDebrief:false,debriefPeople:[],marketing:[],history:[]})));
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals()});
it('shows plan status and the warning in Calendar list and the selected week Event',async()=>{
 await mount(<CalendarTool/>);await act(async()=>button('List').props.onClick());expect(text()).toContain('Missing');expect(text()).toContain('Event scheduled — no published operating plan');
 await act(async()=>button('Week').props.onClick());const row=view!.root.findAllByType('button').find(b=>b.findAllByType('b').some(n=>n.children.join('')==='LOCAL Friday Party Event'))!;
 await act(async()=>row.props.onClick());expect(text()).toContain('No execution checklist is available');
 expect(view!.root.findAllByType('a').filter(a=>a.children.join('')==='Open existing Event in Builder').map(a=>a.props.href)).toEqual(['/tools/events?event=local-event']);
});
it('keeps informational Calendar publishing available and submits the existing Event identity only',async()=>{
 mocks.state!.calendarEvents[0].status='DRAFT';await mount(<CalendarTool/>);await act(async()=>button('List').props.onClick());await act(async()=>button('Publish').props.onClick());
 expect(mocks.publish).toHaveBeenCalledWith('local-event','PUBLISHED');expect(mocks.state!.eventPlans.some(p=>p.eventId==='local-event')).toBe(false);
});
it('marks unavailable canonical Tools state unconfirmed and hides unauthorized Builder links',async()=>{
 mocks.sync='OFFLINE';mocks.profile!.permissions=['TOOLS_CALENDAR','EVENTS_VIEW'];await mount(<CalendarTool/>);await act(async()=>button('List').props.onClick());
 expect(text()).toContain('Unconfirmed');expect(view!.root.findAllByType('a').some(a=>String(a.props.href).startsWith('/tools/events?event='))).toBe(false);
});
it.each(['DRAFT','IN_REVIEW','PUBLISHED',null] as const)('Event Command renders canonical %s status without changing the plan',async status=>{
 if(status){const plan={...calendarSupportState().eventPlans[0],status};mocks.state!.eventPlans.push(plan as EventPlan);}
 const before=JSON.stringify(mocks.state);await mount(<EventCommandPage/>);
 expect(text()).toContain('Calendar Event: ');expect(text()).toContain('Execution plan: ');
 expect(text().includes('Event scheduled — no published operating plan')).toBe(status!=='PUBLISHED');
 expect(text().includes('Master Execution Plan')).toBe(status!==null);
 if(status&&status!=='PUBLISHED'){expect(text()).toContain('PLAN NOT PUBLISHED');expect(text()).not.toContain('All required approved actions are present in live execution');}
 expect(JSON.stringify(mocks.state)).toBe(before);
 expect(vi.mocked(fetch).mock.calls.every(([,init])=>!init?.method||init.method==='GET')).toBe(true);
});

