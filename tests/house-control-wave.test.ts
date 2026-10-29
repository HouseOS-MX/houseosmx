import {describe,it,expect} from 'vitest';
import {controlWaveGeometry} from '@/components/house-control-wave';

const points=(path:string)=>Array.from(path.matchAll(/L([\d.]+),([\d.-]+)/g),match=>({x:Number(match[1]),y:Number(match[2])}));
describe('connected control wave presentation',()=>{
 it.each([300,520,750])('starts directly at the ring edge at width %i',width=>{
  const g=controlWaveGeometry(width,0);
  expect(g.path.startsWith(`M${g.cx+g.radius},${g.cy} L${g.cx+g.radius+14},${g.cy}`)).toBe(true);
  expect(points(g.path).every(p=>p.x<width&&p.y>=0&&p.y<=g.height)).toBe(true);
 });
 it.each([300,520])('advances the same heartbeat peak to the right at width %i',width=>{
  const peak=(time:number)=>points(controlWaveGeometry(width,time).path).reduce((best,p)=>p.y<best.y?p:best);
  const before=peak(0),after=peak(100);
  expect(after.x-before.x).toBeCloseTo(width<430?8:10,0);
  expect(after.y).toBeCloseTo(before.y,0);
 });
 it('is deterministic for a paused elapsed time and adapts to narrow widths',()=>{
  expect(controlWaveGeometry(300,600)).toEqual(controlWaveGeometry(300,600));
  expect(controlWaveGeometry(300,0).radius).toBe(50);
  expect(controlWaveGeometry(520,0).radius).toBe(76);
 });
});
