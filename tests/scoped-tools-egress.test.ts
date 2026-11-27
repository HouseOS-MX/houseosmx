import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {createElement} from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {useScopedTools} from '@/lib/use-scoped-tools';
import {clearClientSecurity,establishClientSecurity} from '@/lib/client-security-context';
import {masterAccessProfile} from '@/config/access/permissions';
import type {ToolsState} from '@/domain/tools';
const empty={people:[],scheduleAssignments:[],eventPlans:[]} as unknown as ToolsState;
let current:ReturnType<typeof useScopedTools>,renderer:ReactTestRenderer|undefined;
const doc=(revision=1)=>({scope:'tools',revision,state:{...empty,scheduleAssignments:[{id:'shift',end:'19:00'}]},updatedAt:'2026-11-27T16:00:00Z',updatedBy:'Synthetic'});
function Probe({identity='one'}:{identity?:string}){current=useScopedTools(identity,empty);return null;}
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(0);vi.spyOn(Math,'random').mockReturnValue(0);
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('document',{visibilityState:'visible'});
 establishClientSecurity({id:'one',role:'Cleaning'},masterAccessProfile);
});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;clearClientSecurity();vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});
const mount=async()=>{await act(async()=>{renderer=create(createElement(Probe));});};
const tick=async(ms:number)=>{await act(async()=>{await vi.advanceTimersByTimeAsync(ms);});};
it('five minutes unchanged uses one initial state and thirty metadata reads; changed revision gets one fresh state',async()=>{
 let revision=1;
 const request=vi.fn(async(url:string)=>Response.json(url.includes('metadata=1')?{...doc(revision),state:undefined}:doc(revision)));vi.stubGlobal('fetch',request);
 await mount();await tick(300000);
 expect(request.mock.calls.filter(([url])=>!url.includes('metadata=1'))).toHaveLength(1);
 expect(request.mock.calls.filter(([url])=>url.includes('metadata=1'))).toHaveLength(30);
 revision=2;await tick(10000);expect(current.sync.revision).toBe(2);
 expect(request.mock.calls.filter(([url])=>!url.includes('metadata=1'))).toHaveLength(2);
});
it('failed/malformed metadata never falls back to full Tools, claims freshness, or writes',async()=>{
 const request=vi.fn().mockResolvedValueOnce(Response.json(doc())).mockResolvedValue(Response.json({error:'unavailable'},{status:503}));vi.stubGlobal('fetch',request);
 await mount();const stamp=current.sync.updatedAt;await tick(40000);
 expect(current.state.scheduleAssignments).toHaveLength(1);expect(current.sync.status).toBe('OFFLINE');expect(current.sync.updatedAt).toBe(stamp);
 expect(request.mock.calls.slice(1).every(([url])=>url.includes('metadata=1'))).toBe(true);
 expect(request.mock.calls.every(([,init])=>!init?.method)).toBe(true);
});
it('an access denial clears retained data instead of keeping an old authorized snapshot',async()=>{
 const request=vi.fn().mockResolvedValueOnce(Response.json(doc())).mockResolvedValue(Response.json({error:'denied'},{status:403}));vi.stubGlobal('fetch',request);
 await mount();await tick(10000);expect(current.state).toEqual(empty);expect(current.sync.status).toBe('RESTRICTED');
});
it('a held pre-save metadata response cannot start a second full read or downgrade a canonical save',async()=>{
 let release!:(r:Response)=>void;
 const request=vi.fn().mockResolvedValueOnce(Response.json(doc())).mockImplementationOnce(()=>new Promise<Response>(r=>release=r));vi.stubGlobal('fetch',request);
 await mount();await tick(10000);await act(async()=>{current.acceptCanonical(doc(3) as never);});
 await act(async()=>release(Response.json({...doc(2),state:undefined})));expect(current.sync.revision).toBe(3);expect(request).toHaveBeenCalledTimes(2);
});
it('a verified account change invalidates an in-flight metadata response even before remount',async()=>{
 let release!:(r:Response)=>void;
 const request=vi.fn().mockResolvedValueOnce(Response.json(doc())).mockImplementationOnce(()=>new Promise<Response>(r=>release=r));vi.stubGlobal('fetch',request);
 await mount();await tick(10000);establishClientSecurity({id:'two',role:'Cleaning'},masterAccessProfile);
 await act(async()=>release(Response.json({...doc(99),state:undefined})));expect(current.sync.revision).toBe(1);expect(request).toHaveBeenCalledTimes(2);
});
