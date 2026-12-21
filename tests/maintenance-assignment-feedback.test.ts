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
beforeEach(async()=>{vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);mocks.profile.permissions=['MAINTENANCE_ASSIGN'];vi.stubGlobal('fetch',vi.fn(async()=>Response.json({ok:true,roles:[{personId:'person',role:'Front Desk Lead',state:'LINKED',customPermissions:true}]})));mocks.assign.mockReset();await act(async()=>{renderer=create(createElement(MaintenancePage))});});
afterEach(async()=>{await act(async()=>renderer.unmount());vi.unstubAllGlobals()});
it('keeps the saved goal separate from evidence and explains the handoff without granting closure',async()=>{
 mocks.profile.permissions=['MAINTENANCE_VIEW','MAINTENANCE_ASSIGN','MAINTENANCE_UPDATE','MAINTENANCE_EVIDENCE_ADD'];
 await act(async()=>renderer.update(createElement(MaintenancePage)));
 const goal=()=>renderer.root.findByProps({'aria-label':'Required outcome'});
 expect(goal().props.value).toBe('Repair');
 expect(JSON.stringify(renderer.toJSON())).toContain('Record what was done under Add evidence');
 expect(renderer.root.findAllByType('button').map(b=>b.children.join('')).filter(label=>['Mark completed','Verify and close','Close ticket','Accept work','→ DIAGNOSING'].includes(label))).toHaveLength(0);
 await act(async()=>goal().props.onChange({target:{value:''}}));
 const restore=renderer.root.findAllByType('button').find(b=>b.children.join('')==='Restore saved outcome');
 await act(async()=>restore!.props.onClick());
 expect(goal().props.value).toBe('Repair');
 expect(mocks.assign).not.toHaveBeenCalled();
});
const action=()=>renderer.root.findAllByType('button').find(x=>x.props.onClick&&['Update assignment','Saving…'].includes(x.children.join('')))!;
it('uses the existing assignment-only role-label authority without granting user administration',()=>{
 expect(mocks.profile.permissions).not.toContain('USER_VIEW');expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/people/role-labels',expect.objectContaining({cache:'no-store'}));
 expect(renderer.root.findAllByType('option').find(option=>option.props.value==='person')?.children.join('')).toContain('Front Desk Lead (custom permissions)');
});
it.each([{permissions:[]},{permissions:['USER_VIEW']}])('matches the server label-read boundary for %j',async({permissions})=>{
 await act(async()=>renderer.unmount());vi.mocked(fetch).mockClear();mocks.profile.permissions=permissions;
 await act(async()=>{renderer=create(createElement(MaintenancePage))});
 expect(vi.mocked(fetch).mock.calls.length).toBe(permissions.length?1:0);
});
it.each([{ok:true},{ok:false,error:'Revision conflict; retry explicitly'},{ok:false,error:'Provider unavailable'}])('shows canonical assignment outcome %j',async result=>{
 let finish!:(value:typeof result)=>void;mocks.assign.mockReturnValue(new Promise(resolve=>{finish=resolve}));
 let pending!:Promise<void>;await act(async()=>{pending=action().props.onClick()});
 expect(action().children.join('')).toBe('Saving…');expect(action().props.disabled).toBe(true);expect(renderer.root.findAllByProps({role:'status'})).toHaveLength(0);
 await act(async()=>{finish(result);await pending});expect(action().props.disabled).toBe(false);expect(mocks.assign).toHaveBeenCalledTimes(1);
 if(result.ok){expect(renderer.root.findByProps({role:'status'}).children.join('')).toBe('Assignment saved.');await act(async()=>renderer.root.findByProps({placeholder:'Required outcome — what must be true?'}).props.onChange({target:{value:'New draft'}}));expect(renderer.root.findAllByProps({role:'status'})).toHaveLength(0)}
 else{expect(renderer.root.findByProps({role:'alert'}).children.join('')).toBe(result.error);expect(renderer.root.findAllByProps({role:'status'})).toHaveLength(0)}
});
