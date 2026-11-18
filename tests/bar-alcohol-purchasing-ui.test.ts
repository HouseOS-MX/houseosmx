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
 it('labels presentation stock correctly and shows fractional demand alongside the count warning and canonical tax-inclusive cost',()=>{const html=render();for(const value of ['4.83 presentations','7.17 presentations','PHYSICAL COUNT REQUIRED','Parrot presentation/unit: MILLILITER','$580.00','$4,158.60'])expect(html).toContain(value);expect(html.replace(/<[^>]*>/g,' ')).not.toMatch(/4\.83\s+MILLILITER/);});
 it('shows negative raw stock, the clamped purchase quantity and both trust warnings',()=>{const html=render({name:'Bohemia Cristal',currentCountPresentation:-.08},14);for(const value of ['-0.08 presentations','14 presentations','NEGATIVE STOCK · PHYSICAL COUNT REQUIRED'])expect(html).toContain(value);expect(html).not.toContain('14.08 presentations');});
 it('missing cost never hides known purchasing quantity',()=>{const html=render({price:null,priceWithTaxes:null});expect(html).toContain('7.17 presentations');expect(html).toContain('PHYSICAL COUNT REQUIRED');expect(html).toContain('Canonical presentation cost unavailable');const row=html.match(/<tr><td><b>Don Julio Blanco[\s\S]*?<\/tr>/)![0];expect((row.match(/<b>Unavailable<\/b>/g)||[]).length).toBe(2);});
 it('shows purchasing and ratio unavailable, the Monday PAR workflow, and never a COGS metric',()=>{
  const html=renderToStaticMarkup(React.createElement(BarAlcoholDynamicCost,{items:[],thresholds:[],freshness:'UNAVAILABLE',truncated:true}));
  for(const label of ['Alcohol purchased this month','Bar sales this month','Recorded purchases / Bar sales','Gross gap to PAR · before orders','Monday review','separate from Bar Fixed','Unavailable','not accounting COGS'])expect(html).toContain(label);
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
