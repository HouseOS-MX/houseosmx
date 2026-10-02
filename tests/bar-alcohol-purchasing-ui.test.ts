import {describe,it,expect,vi} from 'vitest';
import * as React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {BarAlcoholDynamicCost,salesFactFromOverview} from '@/components/BarAlcoholDynamicCost';
import type {OverviewRevenuePeriod} from '@/domain/overview-financial-pulse';
vi.stubGlobal('React',React);
describe('A6 Bar purchasing UI keeps truth and accounting boundaries',()=>{
 it('shows purchasing and ratio unavailable, the Monday PAR workflow, and never a COGS metric',()=>{
  const html=renderToStaticMarkup(React.createElement(BarAlcoholDynamicCost,{items:[],thresholds:[],freshness:'UNAVAILABLE',truncated:true}));
  for(const label of ['Alcohol purchased this month','Bar sales this month','Alcohol purchases / Bar sales','Next PAR replenishment','Monday review','separate from Bar Fixed','Unavailable','not accounting COGS'])expect(html).toContain(label);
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
