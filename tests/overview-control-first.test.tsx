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
  expect(html).not.toContain('<time');expect(html).toContain('Financial data not loaded');
 });
 it('keeps zero, source date, retained qualification and unavailable amount distinct',()=>{
  const html=renderToStaticMarkup(<OverviewHeroRevenuePulses {...input()}/>);
  expect(html).toContain('MX$0');expect(html).toContain('0.0%');
  expect(html).not.toContain('<details');
  expect(html).not.toContain('<summary');
  expect(html).toContain('LAST CONFIRMED');expect(html).toContain('Oct 28, 2026');
  expect(html).toContain('dateTime="2026-10-29T01:00:00Z"');
  // Bar has no attempt or confirmation in this fixture: it is loading, not a failed read.
  expect(html).toContain('Loading Bar revenue');
 });
 it('does not render supplied financial values or dates for a restricted profile',()=>{
  auth.permissions=[];
  const html=renderToStaticMarkup(<OverviewHeroRevenuePulses {...input()}/>);
  expect(html.match(/<b>N\/A<\/b>/g)).toHaveLength(4);
  expect(html).not.toContain('MX$');expect(html).not.toContain('2026-10-29');expect(html).not.toContain('LAST CONFIRMED');
 });
 it('shows a failed first Bar read as unavailable rather than continuing its loading placeholder',()=>{
  const state=input();state.barSource={...emptyOverviewSource(),latestAttempt:'FAILED',error:'Source unavailable'};
  const html=renderToStaticMarkup(<OverviewHeroRevenuePulses {...state}/>);
  expect(html).toContain('Bar revenue unavailable');expect(html).toContain('UNAVAILABLE · no confirmed value');expect(html).not.toContain('Loading Bar revenue');
 });
 it('keeps active refresh and failed refresh qualifications distinct in the compact caption',()=>{
  const state=input();state.bedSource!.error='Last confirmed · refreshing';
  const refreshing=renderToStaticMarkup(<OverviewHeroRevenuePulses {...state}/>);
  expect(refreshing).toContain('LAST CONFIRMED · refreshing');expect(refreshing).not.toContain('refresh failed / incomplete');
  state.bedSource!.error='Provider unavailable';
  const failed=renderToStaticMarkup(<OverviewHeroRevenuePulses {...state}/>);
  expect(failed).toContain('LAST CONFIRMED · refresh failed / incomplete');expect(failed).toContain('Oct 28, 2026');expect(failed).toContain('MX$0');
 });
 it('keeps provisional coverage unconfirmed rather than asserting completeness',()=>{
  const state=input();state.bedSource!.state='PROVISIONAL';
  const html=renderToStaticMarkup(<OverviewHeroRevenuePulses {...state}/>);
  expect(html).toContain('PROVISIONAL · coverage unconfirmed');expect(html).toContain('dateTime="2026-10-29T01:00:00Z"');
 });
});
