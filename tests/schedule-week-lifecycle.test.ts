import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import React,{createElement,useState} from 'react';
import {AccessGate,useAccessSession} from '@/components/AccessGate';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {ToolsRuntimeProvider,useToolsRuntime} from '@/components/ToolsRuntime';
import type {ToolsState} from '@/domain/tools';
import {applyScheduleChanges} from '@/domain/schedule-write';
import {clearClientSecurity,getClientSecuritySnapshot} from '@/lib/client-security-context';
const mocks=vi.hoisted(()=>({commit:vi.fn(),accept:vi.fn(),request:vi.fn(),failure:false,readFailure:false,unavailable:false,userId:'synthetic-actor',poll:()=>{},listeners:{} as Record<string,()=>void>}));
const monday={id:'mon',date:'2026-10-19',function:'Front Desk' as const,position:'Shift',person:'Synthetic',personId:'person',start:'08:00',end:'12:00',location:'Apapacho',status:'PUBLISHED' as const};
const tuesday={...monday,id:'tue',date:'2026-10-20',start:'12:00',end:'16:00'},nextWeek={...monday,id:'next',date:'2026-10-26'};
const seedState:ToolsState={scheduleStatus:'PUBLISHED',scheduleAssignments:[monday,tuesday,nextWeek],schedulePublications:{'2026-10-19':{weekStart:'2026-10-19',status:'PUBLISHED'},'2026-10-26':{weekStart:'2026-10-26',status:'PUBLISHED'}},people:[{id:'person',name:'Synthetic',phone:'',active:true,primaryFunction:'Front Desk',functions:['Front Desk']}],calendarEvents:[],eventPlans:[],marketingItems:[],checklists:[],standards:[],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]};
vi.mock('@/lib/use-shared-state',()=>({useSharedState:()=>({state:seedState,sync:{status:'SYNCED',revision:1},commit:mocks.commit,acceptCanonical:mocks.accept})}));
let runtime:ReturnType<typeof useToolsRuntime>,renderer:ReactTestRenderer,stored:ToolsState;
function Probe(){runtime=useToolsRuntime();return null;}
beforeEach(async()=>{
 clearClientSecurity();stored=structuredClone(seedState);mocks.commit.mockReset();mocks.accept.mockReset();mocks.request.mockReset();mocks.failure=false;mocks.readFailure=false;mocks.unavailable=false;mocks.userId='synthetic-actor';mocks.listeners={};
 vi.stubGlobal('window',{location:{origin:'http://s1r.test'},setInterval:(fn:()=>void)=>{mocks.poll=fn;return 1},clearInterval:vi.fn(),addEventListener:(name:string,fn:()=>void)=>mocks.listeners[name]=fn,removeEventListener:vi.fn()});
 mocks.request.mockImplementation(async(_url,options)=>{if(options?.method==='PATCH'){if(mocks.failure)return Response.json({error:'Synthetic conflict; nothing saved.'},{status:409});stored=applyScheduleChanges(stored,JSON.parse(options.body).changes);return Response.json({ok:true,revision:2})}return mocks.readFailure?new Response('',{status:413}):Response.json({scope:'tools',revision:2,state:stored,updatedAt:null,updatedBy:'Synthetic'});});
 vi.stubGlobal('fetch',async(input:RequestInfo|URL,init?:RequestInit)=>String(input)==='/api/auth/status'?(mocks.unavailable?Response.json({code:'AUTH_PROVIDER_UNAVAILABLE'},{status:503}):Response.json({authenticated:true,user:{id:mocks.userId,userCode:'21',displayName:'Synthetic',role:'General Manager',active:true},profile:{properties:['8335835769864192'],permissions:'ALL'},needsBootstrap:false})):mocks.request(input,init));
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-14T18:00:00Z'));
 await act(async()=>{renderer=create(createElement(AccessGate,null,createElement(ToolsRuntimeProvider,null,createElement(Probe))))});
 expect(getClientSecuritySnapshot().phase).toBe('VERIFIED');
});
afterEach(async()=>{await act(async()=>renderer.unmount());clearClientSecurity();vi.useRealTimers();vi.unstubAllGlobals()});
it('sends only changed Schedule records and accepts authoritative readback, retaining shared weeks',async()=>{await act(async()=>runtime.updateScheduleAssignment('mon',{location:'New desk'}));expect(stored.scheduleAssignments.map(r=>[r.id,r.status])).toEqual([['mon','PUBLISHED'],['tue','PUBLISHED'],['next','PUBLISHED']]);expect(stored.schedulePublications).toEqual(seedState.schedulePublications);expect(mocks.commit).not.toHaveBeenCalled();expect(mocks.request.mock.calls[0][0]).toBe('/api/schedule');expect(JSON.parse(mocks.request.mock.calls[0][1].body).changes).toHaveLength(1);expect(mocks.accept).toHaveBeenCalledWith(expect.objectContaining({state:stored,revision:2}));});
it('removes only the selected assignment through the narrow endpoint',async()=>{await act(async()=>runtime.removeScheduleAssignment('mon'));expect(stored.scheduleAssignments.map(r=>r.id)).toEqual(['tue','next']);expect(stored.schedulePublications).toEqual(seedState.schedulePublications);expect(mocks.commit).not.toHaveBeenCalled();});
it('does not claim success or accept a failed write',async()=>{mocks.failure=true;await expect(runtime.removeScheduleAssignment('mon')).rejects.toThrow('Synthetic conflict');expect(mocks.accept).not.toHaveBeenCalled();expect(stored).toEqual(seedState);});
it('distinguishes a successful save from an unavailable 413 canonical readback',async()=>{mocks.readFailure=true;await act(async()=>{await expect(runtime.removeScheduleAssignment('mon')).rejects.toThrow('Save unconfirmed');});expect(stored.scheduleAssignments.some(r=>r.id==='mon')).toBe(false);expect(mocks.accept).not.toHaveBeenCalled();expect(runtime.scheduleSave.phase).toBe('UNCONFIRMED');mocks.readFailure=false;await act(async()=>runtime.checkScheduleSave());expect(runtime.scheduleSave.phase).toBe('CONFIRMED');expect(mocks.request.mock.calls.filter(call=>call[1]?.method==='PATCH')).toHaveLength(1);expect(mocks.accept).toHaveBeenCalledWith(expect.objectContaining({state:stored,revision:2}));});

function ScheduleDraft(){
 const [location,setLocation]=useState('');const {user}=useAccessSession();runtime=useToolsRuntime();
 return createElement('section',null,createElement('input',{'aria-label':'Unsaved Schedule location',value:location,onChange:(event:{target:{value:string}})=>setLocation(event.target.value)}),createElement('p',null,user.id));
}
async function mountVerifiedSchedule(){
 await act(async()=>renderer.unmount());
 await act(async()=>{renderer=create(createElement(AccessGate,null,createElement(ToolsRuntimeProvider,null,createElement(ScheduleDraft))))});
 expect(getClientSecuritySnapshot().phase).toBe('VERIFIED');
 await act(async()=>renderer.root.findByProps({'aria-label':'Unsaved Schedule location'}).props.onChange({target:{value:'Genuine isolated desk change'}}));
}
it('B3M retains the Schedule draft, blocks its PATCH during uncertainty and saves after same-identity recovery',async()=>{
 await mountVerifiedSchedule();mocks.unavailable=true;await act(async()=>mocks.listeners.focus());
 expect(renderer.root.findByProps({'aria-label':'Unsaved Schedule location'}).props.value).toBe('Genuine isolated desk change');
 expect(renderer.root.findByProps({className:'session-work-paused'}).props.inert).toBe(true);
 const before=structuredClone(stored);await expect(runtime.updateScheduleAssignment('mon',{location:'Genuine isolated desk change'})).rejects.toThrow('Session verification');
 expect(stored).toEqual(before);expect(mocks.request.mock.calls.some(call=>call[1]?.method==='PATCH')).toBe(false);
 mocks.unavailable=false;await act(async()=>mocks.poll());expect(renderer.root.findByProps({'aria-label':'Unsaved Schedule location'}).props.value).toBe('Genuine isolated desk change');
 await act(async()=>runtime.updateScheduleAssignment('mon',{location:'Genuine isolated desk change'}));
 expect(stored.scheduleAssignments.find(row=>row.id==='mon')?.location).toBe('Genuine isolated desk change');expect(mocks.accept).toHaveBeenCalled();

});
it('B3M never transfers the retained Schedule draft to a different verified immutable identity',async()=>{
 await mountVerifiedSchedule();mocks.unavailable=true;await act(async()=>mocks.poll());
 mocks.userId='synthetic-second-manager';mocks.unavailable=false;await act(async()=>mocks.listeners.pageshow());
 expect(renderer.root.findByProps({'aria-label':'Unsaved Schedule location'}).props.value).toBe('');
 expect(JSON.stringify(renderer.toJSON())).toContain('synthetic-second-manager');expect(mocks.request.mock.calls.some(call=>call[1]?.method==='PATCH')).toBe(false);

});
it('Schedule editing requires Tools readback but never requests or writes the global House document',async()=>{
 await act(async()=>runtime.updateScheduleAssignment('mon',{location:'Isolated desk'}));
 expect(mocks.request.mock.calls.map(call=>call[0])).toEqual(['/api/schedule','/api/shared/tools']);expect(mocks.commit).not.toHaveBeenCalled();
});
