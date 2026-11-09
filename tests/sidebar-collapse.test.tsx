import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {SIDEBAR_ID,SIDEBAR_PREFERENCE_KEY,SidebarToggle,useSidebarCollapse} from '@/components/SidebarCollapse';

let view:ReactTestRenderer|undefined,events:EventTarget,values:Map<string,string>;
const toggle=()=>view!.root.findByType('button');
function Fixture(){const {collapsed,toggle}=useSidebarCollapse();return <div data-collapsed={collapsed}><SidebarToggle collapsed={collapsed} onToggle={toggle}/><aside id={SIDEBAR_ID}>Existing navigation</aside></div>}
const mount=()=>act(async()=>{view=create(<Fixture/>)});
beforeEach(()=>{
 values=new Map();events=new EventTarget();
 Object.assign(events,{localStorage:{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v)}});
 vi.stubGlobal('window',events);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',vi.fn(()=>{throw Error('Layout preference must not request data')}));
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals()});
describe('browser sidebar preference shared by House and Staff',()=>{
 it('defaults to expanded and exposes an associated native button',async()=>{await mount();expect(toggle().props.type).toBe('button');expect(toggle().props['aria-expanded']).toBe(true);expect(toggle().props['aria-controls']).toBe(SIDEBAR_ID);expect(toggle().props['aria-label']).toBe('Collapse navigation')});
 it('collapses, reopens and persists only its own versioned boolean',async()=>{values.set('existing-game-history','keep');await mount();await act(async()=>toggle().props.onClick());expect(toggle().props['aria-expanded']).toBe(false);expect(toggle().props['aria-label']).toBe('Open navigation');expect(values.get(SIDEBAR_PREFERENCE_KEY)).toBe('true');await act(async()=>toggle().props.onClick());expect(toggle().props['aria-expanded']).toBe(true);expect(values.get(SIDEBAR_PREFERENCE_KEY)).toBe('false');expect(values.get('existing-game-history')).toBe('keep');expect(fetch).not.toHaveBeenCalled()});
 it('restores the same choice when another shell mounts or the page refreshes',async()=>{await mount();await act(async()=>toggle().props.onClick());await act(async()=>view!.unmount());await mount();expect(toggle().props['aria-expanded']).toBe(false);await act(async()=>toggle().props.onClick());await act(async()=>view!.unmount());await mount();expect(toggle().props['aria-expanded']).toBe(true)});
 it.each(['invalid','{"collapsed":true}','1'])('fails open for invalid stored value %s',async value=>{values.set(SIDEBAR_PREFERENCE_KEY,value);await mount();expect(toggle().props['aria-expanded']).toBe(true)});
 it('reflects another tab changing or clearing the preference, without reacting to unrelated storage',async()=>{await mount();const dispatch=async(key:string|null,newValue:string|null)=>act(async()=>{events.dispatchEvent(Object.assign(new Event('storage'),{key,newValue}))});await dispatch('unrelated','true');expect(toggle().props['aria-expanded']).toBe(true);await dispatch(SIDEBAR_PREFERENCE_KEY,'true');expect(toggle().props['aria-expanded']).toBe(false);await dispatch(null,null);expect(toggle().props['aria-expanded']).toBe(true);expect(fetch).not.toHaveBeenCalled()});
 it('remains usable when browser storage is blocked',async()=>{Object.defineProperty(events,'localStorage',{get(){throw Error('Storage unavailable')}});await mount();await act(async()=>toggle().props.onClick());expect(toggle().props['aria-expanded']).toBe(false);await act(async()=>toggle().props.onClick());expect(toggle().props['aria-expanded']).toBe(true)});
 it('removes the storage listener when a shell unmounts',async()=>{const remove=vi.spyOn(events,'removeEventListener');await mount();await act(async()=>view!.unmount());view=undefined;expect(remove).toHaveBeenCalledWith('storage',expect.any(Function))});
});
