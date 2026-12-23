import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {HouseBarGoal} from '@/components/HouseBarGoal';

const date='2026-12-22',asOf=date+'T23:00:00Z';
const goal={ok:true,date,asOf,percent:26.4,pace:'ON_PACE'};
let view:ReactTestRenderer;
const bar=()=>view.root.findByProps({role:'progressbar'}).props;
beforeEach(()=>{
 vi.useFakeTimers().setSystemTime(new Date(asOf));
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('window',globalThis);
 vi.stubGlobal('document',new EventTarget());
 vi.stubGlobal('fetch',vi.fn());
});
afterEach(async()=>{
 await act(async()=>view?.unmount());
 vi.unstubAllGlobals();
 vi.useRealTimers();
});

it('holds the initial value and pace through background activity until the page reloads',async()=>{
 vi.mocked(fetch).mockResolvedValueOnce(Response.json(goal));
 await act(async()=>{view=create(<HouseBarGoal/>)});
 const first=view.toJSON();
 expect(bar()['aria-valuenow']).toBe(26.4);
 expect(bar()['aria-valuetext']).toContain('on pace');
 expect(bar()['aria-valuetext']).toContain('17:00 Mexico City');
 await act(async()=>{
  document.dispatchEvent(new Event('visibilitychange'));
  await vi.advanceTimersByTimeAsync(16*60_000);
  view.update(<HouseBarGoal/>);
 });
 expect(fetch).toHaveBeenCalledTimes(1);
 expect(view.toJSON()).toEqual(first);
 await act(async()=>view.unmount());
 vi.mocked(fetch).mockResolvedValueOnce(Response.json({...goal,asOf:new Date().toISOString(),percent:34}));
 await act(async()=>{view=create(<HouseBarGoal/>)});
 expect(bar()['aria-valuenow']).toBe(34);
 expect(fetch).toHaveBeenCalledTimes(2);
 expect(fetch).toHaveBeenLastCalledWith('/api/operations/house-bar-goal',expect.objectContaining({cache:'no-store'}));
});

it.each([5,6,15,16])('checks freshness when loading a %i minute old reading',async minutes=>{
 vi.advanceTimersByTime(minutes*60_000);
 vi.mocked(fetch).mockResolvedValueOnce(Response.json(goal));
 await act(async()=>{view=create(<HouseBarGoal/>)});
 expect(bar()['aria-valuenow']).toBe(minutes>15?undefined:26.4);
 expect(bar()['aria-valuetext']).toContain(minutes>15?'unavailable':minutes>5?'stale':'on pace');
});

it('clears the previous reading when access changes and cancels the previous request',async()=>{
 vi.mocked(fetch).mockResolvedValueOnce(Response.json(goal)).mockResolvedValueOnce(new Response(null,{status:403}));
 await act(async()=>{view=create(<HouseBarGoal key="first"/>)});
 expect(bar()['aria-valuenow']).toBe(26.4);
 await act(async()=>view.update(<HouseBarGoal key="second"/>));
 expect(vi.mocked(fetch).mock.calls[0][1]?.signal?.aborted).toBe(true);
 expect(bar()['aria-valuenow']).toBeUndefined();
 expect(bar()['aria-valuetext']).toBe('Bar goal unavailable');
});
