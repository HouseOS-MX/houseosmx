import React,{useEffect,useState} from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {AccessProfile} from '@/config/access/permissions';
import type {MaintenanceTicket,RosterPerson,ToolsState} from '@/domain/tools';
import {parseMaintenanceStepCommand} from '@/domain/maintenance-steps';
import {transitionMaintenanceStep} from '@/server/maintenance-steps';
import {WorkloadConnection,constrainedConnections,enforceBudget,summarizeWorkload,type Measurement} from '../helpers/performance-workload';
const fixture=vi.hoisted(()=>({canonical:null as ToolsState|null,revision:10,profile:{id:'synthetic',label:'Synthetic',mode:'USER',permissions:'ALL',properties:['8335835769864192']} as AccessProfile}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-auth',displayName:'Synthetic operator',role:'Owner'},profile:fixture.profile})}));
vi.mock('@/lib/client-security-context',async importOriginal=>({...await importOriginal<typeof import('@/lib/client-security-context')>(),isClientSecurityCurrent:()=>true}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('next/navigation',()=>({usePathname:()=>'/tools/maintenance',useRouter:()=>({push:vi.fn(),prefetch:vi.fn()})}));
// Test storage adapter: canonical envelopes enter the unchanged Tools runtime.
// Generic commits are prohibited so this workload cannot silently substitute an
// optimistic/global write for the real ticket command/receipt path.
vi.mock('@/lib/use-shared-state',()=>({useSharedState:(_scope:string,seed:ToolsState)=>{
 const [state,setState]=useState<ToolsState>(()=>({...seed,people,maintenanceTickets:[]}));
 if(!fixture.canonical)fixture.canonical={...seed,people,maintenanceTickets:tickets()};
 return{state,sync:{status:'SYNCED',revision:fixture.revision},commit:()=>{throw Error('Unexpected generic Tools write')},acceptCanonical:(envelope:{state:ToolsState})=>setState(envelope.state)};
}}));
import {ToolsRuntimeProvider,useToolsRuntime} from '@/components/ToolsRuntime';
import MaintenancePage from '@/app/tools/maintenance/page';
import {MaintenanceSteps} from '@/components/MaintenanceSteps';
const actor={id:'synthetic-auth',displayName:'Synthetic operator'},at='2026-11-27T18:00:00Z';
const people:RosterPerson[]=[{id:'synthetic-person',name:'Synthetic operator',active:true,primaryFunction:'Maintenance',functions:['Maintenance'],phone:'',authUserId:actor.id}];
const tickets=()=>Array.from({length:24},(_,n)=>{
 let ticket:MaintenanceTicket={id:'synthetic-ticket-'+n,title:'Synthetic repair '+n,area:'Rooms',problemClass:'Fixture',severity:'NORMAL',owner:'Maintenance',status:'ASSIGNED',reportedAt:at,due:'Within 3 days',detail:'Synthetic fixed representative repair context',evidence:[],assignedPersonId:people[0].id,assignedPersonName:people[0].name,requiredOutcome:'Restore normal service',assignmentDue:'2026-11-28'};
 for(let i=0;i<3;i++)ticket=transitionMaintenanceStep(ticket,people,fixture.profile,actor,{type:'ADD',expectedRevision:i,operationId:`synthetic-seed-${n}-${i}`,action:'Existing synthetic step '+i,personId:people[0].id},at).ticket;
 return ticket;
});
let view:ReactTestRenderer|undefined;
function InitialRead(){const runtime=useToolsRuntime();useEffect(()=>{void runtime.refreshMaintenanceSteps().catch(()=>{})},[]);return null}
const mount=()=>act(async()=>{view=create(<ToolsRuntimeProvider><InitialRead/><MaintenancePage/></ToolsRuntimeProvider>)});
const unmount=async()=>{if(view)await act(async()=>view!.unmount());view=undefined};
const flush=()=>act(async()=>{});
const panel=()=>view!.root.findAllByType(MaintenanceSteps)[0];
const text=()=>JSON.stringify(view!.toJSON());
const button=(label:string)=>panel().findAllByType('button').find(row=>row.children.join('')===label)!;
const label=(name:string)=>panel().findAllByType('label').find(row=>row.children[0]===name)!;
const envelope=()=>({scope:'tools',revision:fixture.revision,updatedAt:at,updatedBy:actor.displayName,state:fixture.canonical});
const draft=async()=>{
 await act(async()=>button('Add repair step').props.onClick());
 await act(async()=>label('Action').findByType('input').props.onChange({target:{value:'Synthetic benchmark follow-through'}}));
 await act(async()=>label('Step owner').findByType('select').props.onChange({target:{value:people[0].id}}));
};
function server(path:string,init?:RequestInit,loseReply=false){
 if(path==='/api/people/role-labels')return{response:Response.json({ok:true,roles:[]}),hold:true};
 if(path==='/api/shared/tools')return{response:Response.json(envelope())};
 expect(path).toBe('/api/maintenance/synthetic-ticket-0/steps');expect(init?.method).toBe('POST');
 const command=parseMaintenanceStepCommand(JSON.parse(String(init!.body))),original=fixture.canonical!.maintenanceTickets[0];
 const result=transitionMaintenanceStep(original,people,fixture.profile,actor,command,at);
 if(!result.recovered){fixture.canonical={...fixture.canonical!,maintenanceTickets:fixture.canonical!.maintenanceTickets.map(row=>row.id===original.id?result.ticket:row)};fixture.revision++;}
 return{response:Response.json(envelope()),loseReply};
}
beforeEach(()=>{fixture.canonical=null;fixture.revision=10;vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true)});
afterEach(async()=>{await unmount();vi.unstubAllGlobals()});

it.each(constrainedConnections)('gates Maintenance canonical open/save/reopen with optional role labels held: $name',async connection=>{
 const samples:Measurement[][]=[];
 for(let repeat=0;repeat<3;repeat++){
  fixture.canonical=null;fixture.revision=10;const network=new WorkloadConnection(connection,server);vi.stubGlobal('fetch',vi.fn(network.fetch));
  const phases:Measurement[]=[],open=network.mark();await mount();
  await network.drive(()=>expect(view!.root.findAllByType(MaintenanceSteps)).toHaveLength(24),flush);
  phases.push(network.measure('OPEN',open));enforceBudget(phases.at(-1)!,{requests:2,reads:2,writes:0,responseBytes:128*1024,pending:1});
  expect(network.rows.find(row=>row.path==='/api/people/role-labels')?.completed).toBe(false);expect(button('Add repair step').props.disabled).toBeFalsy();
  await draft();const save=network.mark(),submit=panel().findByType('form').props.onSubmit;await act(async()=>{submit({preventDefault(){}});submit({preventDefault(){}})});
  expect(text()).toContain('Saving repair step');expect(text()).not.toContain('Step saved.');
  await network.drive(()=>expect(text()).toContain('Step saved.'),flush);
  phases.push(network.measure('SAVE',save));enforceBudget(phases.at(-1)!,{requests:1,reads:0,writes:1,requestBytes:512,responseBytes:128*1024,pending:0});
  expect(fixture.canonical!.maintenanceTickets[0].workSteps!.history).toHaveLength(4);expect(text()).toContain('Synthetic benchmark follow-through');
  await unmount();const reopen=network.mark();await mount();await network.drive(()=>expect(text()).toContain('Synthetic benchmark follow-through'),flush);
  phases.push(network.measure('REOPEN',reopen));enforceBudget(phases.at(-1)!,{requests:2,reads:2,writes:0,responseBytes:128*1024,pending:1});
  expect(network.rows.filter(row=>row.method==='POST')).toHaveLength(1);await unmount();samples.push(phases);
 }
 summarizeWorkload('MAINTENANCE',connection,samples);
});

it('keeps a lost Maintenance reply uncertain and permits only explicit same-operation recovery',async()=>{
 let lost=false;const network=new WorkloadConnection(constrainedConnections[1],(path,init)=>{const drop=init?.method==='POST'&&!lost;if(drop)lost=true;return server(path,init,drop)});vi.stubGlobal('fetch',vi.fn(network.fetch));
 await mount();await network.drive(()=>expect(view!.root.findAllByType(MaintenanceSteps)).toHaveLength(24),flush);await draft();
 await act(async()=>panel().findByType('form').props.onSubmit({preventDefault(){}}));
 await network.drive(()=>{expect(button('Check / retry same action')).toBeDefined();expect(button('Save step').props.disabled).toBe(true)},flush);
 expect(text()).not.toContain('Step saved.');expect(label('Action').findByType('input').props.value).toBe('Synthetic benchmark follow-through');
 const original=network.rows.filter(row=>row.method==='POST');expect(original).toHaveLength(1);const check=network.mark();
 await act(async()=>button('Check / retry same action').props.onClick());await network.drive(()=>expect(text()).toContain('Step saved.'),flush);
 enforceBudget(network.measure('CHECK',check),{requests:1,reads:0,writes:1,requestBytes:512,responseBytes:128*1024,pending:0});
 expect(fixture.revision).toBe(11);expect(fixture.canonical!.maintenanceTickets[0].workSteps!.history).toHaveLength(4);expect(network.rows.filter(row=>row.method==='POST')).toHaveLength(2);
});
