import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeEach,describe,expect,it,vi} from 'vitest';
import {OverviewHeroRevenuePlaceholders,OverviewHeroRevenuePulses} from '@/components/OverviewFinancialPulses';
import type {OverviewFinancialPulseState} from '@/components/OverviewFinancialPulses';
import {emptyOverviewSource} from '@/domain/overview-source-result';
const auth=vi.hoisted(()=>({permissions:'ALL' as 'ALL'|[]}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:{permissions:auth.permissions,properties:['8335835769864192']}})}));
beforeEach(()=>auth.permissions='ALL');
function input():OverviewFinancialPulseState{
 const component={state:'NOT_ESTABLISHED' as const,percent:null,currentRevenue:null,comparisonRevenue:null,currentDates:[],comparisonDates:[],source:'Synthetic',basis:'Synthetic',reason:'Unavailable'};
 return {source:emptyOverviewSource(),data:{ok:true,property:{id:'8335835769864192',name:'Synthetic'},asOf:'2026-10-29T12:00:00Z',discountReview:null,
  weeklyRevenuePerformance:{state:'NOT_ESTABLISHED',reason:'Unavailable',week:{monday:'2026-10-26',sunday:'2026-11-01',completedThrough:null,completedDays:0},bed:component,bar:component,provisional:{date:'2026-10-29',bedRevenue:null,bedState:'UNAVAILABLE',barRevenue:null,barState:'UNAVAILABLE'}},
  bed:{available:true,confirmedAt:'2026-10-29T01:00:00Z',periods:[{key:'MONTH',label:'Month',currency:'MXN',amount:0,state:'COMPLETE',source:'Synthetic',basis:'Synthetic',coverage:{available:28,required:28,label:'Complete'},pace:{percent:0,state:'AT_RISK',expected:100,variance:-100,label:'Synthetic'},comparison:{value:100,label:'Synthetic'},series:[]}]},bar:{available:true,confirmedAt:'2026-10-29T12:00:00Z',periods:[]}},error:'Source unavailable',bedSource:{...emptyOverviewSource(),state:'LAST_CONFIRMED',lastConfirmedAt:'2026-10-29T01:00:00Z'},barSource:emptyOverviewSource()};
}
describe('shared control-first revenue slots',()=>{
 it('retains both N/A amount and ring slots without a reader',()=>{
  const html=renderToStaticMarkup(<OverviewHeroRevenuePlaceholders/>);
  expect(html.match(/data-overview-hero-pulse=/g)).toHaveLength(2);
  expect(html.match(/<b>N\/A<\/b>/g)).toHaveLength(4);
  expect(html).not.toContain('<time');expect(html).toContain('Financial data is not loaded');
 });
 it('keeps zero, source date, retained qualification and unavailable amount distinct',()=>{
  const html=renderToStaticMarkup(<OverviewHeroRevenuePulses {...input()}/>);
  expect(html).toContain('MX$0');expect(html).toContain('0.0%');
  expect(html).toContain('Last confirmed');expect(html).toContain('Oct 28, 2026');
  expect(html).toContain('dateTime="2026-10-29T01:00:00Z"');
  expect(html).toContain('Unavailable · no confirmed value available');expect(html).toContain('Source unavailable');
 });
 it('does not render supplied financial values or dates for a restricted profile',()=>{
  auth.permissions=[];
  const html=renderToStaticMarkup(<OverviewHeroRevenuePulses {...input()}/>);
  expect(html.match(/<b>N\/A<\/b>/g)).toHaveLength(4);
  expect(html).not.toContain('MX$');expect(html).not.toContain('2026-10-29');expect(html).not.toContain('Last confirmed');
 });
});
