
import React from 'react';
import {create,act,type ReactTestRenderer} from 'react-test-renderer';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {useTurnoverTrainingClock} from '@/lib/use-turnover-training-clock';
import {turnoverTrainingPhase} from '@/domain/turnover-training';
let root:ReactTestRenderer|undefined,focus:()=>void;
const property='8335835769864192';
const asOf='2026-12-01T18:59:30Z';
function Probe(){const now=useTurnoverTrainingClock();return <span>{turnoverTrainingPhase({propertyId:property,date:'2026-12-01',asOf,sourceFreshness:'LIVE',housekeepingAvailable:true,enabled:true,available:true,revision:0},new Date(now))||'NONE'}</span>}
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date(asOf));vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{addEventListener:(_key:string,fn:()=>void)=>{focus=fn},removeEventListener:vi.fn()});vi.stubGlobal('fetch',vi.fn(()=>{throw Error('Clock must not read or write')}))});afterEach(async()=>{if(root)await act(async()=>root!.unmount());root=undefined;vi.useRealTimers();vi.unstubAllGlobals()});
it('actual mounted clock changes at 13:00 with no manual refresh or write',async()=>{await act(async()=>{root=create(<Probe/>)});expect(root!.toJSON()).toMatchObject({children:['TURNOVER']});await act(async()=>{vi.advanceTimersByTime(29999)});expect(root!.toJSON()).toMatchObject({children:['TURNOVER']});await act(async()=>{vi.advanceTimersByTime(1)});expect(root!.toJSON()).toMatchObject({children:['INSPECTION']});expect(fetch).not.toHaveBeenCalled()});
it('focus/reopen evaluates the real current clock and midnight drops the prior cohort',async()=>{await act(async()=>{root=create(<Probe/>)});await act(async()=>{vi.setSystemTime(new Date('2026-12-01T19:01:00Z'));focus()});expect(root!.toJSON()).toMatchObject({children:['INSPECTION']});await act(async()=>{vi.setSystemTime(new Date('2026-12-02T06:00:00Z'));focus()});expect(root!.toJSON()).toMatchObject({children:['NONE']});expect(fetch).not.toHaveBeenCalled()});
