import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {worldMapCountryCodes} from '@/components/world-guest-map/country-codes';
import type {WorldGuestMapSummary} from '@/components/WorldGuestMap';

const geometry=vi.hoisted(()=>({renders:0,fail:false,props:null as any}));
vi.mock('next/dynamic',()=>({default:()=>function GeometryFixture(props:any){geometry.renders++;geometry.props=props;if(geometry.fail)throw Error('Synthetic geometry failure');return <svg data-geometry-loaded role="group" aria-label="Countries represented by current guests"/>;}}));
import {DeferredWorldGuestMap} from '@/components/DeferredWorldGuestMap';

const summary:WorldGuestMapSummary={countries:[{code:'MX',name:'Mexico',count:3},{code:'JP',name:'Japan',count:4},{code:'ZZ',name:'Unmapped country',count:1}],representedGuests:8,totalGuests:9,uniqueCountries:3,unknownGuests:1};
let root:ReactTestRenderer|undefined;
let observers:Array<{callback:IntersectionObserverCallback;observe:ReturnType<typeof vi.fn>;disconnect:ReturnType<typeof vi.fn>;options?:IntersectionObserverInit}>;
const text=(node:any):string=>typeof node==='string'?node:(node?.children??[]).map(text).join('');
const mount=async(props:Partial<React.ComponentProps<typeof DeferredWorldGuestMap>>={})=>{
 await act(async()=>{
  root=create(<DeferredWorldGuestMap summary={summary} confirmedAt="2026-11-27T13:00:00Z" {...props}/>,{
   createNodeMock:element=>element.props&&typeof element.props==='object'&&'data-deferred-map' in element.props?{}:null,
  });
 });
 return root!;
};
beforeEach(()=>{
 geometry.renders=0;geometry.fail=false;geometry.props=null;observers=[];vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('fetch',vi.fn(()=>{throw Error('Map presentation must not read sources');}));
 vi.stubGlobal('IntersectionObserver',class{constructor(callback:IntersectionObserverCallback,options?:IntersectionObserverInit){observers.push({callback,options,observe:this.observe,disconnect:this.disconnect});}observe=vi.fn();disconnect=vi.fn();});
});
afterEach(async()=>{if(root)await act(async()=>root!.unmount());root=undefined;vi.unstubAllGlobals();vi.restoreAllMocks();});

describe('Overview defers only map geometry',()=>{
 it('keeps server-rendered counts, exact list, gaps and freshness available without shapes',()=>{
  const html=renderToStaticMarkup(<DeferredWorldGuestMap summary={summary} confirmedAt="2026-11-27T13:00:00Z" onViewGaps={()=>{}}/>);
  for(const value of ['8 / 9','Japan','Mexico','Unmapped country','Map location unavailable','Current guest context','27 Nov, 07:00','Show map shapes','Open country context gaps: 1 unresolved'])expect(html).toContain(value);
  expect(html).not.toContain('<svg');expect(geometry.renders).toBe(0);expect(fetch).not.toHaveBeenCalled();
 });
 it('mounts geometry only within the viewport margin and passes the untouched canonical rows',async()=>{
  const before=structuredClone(summary);await mount();expect(geometry.renders).toBe(0);expect(observers[0].options).toEqual({rootMargin:'200px'});expect(observers[0].observe).toHaveBeenCalledTimes(1);
  await act(async()=>observers[0].callback([{isIntersecting:false}] as IntersectionObserverEntry[],{} as IntersectionObserver));expect(geometry.renders).toBe(0);
  await act(async()=>observers[0].callback([{isIntersecting:true}] as IntersectionObserverEntry[],{} as IntersectionObserver));
  expect(root!.root.findAllByProps({'data-geometry-loaded':true})).toHaveLength(1);expect(geometry.props.rows).toBe(summary.countries);expect(geometry.props.ranked.map((row:any)=>row.name)).toEqual(['Japan','Mexico','Unmapped country']);expect(summary).toEqual(before);expect(fetch).not.toHaveBeenCalled();expect(observers[0].disconnect).toHaveBeenCalled();
 });
 it.each(['focus','click','explicit'] as const)('supports %s loading without replacing the ranked-list control',async mode=>{
  await mount();const button=root!.root.findByProps({'data-country-row':'MX'});
  if(mode==='explicit')await act(async()=>root!.root.findAllByType('button').find(node=>text(node)==='Show map shapes')!.props.onClick());
  else await act(async()=>button.props[mode==='focus'?'onFocus':'onClick']());
  expect(geometry.renders).toBeGreaterThan(0);expect(root!.root.findByProps({'data-country-row':'MX'})).toBe(button);if(mode==='click')expect(geometry.props.active.name).toBe('Mexico');else expect(geometry.props.active).toBeUndefined();expect(fetch).not.toHaveBeenCalled();
 });
 it('updates offscreen counts and source qualifications immediately, with unchanged gaps arguments',async()=>{
  const gaps=vi.fn();await mount({onViewGaps:gaps});const changed={...summary,unknownGuests:2,totalGuests:10};
  await act(async()=>root!.update(<DeferredWorldGuestMap summary={changed} retained failed confirmedAt="2026-11-27T12:00:00Z" onViewGaps={gaps}/>));
  expect(geometry.renders).toBe(0);expect(text(root!.toJSON())).toContain('8 / 10');expect(text(root!.toJSON())).toContain('Last confirmed · latest refresh unavailable');expect(text(root!.toJSON())).toContain('27 Nov, 06:00');
  await act(async()=>root!.root.findByProps({'aria-label':'Open country context gaps: 2 unresolved'}).props.onClick());expect(gaps).toHaveBeenCalledTimes(1);expect(geometry.renders).toBe(0);
 });
 it('distinguishes missing, failed, partial and genuine zero country evidence before geometry loads',async()=>{
  await mount({summary:undefined,failed:true,onViewGaps:()=>{}});expect(root!.root.findByProps({'data-world-guest-map':true}).props['data-source-state']).toBe('UNAVAILABLE');expect(root!.root.findAllByType('dd').map(text)).toEqual(['—','—','—']);expect(root!.root.findByProps({'aria-label':'Open country context gaps: 0 unresolved'}).props.disabled).toBe(true);
  await act(async()=>root!.update(<DeferredWorldGuestMap summary={{countries:[],representedGuests:0,totalGuests:0,uniqueCountries:0,unknownGuests:0}} sourcePresentation={{state:'PARTIAL',label:'Partial source',detail:'Original partial qualification'}}/>));
  expect(root!.root.findAllByType('dd').map(text)).toEqual(['0 / 0','0','0']);expect(text(root!.toJSON())).toContain('Original partial qualification');expect(root!.root.findByProps({'data-world-guest-map':true}).props['data-source-state']).toBe('PARTIAL');expect(geometry.renders).toBe(0);
 });
 it('keeps counts, gaps and source state when the presentation chunk fails',async()=>{
  vi.spyOn(console,'error').mockImplementation(()=>{});geometry.fail=true;const gaps=vi.fn();await mount({onViewGaps:gaps,retained:true});await act(async()=>root!.root.findAllByType('button').find(node=>text(node)==='Show map shapes')!.props.onClick());
  expect(text(root!.toJSON())).toContain('Map shapes unavailable');expect(text(root!.toJSON())).toContain('8 / 9');expect(text(root!.toJSON())).toContain('Japan');expect(root!.root.findByProps({'data-world-guest-map':true}).props['data-source-state']).toBe('RETAINED');await act(async()=>root!.root.findByProps({'aria-label':'Open country context gaps: 1 unresolved'}).props.onClick());expect(gaps).toHaveBeenCalledTimes(1);
 });
 it('falls back to eager geometry when observation is unsupported',async()=>{vi.stubGlobal('IntersectionObserver',undefined);await mount();expect(geometry.renders).toBeGreaterThan(0);expect(fetch).not.toHaveBeenCalled();});
 it('disconnects on unmount and ignores an already queued observation',async()=>{await mount();const observer=observers[0];await act(async()=>root!.unmount());root=undefined;expect(observer.disconnect).toHaveBeenCalledTimes(1);await act(async()=>observer.callback([{isIntersecting:true}] as IntersectionObserverEntry[],{} as IntersectionObserver));expect(geometry.renders).toBe(0);});
 it('keeps the lightweight membership index identical to the existing geometry dataset',async()=>{const {default:countries}=await import('@/components/world-guest-map/countries.json');expect([...worldMapCountryCodes].sort()).toEqual(countries.map(country=>country.code).sort());});
});
