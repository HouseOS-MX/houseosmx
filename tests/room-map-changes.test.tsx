import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
const f=vi.hoisted(()=>({subscriptions:[] as Array<{scope:string;change:(v:any)=>void;stop:ReturnType<typeof vi.fn>}>}));
vi.mock('@/lib/housekeeping-notifications',()=>({subscribeHousekeepingChanges:(scope:string,change:(v:any)=>void)=>{const stop=vi.fn();f.subscriptions.push({scope,change,stop});return stop}}));
import {useRoomMapChanges} from '@/lib/use-room-map-changes';
let renderer:ReactTestRenderer|undefined,props:Parameters<typeof useRoomMapChanges>[0];
function Probe(){useRoomMapChanges(props);return null}
const mount=async()=>act(async()=>{renderer=create(<Probe/>)});
const update=async(patch:Partial<typeof props>)=>act(async()=>{props={...props,...patch};renderer!.update(<Probe/>)});
const emit=async(revision:number,index=f.subscriptions.length-1)=>act(async()=>{const sub=f.subscriptions[index];sub.change({scope:sub.scope,revision,fromRevision:null,keys:null})});
beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);f.subscriptions=[];props={enabled:true,identity:'verified-actor-A',date:'2026-12-02',revision:4,loading:false,refresh:vi.fn()}});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.unstubAllGlobals()});
it('waits for new canonical work, with no initial/duplicate/older read or polling',async()=>{await mount();await emit(4);await emit(3);expect(props.refresh).not.toHaveBeenCalled();await emit(5);expect(props.refresh).toHaveBeenCalledTimes(1);await emit(5);await update({revision:5});expect(props.refresh).toHaveBeenCalledTimes(1);await emit(6);expect(props.refresh).toHaveBeenCalledTimes(2)});
it('coalesces overlapping notifications behind the existing map read and does not retry an unchanged failure',async()=>{await mount();await update({loading:true});await emit(5);await emit(6);expect(props.refresh).not.toHaveBeenCalled();await update({loading:false});expect(props.refresh).toHaveBeenCalledTimes(1);await update({loading:true});await update({loading:false});expect(props.refresh).toHaveBeenCalledTimes(1);await update({revision:6});await emit(7);expect(props.refresh).toHaveBeenCalledTimes(2)});
it('a notification overtaking an initial read is followed by one fresh canonical read',async()=>{await mount();await update({loading:true});await emit(5);await update({revision:4,loading:false});expect(props.refresh).toHaveBeenCalledTimes(1)});
it.each(['account','date','disabled'])('ignores a late %s callback after its source is retired',async kind=>{await mount();const first=f.subscriptions[0];await update(kind==='account'?{identity:'verified-actor-B'}:kind==='date'?{date:'2026-12-03',revision:0}:{enabled:false});expect(first.stop).toHaveBeenCalledOnce();await emit(99,0);expect(props.refresh).not.toHaveBeenCalled();if(kind!=='disabled'){await emit(kind==='date'?1:5);expect(props.refresh).toHaveBeenCalledOnce()}});
it.each([undefined,-1,NaN])('old-server or invalid work revision %s retains the existing legacy read behavior',async revision=>{props.revision=revision;await mount();expect(f.subscriptions).toHaveLength(0);expect(props.refresh).not.toHaveBeenCalled()});
it('restriction reset only triggers normal authorized read; it never replaces canonical map data',async()=>{await mount();await emit(0);expect(props.refresh).toHaveBeenCalledOnce();expect(props.revision).toBe(4)});
