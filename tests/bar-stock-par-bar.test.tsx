import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {beforeAll,describe,expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {BarStockParBar} from '@/components/BarStockParBar';
import {barUnitConfirmationTargets} from '@/domain/bar-count-units';
import {evaluateBarInventoryStatus,type BarInventoryThreshold} from '@/domain/bar-inventory-standard';

const uuid='68946f30-c548-40f8-b9b4-e7f740730be4',supplyId=barUnitConfirmationTargets[uuid].supplyId;
const item={uuid,supplyId,name:'Synthetic Cristal',presentationName:null,presentationUnit:'UNIT',currentCountPresentation:19,lastCountDate:'2026-11-18T12:00:00Z'};
const threshold:BarInventoryThreshold={supplyUuid:uuid,supplyId,name:item.name,unitLabel:'boxes',minimum:22.5,ideal:25,updatedAt:'2026-11-18T12:00:00Z',unitConfirmation:{unit:'BOX',confirmedAt:'2026-11-12T12:00:00Z',rawPresentationName:null,rawPresentationUnit:'UNIT',pricePerUnitConfirmed:true,actor:{actorUserId:'synthetic-owner',actorName:'Synthetic Owner',actorRole:'Owner',actorUserCode:'XX'}}};
const props={item,threshold,standardAvailable:true,freshness:'LIVE' as const};
const render=(overrides:Partial<React.ComponentProps<typeof BarStockParBar>>={})=>renderToStaticMarkup(<BarStockParBar {...props} {...overrides}/>);
beforeAll(()=>{(globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true;});

describe('stock / published PAR presentation',()=>{
 it.each([[29.99,'red'],[30,'yellow'],[40,'yellow'],[50,'yellow'],[50.01,'green'],[100,'green'],[125,'green'],[0,'red'],[-20,'red']] as const)('uses the exact %s percent boundary without rounding the band',(ratio,band)=>{
  const html=render({item:{...item,currentCountPresentation:ratio/4}});
  expect(html).toContain(`data-band="${band}"`);expect(html).toContain(`${ratio}% PAR`);
  expect(html).toContain(`width:${Math.max(0,Math.min(100,ratio))}%`);
 });
 it.each([[19,76],[5,20]])('fills only the proportional part for %s / 25',(current,fill)=>{const html=render({item:{...item,currentCountPresentation:current}});expect(html).toContain(`width:${fill}%`);expect(html).toContain(`aria-valuenow="${fill}"`);expect(html).toContain('aria-valuemax="100"');});
 it.each([undefined,0,-1,NaN,Infinity])('keeps missing/invalid PAR %s neutral',(ideal)=>{const html=render({threshold:ideal===undefined?undefined:{...threshold,ideal}});expect(html).toContain('data-band="neutral"');expect(html).toContain('PAR unavailable');expect(html).not.toContain('role="meter"');});
 it.each([NaN,Infinity,-Infinity])('does not color nonfinite stock %s',(currentCountPresentation)=>{expect(render({item:{...item,currentCountPresentation}})).toContain('PAR unavailable');});
 it('does not infer purchasing units from names, recipe units or a threshold label',()=>{
  for(const mismatch of [{threshold:{...threshold,unitConfirmation:undefined}},{item:{...item,supplyId:'different'}},{item:{...item,presentationUnit:'BOTTLE'}},{threshold:{...threshold,supplyUuid:'different'}},{item:{...item,uuid:'unconfirmed-product'}}]){
   const html=render(mismatch);expect(html).toContain('PAR unavailable');expect(html).toContain('Unit unconfirmed');expect(html).toContain('data-band="neutral"');
  }
 });
 it('also reuses the existing confirmed bottle basis without applying recipe conversions',()=>{const bottle='3ceb24b2-01a5-4970-8644-af8b21f96651',id=barUnitConfirmationTargets[bottle].supplyId;const html=render({item:{...item,uuid:bottle,supplyId:id,presentationUnit:'MILLILITER'},threshold:{...threshold,supplyUuid:bottle,supplyId:id,unitConfirmation:{...threshold.unitConfirmation!,unit:'BOTTLE',rawPresentationUnit:'MILLILITER'}}});expect(html).toContain('76% PAR');expect(html).toContain('data-band="green"');});
 it('colors current reported stock by ratio even when a physical count is required, retaining its notice',()=>{for(const lastCountDate of [null,'invalid'])for(const [ratio,band] of [[29.99,'red'],[30,'yellow'],[40,'yellow'],[50,'yellow'],[50.01,'green'],[100,'green'],[125,'green'],[0,'red'],[-20,'red']] as const){const html=render({item:{...item,lastCountDate,currentCountPresentation:ratio/4}});expect(html).toContain(`Reported ${ratio}% PAR`);expect(html).toContain('Count required');expect(html).toContain(`data-band="${band}"`);expect(html).toContain(`width:${Math.max(0,Math.min(100,ratio))}%`);}});
 it.each(['STALE','UNAVAILABLE'] as const)('qualifies %s source evidence instead of presenting verified stock',(freshness)=>{const html=render({freshness});expect(html).toContain('76% PAR');expect(html).toContain('Source stale / unavailable');expect(html).toContain('data-band="neutral"');});
 it('keeps stale count-required reported stock neutral',()=>{const html=render({freshness:'STALE',item:{...item,lastCountDate:null}});expect(html).toContain('Reported 76% PAR');expect(html).toContain('Source stale / unavailable');expect(html).toContain('data-band="neutral"');});
 it('never uses a retained unconfirmed standard as current authority',()=>{const html=render({standardAvailable:false});expect(html).toContain('Standard unconfirmed');expect(html).toContain('PAR unavailable');});
 it('does not turn 80% PAR into a safe MIN assessment when MIN is 90%',()=>{expect(evaluateBarInventoryStatus(20,threshold)).toBe('BELOW_MIN');const html=render({item:{...item,currentCountPresentation:20}});expect(html).toContain('80% PAR');expect(html).toContain('see separate MIN status');expect(html).not.toMatch(/healthy|safe|controlled/i);});
 it('updates from existing incoming props without polling or mutations',async()=>{
  const fetch=vi.fn();vi.stubGlobal('fetch',fetch);const before=structuredClone(props);let tree!:ReactTestRenderer;
  try{await act(async()=>{tree=create(<BarStockParBar {...props}/>);});expect(tree.root.findByProps({role:'meter'}).props['aria-valuenow']).toBe(76);
   await act(async()=>tree.update(<BarStockParBar {...props} item={{...item,currentCountPresentation:5}}/>));expect(tree.root.findByProps({role:'meter'}).props['aria-valuenow']).toBe(20);expect(fetch).not.toHaveBeenCalled();expect(props).toEqual(before);
  }finally{if(tree)await act(async()=>tree.unmount());vi.unstubAllGlobals();}
 });
 it('keeps a fixed, motion-free neutral track and scopes color to its fill',()=>{const css=readFileSync('src/components/BarStockParBar.module.css','utf8');expect(css).toContain('width:128px');expect(css).toContain('height:6px');expect(css).toContain('font:12px/1.4');expect(css).not.toMatch(/animation|transition|@keyframes/);for(const band of ['green','yellow','red'])expect(css).toContain(`[data-band="${band}"] .fill`);});
 it('keeps readable labels and at least 3:1 contrast for every colored fill on the neutral track',()=>{const luminance=(hex:string)=>{const rgb=hex.match(/\w\w/g)!.map(v=>parseInt(v,16)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);return rgb[0]*0.2126+rgb[1]*0.7152+rgb[2]*0.0722;};const contrast=(a:string,b:string)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);};for(const fill of ['10845a','967014','8b4639'])expect(contrast(fill,'dfdcd3')).toBeGreaterThanOrEqual(3);expect(contrast('5f5c53','f7f5ef')).toBeGreaterThanOrEqual(4.5);});
});
