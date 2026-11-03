import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {establishClientSecurity,clearClientSecurity} from '@/lib/client-security-context';
const f=vi.hoisted(()=>({notice:null as any,offline:null as any,connected:null as any}));
vi.mock('@/lib/housekeeping-notifications',()=>({subscribeHousekeepingChanges:(_scope:string,notice:any,offline:any,connected:any)=>{f.notice=notice;f.offline=offline;f.connected=connected;return()=>{};}}));
import {useSharedState} from '@/lib/use-shared-state';
let renderer:ReactTestRenderer,result:ReturnType<typeof useSharedState<Record<string,any>>>;
const scope='housekeeping-2026-11-03';
function Probe(){result=useSharedState(scope,{},'synthetic-push',{normalize:value=>value as Record<string,any>});return null;}
beforeEach(async()=>{
 vi.useFakeTimers();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const storage=new Map<string,string>(),win=new EventTarget();Object.assign(win,{setInterval,clearInterval,localStorage:{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)}});
 vi.stubGlobal('window',win);vi.stubGlobal('document',Object.assign(new EventTarget(),{visibilityState:'visible'}));
 establishClientSecurity({id:'synthetic-cleaner',role:'Cleaning'},{id:'synthetic',label:'Synthetic',mode:'ROLE',permissions:['HOUSEKEEPING_VIEW'],properties:['8335835769864192']});
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({scope,revision:1,state:{A:{status:'SUBMITTED'},B:{status:'OPEN'}},updatedAt:'2026-11-03T15:00:00Z',updatedBy:'Synthetic'})));
 await act(async()=>{renderer=create(<Probe/>);});
});
afterEach(async()=>{await act(async()=>renderer.unmount());clearClientSecurity();vi.useRealTimers();vi.unstubAllGlobals();});
it('makes no idle Housekeeping metadata polls over five minutes; push rereads the exact canonical revision',async()=>{
 const initial=vi.mocked(fetch).mock.calls.length;await act(async()=>{await vi.advanceTimersByTimeAsync(300000);});expect(vi.mocked(fetch).mock.calls).toHaveLength(initial);
 vi.mocked(fetch).mockResolvedValue(Response.json({scope,revision:2,state:{A:{status:'VERIFIED'}},removedIds:[],updatedAt:'2026-11-03T15:01:00Z',updatedBy:'Synthetic Inspector'}));
 await act(async()=>{f.notice({scope,fromRevision:1,revision:2,keys:['A']});});
 expect(result.state).toMatchObject({A:{status:'VERIFIED'},B:{status:'OPEN'}});expect(result.sync.revision).toBe(2);
 expect(String(vi.mocked(fetch).mock.lastCall?.[0])).toContain('/api/housekeeping/work?date=2026-11-03&revision=2&id=A');
});
it('preserves a newer draft when a revision arrives and labels unavailable push truthfully',async()=>{
 await act(async()=>{result.setState({A:{note:'unsaved synthetic text'}});f.notice({scope,fromRevision:1,revision:2,keys:['A']});f.offline();});
 expect(result.state.A.note).toBe('unsaved synthetic text');expect(result.sync.status).toBe('OFFLINE');expect(result.sync.message).toMatch(/last-confirmed|last-known/);
});
it('recovers an unchanged revision without renewing or erasing the original confirmation clock',async()=>{
 const stamp=result.sync.updatedAt;await act(async()=>{f.offline();});expect(result.sync.status).toBe('OFFLINE');
 await act(async()=>{f.connected();f.notice({scope,fromRevision:null,revision:1,keys:null});});expect(result.sync.status).toBe('SYNCED');expect(result.sync.updatedAt).toBe(stamp);
});
