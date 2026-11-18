import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({accept:vi.fn(),fetch:vi.fn(),current:true}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-auth',displayName:'Synthetic',role:'Owner'},profile:{properties:['8335835769864192'],permissions:'ALL'}})}));
vi.mock('@/lib/client-security-context',()=>({getClientSecuritySnapshot:()=>({epoch:1}),isClientSecurityCurrent:()=>mocks.current}));
vi.mock('@/lib/use-shared-state',()=>({useSharedState:(_:string,seed:object)=>({state:{...seed,people:[],maintenanceTickets:[]},sync:{status:'SYNCED',revision:10},commit:vi.fn(),acceptCanonical:mocks.accept})}));
import {ToolsRuntimeProvider,useToolsRuntime} from '@/components/ToolsRuntime';
let runtime:ReturnType<typeof useToolsRuntime>,view:ReactTestRenderer;
const command={type:'ADD' as const,operationId:'synthetic-operation-123456',expectedRevision:0,action:'Obtain approved part',personId:'synthetic-person'};
function Probe(){runtime=useToolsRuntime();return null;}
const envelope=(revision:number,receipt=true)=>({scope:'tools',revision,updatedAt:'2026-11-17T18:00:00Z',updatedBy:'Synthetic',state:{people:[],maintenanceTickets:[{id:'ticket',workSteps:{revision:1,steps:[],history:receipt?[{id:command.operationId}]:[]}}]}});
beforeEach(async()=>{mocks.accept.mockReset();mocks.fetch.mockReset();mocks.current=true;vi.stubGlobal('fetch',mocks.fetch);vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);await act(async()=>{view=create(<ToolsRuntimeProvider><Probe/></ToolsRuntimeProvider>)});});
afterEach(async()=>{await act(async()=>view.unmount());vi.unstubAllGlobals()});
it('keeps the newer confirmed save when an older refresh finishes later',async()=>{
 let finish!:(r:Response)=>void;mocks.fetch.mockImplementationOnce(()=>new Promise(resolve=>finish=resolve)).mockResolvedValueOnce(Response.json(envelope(12)));
 const refresh=runtime.refreshMaintenanceSteps();expect(await runtime.saveMaintenanceStep('ticket',command)).toEqual({ok:true,warning:undefined});finish(Response.json(envelope(11)));
 await expect(refresh).rejects.toThrow('older response was not applied');expect(mocks.accept).toHaveBeenCalledExactlyOnceWith(envelope(12));
});
it('does not claim success or accept state without the exact ticket operation receipt',async()=>{mocks.fetch.mockResolvedValueOnce(Response.json(envelope(11,false)));expect(await runtime.saveMaintenanceStep('ticket',command)).toMatchObject({ok:false,uncertain:true,error:expect.stringContaining('receipt is unconfirmed')});expect(mocks.accept).not.toHaveBeenCalled();expect(mocks.fetch).toHaveBeenCalledOnce();});
it('does not expose a response after access changes or replay a failed command',async()=>{mocks.fetch.mockImplementationOnce(async()=>{mocks.current=false;return Response.json(envelope(11));});expect(await runtime.saveMaintenanceStep('ticket',command)).toMatchObject({ok:false,uncertain:true});expect(mocks.accept).not.toHaveBeenCalled();expect(mocks.fetch).toHaveBeenCalledOnce();});
