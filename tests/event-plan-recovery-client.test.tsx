import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {sourceState} from './fixtures/event-to-activity';
import type {EventPlan,ToolsState} from '@/domain/tools';
const runtime=vi.hoisted(()=>({state:null as ToolsState|null,canonical:undefined as EventPlan|undefined,save:vi.fn(),marketing:vi.fn()}));
const query=new URLSearchParams('event=synthetic-late-event');
vi.mock('next/navigation',()=>({useSearchParams:()=>query,usePathname:()=>'/tools/events',useRouter:()=>({replace:vi.fn()})}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:{permissions:'ALL',properties:'ALL'}})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:runtime.state,saveEventPlanConfirmed:runtime.save,generateMarketingForEvent:runtime.marketing})}));
vi.mock('@/components/EventLeadIdentityAssignment',()=>({EventLeadIdentityAssignment:()=>null}));
vi.mock('@/components/RecreateBriefPanel',()=>({RecreateBriefPanel:()=>null}));
vi.mock('@/components/Wave2EventControlsBridge',()=>({Wave2EventControlsBridge:()=>null}));
import EventBuilder from '@/app/tools/events/page';
let view:ReactTestRenderer|undefined;
const button=(name:string)=>view!.root.findAllByType('button').find(b=>b.children.join('')===name)!;
const edit=async(value:string)=>act(async()=>view!.root.findByProps({'aria-label':'Intention'}).props.onChange({target:{value}}));
beforeEach(()=>{
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 runtime.state=sourceState();runtime.state.calendarEvents=[{id:'synthetic-late-event',title:'Synthetic late Event',type:'EVENT',date:'2026-10-22',start:'16:30',end:'22:30',location:'Synthetic roof',owner:'Management',status:'PUBLISHED',promise:'Synthetic guest promise',guestFacing:true}];runtime.state.eventPlans=[];runtime.canonical=undefined;runtime.marketing.mockReset();
 runtime.save.mockReset().mockImplementation(async(next:EventPlan,expected:EventPlan|undefined)=>{
  if(JSON.stringify(expected)!==JSON.stringify(runtime.canonical))throw Error('Event plan changed. Reload and review before saving; nothing was overwritten.');
  runtime.canonical={...structuredClone(next),humanAttribution:{created:{actorUserId:'synthetic-manager',actorName:'Synthetic Manager',actorRole:'General Manager',actorUserCode:'82'}}};runtime.state!.eventPlans=[runtime.canonical];return runtime.canonical;
 });
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals()});
it('uses each attributed canonical receipt through first Save, review and publish without a false conflict',async()=>{
 await act(async()=>{view=create(<EventBuilder/>)});await edit('Synthetic real-equivalent late plan');
 for(const label of ['Save draft','Send to review','Publish event plan'])await act(async()=>button(label).props.onClick());
 expect(runtime.save).toHaveBeenCalledTimes(3);expect(runtime.canonical!.status).toBe('PUBLISHED');expect(runtime.save.mock.calls[1][1].humanAttribution).toBeDefined();expect(runtime.marketing).toHaveBeenCalledOnce();expect(JSON.stringify(view!.toJSON())).not.toContain('Event plan changed.');
});
it('retains newer planning text while adopting the canonical Save baseline',async()=>{
 await act(async()=>{view=create(<EventBuilder/>)});await edit('Earlier submitted plan');
 const persist=runtime.save.getMockImplementation()!;let release!:()=>void;runtime.save.mockImplementationOnce(async(...args:any[])=>{const saved=await persist(...args);await new Promise<void>(resolve=>{release=resolve});return saved});
 await act(async()=>{void button('Save draft').props.onClick()});await edit('Newer planning text');await act(async()=>release());
 expect(view!.root.findByProps({'aria-label':'Intention'}).props.value).toBe('Newer planning text');
 await act(async()=>button('Send to review').props.onClick());expect(runtime.canonical!.intention).toBe('Newer planning text');expect(runtime.canonical!.status).toBe('IN_REVIEW');
});
