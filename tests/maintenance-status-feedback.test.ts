import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import React,{createElement} from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import MaintenancePage from '@/app/tools/maintenance/page';
const fixture=vi.hoisted(()=>({profile:{permissions:'ALL',properties:['8335835769864192']},setStatus:vi.fn(),ticket:{id:'ticket',title:'Synthetic',assignedPersonId:'worker-person',status:'VERIFIED',severity:'NORMAL',verification:'Observed repair',evidence:['Stored proof']}}));
vi.mock('@/components/PageHeader',()=>({PageHeader:()=>null}));
vi.mock('@/components/ToolsNav',()=>({ToolsNav:()=>null}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'verifier',role:'Owner'},profile:fixture.profile})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({sync:{status:'SYNCED'},refreshMaintenanceSteps:vi.fn(),saveMaintenanceStep:vi.fn(),state:{people:[{id:'verifier-person',authUserId:'verifier',active:true,name:'Verifier',functions:[]}],maintenanceTickets:[fixture.ticket]},setMaintenanceStatus:fixture.setStatus})}));
let renderer:ReactTestRenderer;
const closeAction=()=>renderer.root.findAllByType('button').find(button=>button.children.join('')==='Close ticket')!;
const text=()=>{
 const renderedText=(value:unknown):string=>Array.isArray(value)?value.map(renderedText).join(''):value&&typeof value==='object'?renderedText((value as {children?:unknown}).children):value===null||value===undefined?'':String(value);
 return renderedText(renderer.toJSON());
};
beforeEach(async()=>{fixture.setStatus.mockReset();fixture.ticket.status='VERIFIED';vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',async()=>Response.json({ok:true,roles:[]}));await act(async()=>{renderer=create(createElement(MaintenancePage))});});
afterEach(async()=>{await act(async()=>renderer.unmount());vi.unstubAllGlobals()});
it('shows pending feedback and waits for canonical success before removing work from open count',async()=>{
 let finish!:(value:{ok:boolean})=>void;fixture.setStatus.mockReturnValue(new Promise(resolve=>{finish=resolve}));
 let pending!:Promise<void>;await act(async()=>{pending=closeAction().props.onClick()});
 expect(closeAction().props.disabled).toBe(true);expect(text()).toContain('Saving…');expect(renderer.root.findAllByProps({role:'status'})).toHaveLength(0);
 await act(async()=>{fixture.ticket.status='CLOSED';renderer.update(createElement(MaintenancePage));});
 expect(text()).toContain('1 open');expect(text()).not.toContain('Verified and closed. Find the repair under Closed tickets.');
 await act(async()=>{finish({ok:true});await pending});
 expect(renderer.root.findByProps({role:'status'}).children.join('')).toBe('Verified and closed. Find the repair under Closed tickets.');expect(text()).toContain('0 open');expect(text()).toContain('Verified and closed');expect(fixture.setStatus).toHaveBeenCalledExactlyOnceWith('ticket','CLOSED',undefined);
});
it.each(['Permission required: MAINTENANCE_VERIFY.','Stored evidence and a verification result are required.','Revision conflict; retry explicitly','Provider unavailable'])('keeps saved VERIFIED work visible and explains %s',async error=>{
 fixture.setStatus.mockResolvedValue({ok:false,error});await act(async()=>{await closeAction().props.onClick()});
 expect(renderer.root.findByProps({role:'alert'}).children.join('')).toBe(error);expect(renderer.root.findAllByProps({role:'status'})).toHaveLength(0);expect(text()).toContain('Completed');expect(text()).toContain('1 open');expect(closeAction().props.disabled).toBe(false);expect(fixture.setStatus).toHaveBeenCalledOnce();
});
it('handles an unexpected rejected save without hiding its error',async()=>{fixture.setStatus.mockRejectedValue(new Error('Save failed'));await act(async()=>{await closeAction().props.onClick()});expect(renderer.root.findByProps({role:'alert'}).children.join('')).toBe('Save failed');expect(renderer.root.findAllByProps({role:'status'})).toHaveLength(0);});
it('does not offer CLOSED for a submitted ticket or pretend a failed verification succeeded',async()=>{fixture.ticket.status='SUBMITTED';fixture.setStatus.mockResolvedValue({ok:false,error:'Stored evidence and a verification result are required.'});await act(async()=>renderer.update(createElement(MaintenancePage)));expect(closeAction()).toBeUndefined();const verify=renderer.root.findAllByType('button').find(button=>button.children.join('')==='Verify and close')!;await act(async()=>{await verify.props.onClick()});expect(text()).toContain('Completed');expect(renderer.root.findByProps({role:'alert'}).children.join('')).toContain('Stored evidence');expect(closeAction()).toBeUndefined();expect(fixture.setStatus).toHaveBeenCalledOnce();});
it('keeps both server checks for one verify and close action',async()=>{
 fixture.ticket.status='SUBMITTED';
 fixture.setStatus.mockResolvedValue({ok:true});
 await act(async()=>renderer.update(createElement(MaintenancePage)));
 const verify=renderer.root.findAllByType('button').find(button=>button.children.join('')==='Verify and close')!;
 await act(async()=>{await verify.props.onClick()});
 expect(fixture.setStatus.mock.calls).toEqual([['ticket','VERIFIED','Management verification recorded'],['ticket','CLOSED',undefined]]);
});
it('makes partial success recoverable when only verification saved',async()=>{
 fixture.ticket.status='SUBMITTED';
 fixture.setStatus.mockImplementationOnce(async()=>{fixture.ticket.status='VERIFIED';return {ok:true}}).mockResolvedValueOnce({ok:false,error:'Conflict'});
 await act(async()=>renderer.update(createElement(MaintenancePage)));
 const verify=renderer.root.findAllByType('button').find(button=>button.children.join('')==='Verify and close')!;
 await act(async()=>{await verify.props.onClick()});
 expect(text()).toContain('Verification saved. Closure not confirmed.');
 expect(closeAction().props.disabled).toBe(false);
 expect(text()).toContain('1 open');
});
