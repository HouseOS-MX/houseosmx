import React from 'react';
import {startTestDraftSession} from './helpers/staff-draft-session';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {CalendarEvent,EventPlan} from '@/domain/tools';
const runtime=vi.hoisted(()=>({refresh:vi.fn(),profile:{permissions:'ALL',properties:'ALL'}}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-editor'},profile:runtime.profile})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({refreshToolsConfirmed:runtime.refresh})}));
import {EventCommandExecution} from '@/components/EventCommandExecution';
const event:CalendarEvent={id:'synthetic',title:'Synthetic event',type:'EVENT',date:'2026-11-12',start:'19:00',end:'23:00',location:'Bar',owner:'Lead',status:'PUBLISHED',guestFacing:false};
const initial:EventPlan={id:'synthetic-plan',eventId:event.id,status:'PUBLISHED',intention:'Synthetic',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'',departmentWork:['First','Second','Third'].map((task,index)=>({id:String(index),task,department:'Bar',owner:'Lead',status:'OPEN'}))};
const deferred=<T,>()=>{let resolve!:(value:T)=>void;return{promise:new Promise<T>(r=>{resolve=r}),resolve:(value:T)=>resolve(value)}};
let renderer:ReactTestRenderer|undefined,canonical:EventPlan,revision:number;
const row=(name:string)=>renderer!.root.findByProps({'aria-label':`Day Sheet action ${name}`});
const save=(name:string)=>row(name).findAllByType('button').find(b=>b.children.join('')==='Save action update')!.props.onClick();
const edit=(name:string,value:string)=>row(name).findByProps({'aria-label':`Operational observation for ${name}`}).props.onChange({target:{value}});
const mount=async()=>act(async()=>{renderer=create(<EventCommandExecution event={event} plan={canonical} revision={revision} approvedActions={[]} canExecuteAssignedActions onSaved={()=>{}}/>)});
const read=()=>Response.json({ok:true,event,plan:canonical,revision});
const commit=(init:RequestInit)=>{const body=JSON.parse(String(init.body)),index=canonical.departmentWork!.findIndex(a=>a.id===body.actionId);expect(body.expectedAction).toEqual(canonical.departmentWork![index]);canonical={...canonical,departmentWork:canonical.departmentWork!.map((a,i)=>i===index?{...a,...body.patch}:a)};revision++;return Response.json({ok:true,plan:canonical,revision})};
beforeEach(()=>{startTestDraftSession();canonical=structuredClone(initial);revision=10;runtime.profile={permissions:'ALL',properties:'ALL'};runtime.refresh=vi.fn();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{setInterval,clearInterval})});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.unstubAllGlobals()});

it('confirms from PATCH and independent occurrence GET without waiting for full Tools refresh',async()=>{
 runtime.refresh.mockImplementation(()=>new Promise(()=>{}));
 const requests:string[]=[];vi.stubGlobal('fetch',async(url:string,init?:RequestInit)=>{requests.push(`${init?.method||'GET'} ${url}`);return init?.method==='PATCH'?commit(init):read()});
 await mount();await act(async()=>{edit('First','Saved first')});await act(async()=>save('First'));
 expect(requests).toEqual(['/api/events/synthetic/execution','/api/events/synthetic/execution'].map((url,i)=>`${i?'GET':'PATCH'} ${url}`));
 expect(runtime.refresh).not.toHaveBeenCalled();expect(row('First').findByProps({role:'status'}).children.join('')).toContain('Canonical readback confirmed');
 await act(async()=>renderer!.unmount());renderer=undefined;await mount();expect(row('First').findByProps({'aria-label':'Operational observation for First'}).props.value).toBe('Saved first');
});

it('accepts the next independent item immediately, bounds overlap, and never silently drops a third attempt',async()=>{
 const first=deferred<void>(),second=deferred<void>(),requests:string[]=[];
 vi.stubGlobal('fetch',async(_url:string,init?:RequestInit)=>{if(init?.method!=='PATCH')return read();const id=JSON.parse(String(init.body)).actionId;requests.push(id);await(id==='0'?first.promise:second.promise);return commit(init)});
 await mount();await act(async()=>{edit('First','First input');edit('Second','Second input');edit('Third','Third retained input')});
 const submit=row('First').findAllByType('button').find(b=>b.children.join('')==='Save action update')!.props.onClick;
 await act(async()=>{submit();submit();save('Second');save('Third')});
 expect(requests).toEqual(['0','1']);expect(row('First').findAllByProps({role:'status'})[0].children.join('')).toContain('pending');
 expect(row('Third').findByProps({role:'alert'}).children.join('')).toContain('not sent');
 await act(async()=>second.resolve());await act(async()=>first.resolve());
 expect(canonical.departmentWork!.slice(0,2).map(a=>a.observation)).toEqual(['First input','Second input']);
 expect(row('First').findByProps({'aria-label':'Operational observation for First'}).props.value).toBe('First input');
 expect(row('Second').findByProps({'aria-label':'Operational observation for Second'}).props.value).toBe('Second input');
 await act(async()=>save('Third'));expect(requests).toEqual(['0','1','2']);expect(canonical.departmentWork![2].observation).toBe('Third retained input');
});

it.each([403,409,503,'lost response','readback unavailable'] as const)('keeps the failed item visible after %s while another independent item can succeed',async failure=>{
 let accepted=false;
 vi.stubGlobal('fetch',async(_url:string,init?:RequestInit)=>{
  if(init?.method==='PATCH'){
   const id=JSON.parse(String(init.body)).actionId;
   if(id!=='0')return commit(init);
   if(failure==='lost response'){commit(init);throw Error('Response lost')}
   if(failure==='readback unavailable'){accepted=true;return commit(init)}
   return Response.json({ok:false,error:'Synthetic denial or conflict'},{status:failure});
  }
  if(accepted){accepted=false;return Response.json({ok:false},{status:503})}return read();
 });
 await mount();await act(async()=>edit('First','Retained uncertain input'));await act(async()=>save('First'));
 expect(row('First').findByProps({'aria-label':'Operational observation for First'}).props.value).toBe('Retained uncertain input');
 expect(row('First').findByProps({role:'alert'}).children.join('')).toMatch(/Not saved|unconfirmed|confirmation is incomplete/);
 if(failure===503||failure==='lost response')expect(row('First').findByProps({role:'alert'}).children.join('')).toContain('unconfirmed');
 expect(row('First').findAllByProps({role:'status'})).toHaveLength(0);
 await act(async()=>edit('Second','Independent confirmed input'));await act(async()=>save('Second'));
 expect(row('Second').findByProps({role:'status'}).children.join('')).toContain('Canonical readback confirmed');
 expect(row('First').findByProps({role:'alert'})).toBeDefined();
});

it('retains exact expected-action retry identity after an uncertain response and does not auto-resubmit',async()=>{
 const bodies:unknown[]=[];vi.stubGlobal('fetch',async(_url:string,init?:RequestInit)=>{bodies.push(JSON.parse(String(init!.body)));throw Error('Synthetic network unavailable')});
 await mount();await act(async()=>edit('First','Stable retry'));await act(async()=>save('First'));expect(bodies).toHaveLength(1);
 await act(async()=>save('First'));expect(bodies).toHaveLength(2);expect(bodies[1]).toEqual(bodies[0]);
});

it('does not repaint a newer confirmed item with an earlier overlapping readback',async()=>{
 const delayed=deferred<Response>();let reads=0,older:Response;
 vi.stubGlobal('fetch',async(_url:string,init?:RequestInit)=>{
  if(init?.method==='PATCH')return commit(init);
  if(++reads===1){older=read();return delayed.promise}return read();
 });
 await mount();await act(async()=>edit('First','Earlier revision'));await act(async()=>save('First'));
 await act(async()=>edit('Second','Newer revision'));await act(async()=>save('Second'));
 await act(async()=>delayed.resolve(older!));
 expect(row('Second').findByProps({'aria-label':'Operational observation for Second'}).props.value).toBe('Newer revision');
 expect(JSON.stringify(renderer!.toJSON())).toContain('Newer revision');
});

it('does not offer execution to an unauthorized reader',async()=>{
 runtime.profile={permissions:[],properties:'ALL'} as any;const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);
 await act(async()=>{renderer=create(<EventCommandExecution event={event} plan={canonical} approvedActions={[]}/>)});
 expect(renderer!.root.findAllByProps({'aria-label':'Operational observation for First'})).toHaveLength(0);expect(fetcher).not.toHaveBeenCalled();
});
