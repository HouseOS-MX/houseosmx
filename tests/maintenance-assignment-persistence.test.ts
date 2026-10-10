import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import React,{createElement} from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {ToolsRuntimeProvider,useToolsRuntime} from '@/components/ToolsRuntime';
const mocks=vi.hoisted(()=>({commit:vi.fn()}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-actor',displayName:'Synthetic',role:'Owner'},profile:{properties:['8335835769864192'],permissions:'ALL'}})}));
vi.mock('@/lib/use-shared-state',()=>({useSharedState:(_:string,seed:object)=>({state:{...seed,people:[{id:'person',name:'Synthetic Person',active:true}],maintenanceTickets:[{id:'ticket',status:'DIAGNOSING',evidence:[]}]},sync:{status:'SYNCED'},commit:mocks.commit})}));
let runtime:ReturnType<typeof useToolsRuntime>,renderer:ReactTestRenderer;
function Probe(){runtime=useToolsRuntime();return null;}
const input={personId:'person',requiredOutcome:'Repair verified',due:'Today'};
beforeEach(async()=>{mocks.commit.mockReset();vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);await act(async()=>{renderer=create(createElement(ToolsRuntimeProvider,null,createElement(Probe)))});});
afterEach(async()=>{await act(async()=>renderer.unmount());vi.unstubAllGlobals()});
it('does not report assignment saved until canonical persistence completes',async()=>{
 let finish!:(value:unknown)=>void; mocks.commit.mockReturnValue(new Promise(resolve=>{finish=resolve}));
 let settled=false;const result=Promise.resolve(runtime.assignMaintenanceTicket('ticket',input)).then(value=>{settled=true;return value});
 await Promise.resolve();expect(settled).toBe(false);finish({});expect(await result).toEqual({ok:true});expect(mocks.commit).toHaveBeenCalledTimes(1);
});
it.each(['Permission denied','Revision conflict; retry explicitly','Provider unavailable'])('reports %s without retrying or claiming success',async error=>{
 mocks.commit.mockRejectedValue(new Error(error));expect(await runtime.assignMaintenanceTicket('ticket',input)).toEqual({ok:false,error});expect(mocks.commit).toHaveBeenCalledTimes(1);
});
it('rejects invalid assignment before persistence',async()=>{expect((await runtime.assignMaintenanceTicket('ticket',{...input,personId:'missing'})).ok).toBe(false);expect(mocks.commit).not.toHaveBeenCalled()});
