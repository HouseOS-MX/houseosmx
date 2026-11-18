import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import React,{createElement} from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import MaintenancePage from '@/app/tools/maintenance/page';
const mocks=vi.hoisted(()=>({assign:vi.fn(),profile:{permissions:['MAINTENANCE_ASSIGN'],properties:['8335835769864192']}}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'supervisor',role:'Owner'},profile:mocks.profile})}));
vi.mock('@/components/PageHeader',()=>({PageHeader:()=>null}));
vi.mock('@/components/ToolsNav',()=>({ToolsNav:()=>null}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({sync:{status:'SYNCED'},refreshMaintenanceSteps:vi.fn(),saveMaintenanceStep:vi.fn(),state:{people:[{id:'person',name:'Synthetic',active:true}],maintenanceTickets:[{id:'ticket',title:'Synthetic',status:'DIAGNOSING',severity:'NORMAL',assignedPersonId:'person',requiredOutcome:'Repair',assignmentDue:'Today',evidence:[]}]},assignMaintenanceTicket:mocks.assign})}));
let renderer:ReactTestRenderer;
beforeEach(async()=>{vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);mocks.assign.mockReset();await act(async()=>{renderer=create(createElement(MaintenancePage))});});
afterEach(async()=>{await act(async()=>renderer.unmount());vi.unstubAllGlobals()});
const action=()=>renderer.root.findAllByType('button').find(x=>x.props.onClick&&['Update assignment','Saving…'].includes(x.children.join('')))!;
it.each([{ok:true},{ok:false,error:'Revision conflict; retry explicitly'},{ok:false,error:'Provider unavailable'}])('shows canonical assignment outcome %j',async result=>{
 let finish!:(value:typeof result)=>void;mocks.assign.mockReturnValue(new Promise(resolve=>{finish=resolve}));
 let pending!:Promise<void>;await act(async()=>{pending=action().props.onClick()});
 expect(action().children.join('')).toBe('Saving…');expect(action().props.disabled).toBe(true);expect(renderer.root.findAllByProps({role:'status'})).toHaveLength(0);
 await act(async()=>{finish(result);await pending});expect(action().props.disabled).toBe(false);expect(mocks.assign).toHaveBeenCalledTimes(1);
 if(result.ok){expect(renderer.root.findByProps({role:'status'}).children.join('')).toBe('Assignment saved.');await act(async()=>renderer.root.findByProps({placeholder:'Required outcome — what must be true?'}).props.onChange({target:{value:'New draft'}}));expect(renderer.root.findAllByProps({role:'status'})).toHaveLength(0)}
 else{expect(renderer.root.findByProps({role:'alert'}).children.join('')).toBe(result.error);expect(renderer.root.findAllByProps({role:'status'})).toHaveLength(0)}
});
