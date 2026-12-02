import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {useRoomMapVerificationRecovery} from '@/lib/use-room-map-verification-recovery';
let root:ReactTestRenderer,props:Parameters<typeof useRoomMapVerificationRecovery>[0];
function Probe(){useRoomMapVerificationRecovery(props);return null;}
const update=async(patch:Partial<typeof props>)=>act(async()=>{props={...props,...patch};root.update(<Probe/>)});
beforeEach(async()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-02T22:55:00Z'));vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 props={identity:'synthetic-authorized-actor',date:'2026-12-02',revision:9,asOf:new Date().toISOString(),pending:true,current:true,loading:false,refresh:vi.fn()};
 await act(async()=>{root=create(<Probe/>)});
});
afterEach(async()=>{await act(async()=>root.unmount());vi.useRealTimers();vi.unstubAllGlobals();});
it('rereads the canonical map after a work notification overtakes Requirement confirmation at the same revision',async()=>{
 await act(async()=>{await vi.advanceTimersByTimeAsync(999)});expect(props.refresh).not.toHaveBeenCalled();
 await act(async()=>{await vi.advanceTimersByTimeAsync(1)});expect(props.refresh).toHaveBeenCalledOnce();
 // The normal authorized response now carries READY; no write/revision bump
 // or fabricated Ready is supplied by the timer itself.
 await update({loading:true});await update({loading:false,pending:false});
 await act(async()=>{await vi.advanceTimersByTimeAsync(60000)});expect(props.refresh).toHaveBeenCalledOnce();
});
it('caps an unresolved but current gap at two reads and never retries a write',async()=>{
 await act(async()=>{await vi.advanceTimersByTimeAsync(1000)});await update({loading:true});await update({loading:false});
 await act(async()=>{await vi.advanceTimersByTimeAsync(2000)});await update({loading:true});await update({loading:false});
 await act(async()=>{await vi.advanceTimersByTimeAsync(60000)});expect(props.refresh).toHaveBeenCalledTimes(2);
});
it('stops after a failed source instead of retrying an unchanged failure',async()=>{
 await act(async()=>{await vi.advanceTimersByTimeAsync(1000)});await update({loading:true});await update({loading:false,current:false});
 await update({current:true});await act(async()=>{await vi.advanceTimersByTimeAsync(10000)});expect(props.refresh).toHaveBeenCalledOnce();
 await update({revision:10,asOf:new Date().toISOString()});await act(async()=>{await vi.advanceTimersByTimeAsync(1000)});expect(props.refresh).toHaveBeenCalledTimes(2);
});
it.each(['account','date','disabled','expired','future','legacy'] as const)('does not run a late timer after %s changes',async kind=>{
 if(kind==='account')await update({identity:'different-actor',pending:false});
 if(kind==='date')await update({date:'2026-12-03',pending:false});
 if(kind==='disabled')await update({current:false,pending:false});
 if(kind==='expired')await update({asOf:'2026-12-02T22:49:59Z'});
 if(kind==='future')await update({asOf:'2026-12-02T23:55:00Z'});
 if(kind==='legacy')await update({pending:false});
 await act(async()=>{await vi.advanceTimersByTimeAsync(10000)});expect(props.refresh).not.toHaveBeenCalled();
});
