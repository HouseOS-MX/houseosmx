import React from 'react';
import {webcrypto} from 'node:crypto';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,expect,it,vi} from 'vitest';
const fixture=vi.hoisted(()=>({plan:{id:'plan',eventId:'event',status:'PUBLISHED',intention:'Synthetic',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'',departmentWork:[{id:'action',task:'Prepare',department:'Bar',owner:'Lead',status:'OPEN'}]}}));
vi.mock('next/navigation',()=>({useParams:()=>({id:'event'})}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'lead',role:'Bar',displayName:'Lead'},profile:{permissions:['EVENT_CHECKLIST_EXECUTE'],properties:['8335835769864192']}})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:{eventPlans:[fixture.plan],calendarEvents:[]},saveEventPlanConfirmed:vi.fn()})}));
vi.mock('@/components/EventDaySheet',()=>({EventDaySheet:({onActionSave}:any)=><button onClick={()=>onActionSave('action',{status:'DONE',observation:'Prepared'})}>Execute assigned action</button>}));
vi.mock('@/components/EventResultsPanel',()=>({EventResultsPanel:({plan,onChange,debriefEditable}:any)=><button disabled={!debriefEditable} onClick={()=>onChange({...plan,debrief:{worked:'Prepared',improve:'Earlier',surprised:'Attendance',nextChange:'Start earlier',improvementOwner:'',standardRevision:''}})}>Enter debrief</button>}));
import EventCommandPage from '@/app/operations/events/[id]/page';
afterEach(()=>vi.unstubAllGlobals());
it('uses the newly saved canonical execution revision for a subsequent assigned-lead debrief save',async()=>{
 let releaseHash!:()=>void;const hashGate=new Promise<void>(resolve=>{releaseHash=resolve});
 vi.stubGlobal('crypto',{randomUUID:()=>webcrypto.randomUUID(),subtle:{digest:async(...args:Parameters<typeof webcrypto.subtle.digest>)=>{await hashGate;return webcrypto.subtle.digest(...args)}}});
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const cache=new Map<string,string>();vi.stubGlobal('window',{sessionStorage:{getItem:(key:string)=>cache.get(key)??null,setItem:(key:string,value:string)=>cache.set(key,value),removeItem:(key:string)=>cache.delete(key)}});
 let canonical:any=structuredClone(fixture.plan),revision=1;const event={id:'event',title:'Synthetic',type:'EVENT',date:'2026-10-09',start:'19:00',end:'22:00',location:'Bar',owner:'Lead',status:'PUBLISHED',guestFacing:false};
 // Complete legacy response: this suite retains rolling-response compatibility.
 const payload=()=>({ok:true,revision,event,plan:canonical,nightBarRevenue:{state:'UNKNOWN',basis:'NET_FINISHED_ORDER_SALES',serviceDate:event.date,explanation:'Synthetic canonical report unavailable'},canEditDebrief:true,canExecuteAssignedActions:true,debriefPeople:[],approvedActions:fixture.plan.departmentWork,requirements:null,requirementsState:'UNAVAILABLE',requirementCounts:null,marketing:[],history:[],planPublished:true});
 const requests:any[]=[];
 const reads:string[]=[];
 vi.stubGlobal('fetch',async(url:string,options?:RequestInit)=>{if(!options?.method){reads.push(url);return Response.json(url.endsWith('?view=save-confirmation')||url.endsWith('/execution')?{ok:true,revision,event:{id:event.id,date:event.date,status:event.status},plan:canonical}:payload());}const body=JSON.parse(options.body as string);requests.push({url,body});if(url.endsWith('/execution')){canonical={...canonical,departmentWork:[{...canonical.departmentWork[0],status:'DONE',observation:'Prepared'}],humanAttribution:{updated:{actorUserId:'lead'}}};return Response.json({ok:true,revision:++revision,plan:canonical});}expect(revision).toBe(2);expect(body.expectedPlan).toEqual(canonical);expect(body.requestId).toMatch(/^[0-9a-f-]{36}$/);expect(body.occurrenceDate).toBe(event.date);canonical={...canonical,debrief:body.debrief};return Response.json({ok:true,revision:++revision,plan:canonical});});
 let renderer!:ReactTestRenderer;await act(async()=>{renderer=create(<EventCommandPage/>)});
 const button=(label:string)=>renderer.root.findAllByType('button').find(node=>node.children.join('')===label)!;
 await act(async()=>button('Execute assigned action').props.onClick());
 await act(async()=>button('Enter debrief').props.onClick());
 await act(async()=>button('Save event debrief').props.onClick());
 // The UI's void click starts a real asynchronous intent hash; it is not the save's completion promise.
 expect(requests.map(row=>row.url)).toEqual(['/api/events/event/execution']);
 releaseHash();
 await vi.waitFor(async()=>{await act(async()=>{});expect(JSON.stringify(renderer.toJSON())).toContain('Debrief saved.');});
 expect(requests.map(row=>row.url)).toEqual(['/api/events/event/execution','/api/events/event/command']);expect(reads).toEqual(['/api/events/event/command?view=brief','/api/events/event/execution','/api/events/event/command?view=save-confirmation']);expect(revision).toBe(3);expect(canonical.debrief.worked).toBe('Prepared');expect(JSON.stringify(renderer.toJSON())).toContain('Debrief saved.');expect(cache.size).toBe(0);await act(async()=>renderer.unmount());
});
