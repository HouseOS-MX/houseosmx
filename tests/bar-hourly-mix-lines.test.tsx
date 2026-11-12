import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {BarHourlyMixChart} from '@/components/BarHourlyMixChart';
import type {BarHourlyDrinkMix} from '@/domain/bar-drink-mix';

const row=(hour:number,beer=hour+1,other=24-hour):BarHourlyDrinkMix=>({hour:`${String(hour).padStart(2,'0')}:00`,beer,other});
const render=(rows:BarHourlyDrinkMix[],complete=false)=>renderToStaticMarkup(<BarHourlyMixChart rows={rows} complete={complete} itemRows={600}/>);
const lines=(html:string)=>[...html.matchAll(/<polyline\s+points="([^"]*)"[^>]*stroke="([^"]*)"/g)].map(match=>({points:match[1].split(' ').map(point=>point.split(',').map(Number)),stroke:match[2]}));
const hourXs=(hours:number[])=>hours.map(hour=>42+hour/23*660);

describe('observed-hour connecting lines',()=>{
 it('connects 16:00–19:00 for both series while preserving gaps at midnight and 13:00',()=>{
  const html=render([1,2,12,14,16,17,18,19,23].map(hour=>row(hour)));
  const segments=lines(html);
  expect(segments).toHaveLength(4);
  for(const stroke of ['var(--green)','var(--ink)']){
   expect(segments.filter(line=>line.stroke===stroke).map(line=>line.points.map(point=>point[0]))).toEqual([hourXs([1,2]),hourXs([16,17,18,19])]);
  }
  expect(html).toContain('INCOMPLETE ITEM / HOURLY COVERAGE');
  expect(html).toContain('Missing hours are unavailable, not zero');
  expect(html).not.toContain('>00:00</text>');expect(html).not.toContain('>13:00</text>');
  expect([...html.matchAll(/<circle /g)]).toHaveLength(18);
 });
 it('keeps all confirmed historical hours, including real zeroes, in two full lines',()=>{
  const html=render(Array.from({length:24},(_,hour)=>row(hour,hour===0?0:hour,0)),true),segments=lines(html);
  expect(segments).toHaveLength(2);
  for(const segment of segments)expect(segment.points.map(point=>point[0])).toEqual(hourXs(Array.from({length:24},(_,hour)=>hour)));
  expect(html).toContain('Empty hours are confirmed zero.');expect(html).not.toContain('INCOMPLETE ITEM');
 });
 it('retains isolated observed points without bridging unknown hours or midnight',()=>{
  const html=render([row(0),row(2),row(13),row(23)]);
  expect(lines(html)).toEqual([]);expect([...html.matchAll(/<circle /g)]).toHaveLength(8);
 });
 it('connects an explicitly observed zero without inventing an absent hour',()=>{
  const html=render([row(16,5,3),row(17,0,0),row(18,2,1),row(20)]),segments=lines(html);
  expect(segments).toHaveLength(2);
  for(const segment of segments)expect(segment.points.map(point=>point[0])).toEqual(hourXs([16,17,18]));
  expect(html).not.toContain('>19:00</text>');
 });
 it('does not add future-hour points on an incomplete current day',()=>{
  const html=render([16,17,18].map(hour=>row(hour)));
  expect(lines(html)).toHaveLength(2);expect(html).not.toContain('>19:00</text>');expect(html).not.toContain('>23:00</text>');
  expect(html).toContain('OBSERVED PEAK');expect(html).toContain('INCOMPLETE ITEM / HOURLY COVERAGE');
 });
 it('retains unavailable coverage for no rows and no line for one observed hour',()=>{
  expect(render([])).toContain('Hourly sold-item data is unavailable');expect(lines(render([]))).toEqual([]);
  expect(lines(render([row(16)]))).toEqual([]);
 });
});

describe('compact dashboard hourly presentation',()=>{
 it('keeps exactly the same geographic-free chart SVG and observed gaps',()=>{const rows=[row(16),row(17),row(19)];const normal=renderToStaticMarkup(<BarHourlyMixChart rows={rows} complete={false} itemRows={42}/>),compact=renderToStaticMarkup(<BarHourlyMixChart rows={rows} complete={false} itemRows={42} compact/>);expect(compact.match(/<svg[\s\S]*?<\/svg>/)?.[0]).toBe(normal.match(/<svg[\s\S]*?<\/svg>/)?.[0]);expect(compact).toContain('<details>');expect(compact).not.toContain('<details open');expect(compact).toContain('Missing hours are unavailable, not zero');});
 it('shows concise unavailable status with no invented zero or chart',()=>{const html=renderToStaticMarkup(<BarHourlyMixChart rows={[]} compact/>);expect(html).toContain('Hourly sales unavailable');expect(html).toContain('incomplete item / hourly coverage');expect(html).not.toContain('<svg');expect(html).not.toContain('Empty hours are confirmed zero');});
 it('preserves authoritative confirmed zero in compact mode',()=>{const html=renderToStaticMarkup(<BarHourlyMixChart rows={[row(0,0,0)]} complete itemRows={0} compact/>);expect(html).toContain('COMPLETE ITEM / HOURLY COVERAGE');expect(html).toContain('Empty hours are confirmed zero');expect(html).toContain('<svg');});
});
