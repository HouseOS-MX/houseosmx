import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeEach,describe,it,expect,vi} from 'vitest';
import {OverviewOperationalSurface} from '@/components/OverviewOperationalSurface';
import {overviewOperationalFixture} from './helpers/overview-operational-fixture';
import {emptyOverviewSource} from '@/domain/overview-source-result';
const canonical=vi.hoisted(()=>({count:4 as number|null,lastConfirmed:false}));
vi.mock('@/lib/use-deeper-house-risk',()=>({useDeeperHouseRisk:()=>canonical}));
const auth=vi.hoisted(()=>({permissions:'ALL' as 'ALL'|[]}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:{permissions:auth.permissions,properties:['8335835769864192']},verification:'AUTHENTICATED',user:{id:'synthetic',role:'Owner'}})}));
vi.mock('next/link',()=>({default:({children,prefetch,...props}:React.ComponentProps<'a'>&{prefetch?:boolean})=><a {...props}>{children}</a>}));
beforeEach(()=>{auth.permissions='ALL';canonical.count=4;canonical.lastConfirmed=false});
const input=()=>{const data=overviewOperationalFixture();data.experience={state:'RESTRICTED',data:null,asOf:null,source:'Restricted'};data.condition.state='LAST_CONFIRMED';data.condition.data={condition:'INCOMPLETE',tone:'INCOMPLETE',signalCount:13,reason:'Full condition explanation retained.',dataHealth:'INCOMPLETE',controls:{pmsStatus:'LIVE',exceptions:{active:0,critical:0},maintenance:{active:0,critical:0},event:{recorded:0,required:0,atRisk:0,blockers:0},turnover:{total:13,atRisk:13,inspectionDue:0},blockedBeds:4}};data.priorities={state:'LAST_CONFIRMED',data:{population:'COMPLETE',active:25,atRisk:2,criticalAtRisk:0,verificationRequired:3,governanceGaps:4,sourceTruth:5,governed:16,ambiguous:0,escalated:0,overdue:0},asOf:data.asOf,source:'Synthetic requirement source'};return data};
const render=(data=input())=>{data.condition.asOf=new Date().toISOString();return renderToStaticMarkup(<OverviewOperationalSurface data={data} source={{...emptyOverviewSource(),state:'CURRENT',value:data}} weather={emptyOverviewSource()}/>)};
describe('shared House Condition native disclosure',()=>{
 it('distinguishes a dated percentage, pending read, no guests and no report',()=>{
  const data=input();
  data.condition.guestJourneysPending=true;
  expect(render(data)).toContain('Loading…');
  data.condition.guestJourneysPending=false;
  expect(render(data)).toContain('Report unavailable');
  data.condition.guestJourneys={from:'2026-11-14',through:'2026-12-13',uniqueCdmx:1200,reachedPuebla:20};
  expect(render(data)).toContain('1.67%');expect(render(data)).toContain('Dec 13, 2026');
  data.condition.guestJourneys.reachedPuebla=0;
  expect(render(data)).toContain('>0%<');
  data.condition.guestJourneys.uniqueCdmx=0;
  expect(render(data)).toContain('No guests');
 });
 it('keeps the compact current counts/status visible and all explanatory facts in the accessible description without visible disclosure controls',()=>{
  const html=render(),start=html.indexOf('data-house-condition-details'),end=html.indexOf('</section>',start),outside=html.slice(0,start),details=html.slice(start,end),requirements=html.slice(html.indexOf('data-context-requirements'),html.indexOf('data-birthday-card'));
  expect(outside).toContain('4/5 controls clear');expect(outside).toContain('LAST CONFIRMED');expect(details).toContain('House health unconfirmed');expect(outside).not.toContain('4 at risk');expect(requirements).toContain('4 at risk');expect(requirements).not.toContain('2 at risk');expect(requirements).toContain('3 verification required');expect(outside).toContain('UNCONFIRMED');expect(outside).toContain('Guest Journeys');expect(outside.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ')).toContain('OPERATIONAL CONTROLS');expect(outside).not.toContain('4 bed blocks');
  for(const fact of ['Full condition explanation retained.','13 recorded operating signals','not a health score','25 active','4 genuine governance gaps','5 intentional source-truth controls','Physical bed truth: CLEAR']){expect(details).toContain(fact);expect(outside).not.toContain(fact)}
  expect(outside).toContain('data-house-preflights');expect(outside).toContain('aria-describedby');expect(outside).toContain('hidden=""');expect(html).not.toContain('<summary>Details</summary>');expect(html).not.toContain('Review and archive');
 });
 it('does not label current evidence as last confirmed in the control readout',()=>{
  const data=input();data.condition.state='CURRENT';const html=render(data);const instrument=html.slice(html.indexOf('data-control-instrument'),html.indexOf('data-house-condition-footer'));
  expect(instrument).toContain('CURRENT');expect(instrument).not.toContain('LAST CONFIRMED');
 });
 it('keeps confirmed zeros distinct from unavailable Requirement counts',()=>{
  const data=input();canonical.count=0;data.priorities.data!.atRisk=93;data.priorities.data!.verificationRequired=0;expect(render(data)).toContain('0 at risk');
  canonical.count=null;const html=render(data),row=html.slice(html.indexOf('data-context-requirements'),html.indexOf('data-birthday-card'));expect(row).toContain('Unavailable');expect(row).not.toContain('0 at risk');
 });
 it('retains the original row if context is restricted and preserves stale status after moving',()=>{
  const data=input();canonical.lastConfirmed=true;
  const html=render(data);
  expect(html.slice(html.indexOf('data-context-requirements'),html.indexOf('data-birthday-card'))).toContain('LAST CONFIRMED');
  data.context={...data.context,state:'RESTRICTED',data:null};
  const fallback=render(data);
  expect(fallback).not.toContain('data-context-requirements');
  expect(fallback.slice(fallback.indexOf('data-house-condition-footer'),fallback.indexOf('data-house-condition-details'))).toContain('4 at risk');
 });
 it('does not expose the disclosure or its facts when House condition is restricted',()=>{
  const data=input();data.condition={...data.condition,state:'RESTRICTED',data:null};const html=render(data);expect(html).not.toContain('data-house-condition-details');expect(html).not.toContain('Full condition explanation retained.');expect(html).not.toContain('data-context-requirements');
 });
});
