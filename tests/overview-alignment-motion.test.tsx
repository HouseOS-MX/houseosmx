import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {HouseControlInstrument,HouseControlDetails} from '@/components/HouseControlInstrument';
import {CakeCoverage} from '@/components/BirthdayCoverageBridge';
import cakeStyles from '@/components/BirthdayCoverageBridge.module.css';

const controls={pmsStatus:'LIVE' as const,exceptions:{active:0,critical:0},maintenance:{active:0,critical:0},event:{recorded:0,required:0,atRisk:0,blockers:0},turnover:{total:13,atRisk:13,inspectionDue:0},blockedBeds:4};
let view:ReactTestRenderer|undefined;
beforeEach(()=>vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true));
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals()});
describe('Overview motion preserves operating truth',()=>{
 it('pauses and resumes the INCOMPLETE wave without changing its score, status or signal count',async()=>{
  await act(async()=>{view=create(<><HouseControlInstrument {...controls} tone="INCOMPLETE" signalCount={13}/><details><summary>Details</summary><HouseControlDetails {...controls} tone="INCOMPLETE" signalCount={13}/></details></>)});
  const snapshot=JSON.stringify(view!.toJSON());
  expect(snapshot).toContain('INCOMPLETE');expect(snapshot).toContain('60 percent');expect(view!.root.findAllByType('p').map(node=>node.children.join('')).join(' ')).toContain('13 recorded operating signals');
  const button=()=>view!.root.findByType('button');
  expect(button().props['aria-pressed']).toBe(false);expect(button().children.join('')).toBe('Pause wave');
  await act(async()=>button().props.onClick());
  expect(button().props['aria-pressed']).toBe(true);expect(button().children.join('')).toBe('Play wave');
  expect(JSON.stringify(view!.toJSON())).toContain('60 percent');expect(JSON.stringify(view!.toJSON())).toContain('INCOMPLETE');
  await act(async()=>button().props.onClick());
  expect(button().props['aria-pressed']).toBe(false);expect(button().children.join('')).toBe('Pause wave');
 });
 it('keeps an unavailable control score unknown even when the neutral wave is shown',async()=>{
  await act(async()=>{view=create(<HouseControlInstrument {...controls} pmsStatus="LOADING" tone="INCOMPLETE" signalCount={0}/>)});
  const output=JSON.stringify(view!.toJSON());expect(output).toContain('House controls --.');expect(output).not.toContain('100 percent');expect(output).toContain('INCOMPLETE');
 });
 it.each([true,false])('preserves the existing confirmed-today candle gate (%s)',async birthdayToday=>{
  await act(async()=>{view=create(<CakeCoverage percent={81} available birthdayToday={birthdayToday}/>)});
  expect(view!.root.findAllByProps({className:cakeStyles.flame})).toHaveLength(birthdayToday?1:0);
 });
});
