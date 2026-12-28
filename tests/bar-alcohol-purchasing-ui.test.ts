import {describe,it,expect,vi} from 'vitest';
import * as React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {BarAlcoholDynamicCost,salesFactFromOverview} from '@/components/BarAlcoholDynamicCost';
import type {OverviewRevenuePeriod} from '@/domain/overview-financial-pulse';
import type {AlcoholReplenishmentSupply} from '@/domain/bar-alcohol-purchasing';
import type {BarInventoryThreshold} from '@/domain/bar-inventory-standard';
vi.stubGlobal('React',React);
describe('A6 Bar purchasing UI keeps truth and accounting boundaries',()=>{
 const supply:AlcoholReplenishmentSupply={uuid:'tequila',name:'Don Julio Blanco',category:'Tequila',currentCountPresentation:4.83,presentationName:null,presentationUnit:'MILLILITER',price:500,priceWithTaxes:580,lastCountDate:null};
 const target:BarInventoryThreshold={supplyUuid:'tequila',supplyId:'canonical',name:supply.name,unitLabel:'MILLILITER',minimum:2,ideal:12,updatedAt:'2026-10-01'};
 const render=(patch:Partial<AlcoholReplenishmentSupply>={},par=12)=>renderToStaticMarkup(React.createElement(BarAlcoholDynamicCost,{items:[{...supply,...patch}],thresholds:[{...target,ideal:par}],freshness:'LIVE',truncated:false}));
 it('keeps a fractional gap separate from an unconfirmed buying unit instead of estimating an order from liquid recipe units',()=>{const html=render();for(const value of ['4.83 presentations','7.17 presentations','PHYSICAL COUNT REQUIRED','Parrot presentation/unit: MILLILITER','$580.00','Purchasing presentation unconfirmed'])expect(html).toContain(value);expect(html).not.toContain('$4,158.60');expect(html.replace(/<[^>]*>/g,' ')).not.toMatch(/4\.83\s+MILLILITER/);});
 it('shows negative raw stock, the clamped purchase quantity and both trust warnings',()=>{const html=render({name:'Bohemia Cristal',currentCountPresentation:-.08},14);for(const value of ['-0.08 presentations','14 presentations','NEGATIVE STOCK · PHYSICAL COUNT REQUIRED'])expect(html).toContain(value);expect(html).not.toContain('14.08 presentations');});
 it('missing cost never hides known purchasing quantity',()=>{const html=render({price:null,priceWithTaxes:null});expect(html).toContain('7.17 presentations');expect(html).toContain('PHYSICAL COUNT REQUIRED');expect(html).toContain('Canonical presentation cost unavailable');const row=html.match(/<tr><td><b>Don Julio Blanco[\s\S]*?<\/tr>/)![0];expect((row.match(/<b>Unavailable<\/b>/g)||[]).length).toBe(2);});
 it('shows purchasing and ratio unavailable, the Monday PAR workflow, and never a COGS metric',()=>{
  const html=renderToStaticMarkup(React.createElement(BarAlcoholDynamicCost,{items:[],thresholds:[],freshness:'UNAVAILABLE',truncated:true}));
  for(const label of ['Alcohol purchased this month','Bar sales this month','Recorded purchases / Bar sales','Next replenishment','separate from Bar Fixed','Unavailable','not accounting COGS'])expect(html).toContain(label);
  expect(html).not.toContain('COGS %');expect(html).not.toContain('<input');
 });
 it('labels partial Bar totals as partial and does not promote them to a complete ratio denominator',()=>{
  const month={key:'MONTH',amount:1000,state:'PARTIAL',source:'Parrot closed-day archive + current live day',coverage:{available:1,required:2,label:'1/2 dates eligible'},series:[{date:'2026-10-01',value:1000,state:'COMPLETE'},{date:'2026-10-02',value:null,state:'MISSING'}]} as OverviewRevenuePeriod;
  expect(salesFactFromOverview(month,'2026-10')).toMatchObject({amount:1000,status:'PARTIAL',source:'PARROT_SALES'});
  expect(salesFactFromOverview(undefined,'2026-10')).toMatchObject({amount:null,status:'UNAVAILABLE'});
 });
 it('rejects a stale-month or non-finite sales total rather than labeling it current MTD',()=>{
  const month={key:'MONTH',amount:1000,state:'LIVE',source:'Parrot',coverage:{available:1,required:1,label:'1/1'},series:[{date:'2026-09-30',value:1000,state:'COMPLETE'}]} as OverviewRevenuePeriod;
  expect(salesFactFromOverview(month,'2026-10')).toMatchObject({amount:null,status:'UNAVAILABLE'});
  expect(salesFactFromOverview({...month,series:[{date:'2026-10-01',value:1000,state:'COMPLETE'}],amount:NaN},'2026-10')).toMatchObject({amount:null,status:'UNAVAILABLE'});
 });
});

it('collapses only replenishment rows while preserving estimates, purchase controls and warnings outside',()=>{
 const html=renderToStaticMarkup(React.createElement(BarAlcoholDynamicCost,{items:[{uuid:'synthetic',name:'Synthetic spirit',category:'Tequila',currentCountPresentation:2,presentationName:'bottle',presentationUnit:'UNIT',price:5,priceWithTaxes:5,lastCountDate:null}],thresholds:[{supplyUuid:'synthetic',supplyId:'synthetic',name:'Synthetic spirit',unitLabel:'bottle',minimum:1,ideal:4,updatedAt:'old'}],freshness:'LIVE',truncated:false,canReadSales:false,purchaseAction:React.createElement('button',null,'Add purchase'),purchaseForm:React.createElement('div',null,'Existing purchase form')}));
 const [outside,inside]=html.split('<details><summary>Stock and PAR details</summary>');expect(inside).toBeDefined();expect(outside).toContain('Next replenishment');expect(outside).not.toContain('$10.00');expect(inside).toContain('PHYSICAL COUNT REQUIRED');expect(outside).toContain('Add purchase');expect(outside).toContain('Existing purchase form');expect(inside).toContain('Synthetic spirit');expect(inside).toContain('2 presentations');expect(inside).toContain('Estimated purchase');expect(html).not.toContain('<details open');
});
it('keeps unavailable, incomplete and retained qualifications visible before the collapsed table; compact Bar view stays unchanged',()=>{
 const props={items:[{uuid:'synthetic',name:'Synthetic spirit',category:'Tequila',currentCountPresentation:2,presentationName:'bottle',presentationUnit:'UNIT',price:null,priceWithTaxes:null,lastCountDate:null}],thresholds:[{supplyUuid:'synthetic',supplyId:'synthetic',name:'Synthetic spirit',unitLabel:'bottle',minimum:1,ideal:4,updatedAt:'old'}],freshness:'STALE' as const,truncated:true,canReadSales:false,asOf:'2026-11-18T12:00:00Z'};
 const html=renderToStaticMarkup(React.createElement(BarAlcoholDynamicCost,props)),outside=html.split('<details><summary>Stock and PAR details</summary>')[0];for(const warning of ['Unavailable','LAST CONFIRMED purchasing estimate','Inventory population incomplete'])expect(outside).toContain(warning);
 const compact=renderToStaticMarkup(React.createElement(BarAlcoholDynamicCost,{...props,compact:true}));expect(compact).not.toContain('Stock and PAR details');expect(compact).not.toContain('Replenishment warnings:');expect(compact).toContain('Open Inventory');
});

describe.each([true,false])('stock to PAR summary (compact=%s)',compact=>{
 const beer={uuid:'lager',name:'Pale lager',category:'Beer',presentationName:'case',presentationUnit:'UNIT',price:120,priceWithTaxes:125.5,currentCountPresentation:2.4,lastCountDate:'2026-11-02',stockConfirmed:true,supplier:'Sample brewery'};
 const target={supplyUuid:beer.uuid,supplyId:null,name:beer.name,unitLabel:'case',minimum:1,ideal:5,updatedAt:'2026-11-02'};
 const wine={...beer,uuid:'red',category:'Wine',name:'Red wine'};
 const summary=(items:AlcoholReplenishmentSupply[],thresholds:BarInventoryThreshold[],canReadSales=true)=>
  renderToStaticMarkup(React.createElement(BarAlcoholDynamicCost,{compact,items,thresholds,freshness:'LIVE',truncated:false,canReadSales})).split('Next replenishment')[1].split('Total monthly discounts')[0];
 it('names missing PAR before expansion and groups only whole, priced units by supplier',()=>{
  const html=summary([beer,wine,{...wine,uuid:'white',name:'White wine'}],[target]);
  const [visible,details]=html.split('<details>');
  for(const label of ['Provisional subtotal','$376.50','3 case','Excluded · PAR not defined · Red wine, White wine'])expect(visible).toContain(label);
  for(const label of ['1/3 supplies priced','Sample brewery · $376.50','Pale lager · 3 case · $376.50'])expect(details).toContain(label);
  expect(details).not.toContain('Red wine');
  expect(html).not.toContain('Unavailable');
 });
 it('keeps a real zero distinct from no costable rows and from a complete order',()=>{
  const empty=summary([wine],[]);
  expect(empty).toContain('Unavailable');
  expect(empty).toContain('PAR not defined · Red wine');
  expect(empty).not.toContain('$0.00');
  const zero=summary([{...beer,currentCountPresentation:5},wine],[target]);
  expect(zero).toContain('$0.00');
  expect(zero).toContain('Provisional subtotal');
  expect(zero).toContain('At or above PAR · Pale lager');
  expect(summary([beer],[target])).not.toContain('Provisional subtotal');
 });
 it('distinguishes unpriced units from missing PAR and keeps restricted summaries private',()=>{
  const html=summary([{...beer,price:null,priceWithTaxes:null},wine],[target]);
  expect(html).toContain('Excluded · Pale lager · Canonical presentation cost unavailable');
  expect(html).toContain('PAR not defined · Red wine');
  expect(summary([beer,wine],[target],false)).not.toMatch(/Red wine|Sample brewery|376.50/);
 });
});
