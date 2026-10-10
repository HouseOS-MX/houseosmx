import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import React,{createElement} from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {ToolsRuntimeProvider,useToolsRuntime} from '@/components/ToolsRuntime';
const mocks=vi.hoisted(()=>({commit:vi.fn()}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-actor',displayName:'Synthetic',role:'Owner'},profile:{properties:['8335835769864192'],permissions:'ALL'}})}));
vi.mock('@/lib/use-shared-state',()=>({useSharedState:(_:string,seed:object)=>({state:{...seed,maintenanceTickets:[{id:'ticket',status:'VERIFIED',verification:'Functional test',evidence:['Stored proof']}]},sync:{status:'SYNCED'},commit:mocks.commit})}));
let runtime:ReturnType<typeof useToolsRuntime>,renderer:ReactTestRenderer;
function Probe(){runtime=useToolsRuntime();return null;}
beforeEach(async()=>{mocks.commit.mockReset();vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);await act(async()=>{renderer=create(createElement(ToolsRuntimeProvider,null,createElement(Probe)))});});
afterEach(async()=>{await act(async()=>renderer.unmount());vi.unstubAllGlobals()});
it('waits for canonical persistence before reporting closure saved',async()=>{
 let finish!:(value:unknown)=>void;mocks.commit.mockReturnValue(new Promise(resolve=>{finish=resolve}));
 let settled=false;const pending=Promise.resolve(runtime.setMaintenanceStatus('ticket','CLOSED')).then(result=>{settled=true;return result});
 await Promise.resolve();expect(settled).toBe(false);finish({maintenanceTickets:[{id:'ticket',status:'CLOSED'}]});expect(await pending).toEqual({ok:true});expect(mocks.commit).toHaveBeenCalledOnce();
});
it.each(['Permission required: MAINTENANCE_VERIFY.','Stored evidence and a verification result are required.','Revision conflict; retry explicitly','Provider unavailable'])('reports %s without retry or false success',async error=>{
 mocks.commit.mockRejectedValue(new Error(error));expect(await runtime.setMaintenanceStatus('ticket','CLOSED')).toEqual({ok:false,error});expect(mocks.commit).toHaveBeenCalledOnce();
});
it('does not claim CLOSED when the response still contains VERIFIED',async()=>{mocks.commit.mockResolvedValue({maintenanceTickets:[{id:'ticket',status:'VERIFIED'}]});expect((await runtime.setMaintenanceStatus('ticket','CLOSED')).ok).toBe(false);expect(mocks.commit).toHaveBeenCalledOnce();});
it('does not silently succeed for a missing ticket',async()=>{mocks.commit.mockImplementation(async updater=>updater(runtime.state));expect(await runtime.setMaintenanceStatus('missing','CLOSED')).toEqual({ok:false,error:'Maintenance ticket not found. Refresh before editing.'});});
it('preserves named assignment and submission prerequisites',async()=>{mocks.commit.mockImplementation(async updater=>updater(runtime.state));expect((await runtime.setMaintenanceStatus('ticket','ASSIGNED')).ok).toBe(false);expect((await runtime.setMaintenanceStatus('ticket','SUBMITTED')).ok).toBe(false);});
