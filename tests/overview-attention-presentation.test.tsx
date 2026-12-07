import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeEach,describe,expect,it,vi} from 'vitest';
import type {ManagementAlert,ManagementAlertCondition} from '@/domain/management-alerts';
const session=vi.hoisted(()=>({profile:{permissions:'ALL',properties:['8335835769864192']} as any}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>session}));
vi.mock('next/link',()=>({default:({children,prefetch,...props}:any)=><a {...props}>{children}</a>}));
import {ManagementAttentionView} from '@/components/OverviewAttention';
import {OperationalAttention} from '@/components/OverviewOperationalSurface';

const alert=(id:string,severity:ManagementAlert['severity'],source:ManagementAlert['source']='REQUIREMENT'):ManagementAlert=>({id,severity,source,fact:`Recorded issue ${id}`,owner:'Existing responsible function',freshness:'LAST CONFIRMED · original source date',impact:'Retained impact and evidence qualification.',action:'Retained required action.',href:`/operations/automation?requirement=${id}`});
const render=(alerts:ManagementAlert[]=[],conditions:ManagementAlertCondition[]=[],error='')=>renderToStaticMarkup(<ManagementAttentionView alerts={alerts} conditions={conditions} error={error} existing={[]}/>);
const operational={condition:{data:{controls:{blockedBeds:9,cloudbedsBlockedBeds:2,unconfirmedBeds:0,turnover:{atRisk:0,inspectionDue:0},exceptions:{active:0,critical:0},maintenance:{active:0,critical:0}}}},priorities:{data:null},context:{data:{verificationEvidence:{state:'INCOMPLETE',detail:'Missing evidence does not establish that work was not completed.'}}}};

beforeEach(()=>{session.profile={permissions:'ALL',properties:['8335835769864192']}});
describe('compact attention presentation',()=>{
 it('keeps source order, exact destination, issue, responsible function and last-confirmed qualification',()=>{
  const html=render([alert('first','CRITICAL'),alert('second','WATCH')]);
  expect(html.indexOf('data-management-alert="first"')).toBeLessThan(html.indexOf('data-management-alert="second"'));
  expect(html).toContain('href="/operations/automation?requirement=first"');
  expect(html).toContain('Recorded issue first');expect(html).toContain('Existing responsible function');expect(html).toContain('LAST CONFIRMED · original source date');
  expect(html).toContain('2 to review');
 });
 it('keeps full source impact and required action inside a named native disclosure',()=>{
  const html=render([alert('first','AT_RISK')]);
  expect(html).toContain('<details');expect(html).toContain('<summary>Review &amp; source details</summary>');expect(html.match(/<details[\s>]/g)).toHaveLength(1);
  expect(html).toContain('Retained impact and evidence qualification.');expect(html).toContain('Retained required action.');
  expect(html).not.toContain('<details open');
 });
 it('shows textual severity for every existing severity without turning WATCH into a higher risk',()=>{
  for(const severity of ['CRITICAL','HIGH_PRIORITY','AT_RISK','WATCH','INFO'] as const){
   const html=render([alert('one',severity)]);expect(html).toContain(`data-severity="${severity}"`);expect(html).toContain(severity.replaceAll('_',' '));
  }
 });
 it('keeps discount limitations visible before opening its complete evidence',()=>{
  const html=render([alert('discount','WATCH','BAR_DISCOUNT')]);
  expect(html.indexOf('This rate alone does not establish misconduct or loss.')).toBeLessThan(html.indexOf('<details'));
  expect(html).toContain('Review discounts');
 });
 it('retains unavailable source coverage as a condition, not an alert or a clear state',()=>{
  const html=render([],[{id:'missing',source:'WEEKLY_REVENUE',label:'Comparison not established',freshness:'INCOMPLETE',reason:'Missing coverage is not evidence of failure.',href:'/operations/overview#weekly-revenue-performance'}]);
  expect(html).toContain('<b>Source coverage</b>');expect(html).toContain('Comparison not established · INCOMPLETE');expect(html.indexOf('Comparison not established · INCOMPLETE')).toBeLessThan(html.indexOf('<details'));expect(html).toContain('Missing coverage is not evidence of failure.');
  expect(html).not.toContain('to review');expect(html).not.toContain('No management-review condition');
 });
 it('does not represent a failed read as a clear or empty register',()=>{
  const html=render([],[],'Saved source unavailable');expect(html).toContain('role="alert"');expect(html).toContain('Saved source unavailable');expect(html).not.toContain('No management-review condition');
 });
 it('keeps authorized operational links and incomplete evidence without rendering financial or guest records',()=>{
  session.profile={permissions:'ALL',properties:['8335835769864192']};
  const html=renderToStaticMarkup(<OperationalAttention data={operational as any}/>);
  expect(html).toContain('href="/operations/rooms"');expect(html).toContain('2 beds blocked in Cloudbeds');expect(html.slice(0,html.indexOf('<details'))).not.toContain('Housekeeping completion is not established');expect(html.slice(html.indexOf('<details'))).toContain('INCOMPLETE');expect(html).toContain('Missing evidence does not establish that work was not completed.');
  expect(html).not.toContain('Bed Revenue');expect(html).not.toContain('Guest name');
 });
 it('never substitutes House OS holds for missing or zero Cloudbeds blocks',()=>{
  const data=structuredClone(operational) as any;
  const render=()=>renderToStaticMarkup(<OperationalAttention data={data}/>);
  delete data.condition.data.controls.cloudbedsBlockedBeds;
  expect(render()).toContain('Cloudbeds bed-block count unavailable');
  data.condition.data.controls.cloudbedsBlockedBeds=0;
  expect(render()).not.toContain('beds blocked in Cloudbeds');
  data.condition.data.controls.cloudbedsBlockedBeds=3;
  data.condition.state='LAST_CONFIRMED';
  expect(render()).toContain('3 beds blocked in Cloudbeds · last confirmed');
  data.condition.state='UNAVAILABLE';
  expect(render()).toContain('Cloudbeds bed-block count unavailable');
 });
 it('preserves denied navigation and absent-source behavior for restricted readers',()=>{
  session.profile=null;
  const html=renderToStaticMarkup(<OperationalAttention data={operational as any}/>);
  expect(html).toContain('2 beds blocked in Cloudbeds');expect(html).not.toContain('href=');
  expect(renderToStaticMarkup(<OperationalAttention data={undefined}/>)).toBe('');
 });
 it.each(['CURRENT','LAST_CONFIRMED','UNAVAILABLE'])('does not present a legacy %s all-work total as either an alert or a confirmed zero',state=>{
  const data=structuredClone(operational) as any;
  data.condition.data=null;data.context.data=null;data.priorities={state,data:{atRisk:19,population:'COMPLETE'}};
  const html=renderToStaticMarkup(<OperationalAttention data={data}/>);
  expect(html).toContain('Current Requirement alert count unavailable.');
  expect(html).not.toContain('19 Requirements at risk');expect(html).not.toContain('No additional operating alerts');
 });
 it('qualifies last-confirmed and partial counts, withholds restricted or unavailable data, and accepts a current filtered zero',()=>{
  const data=structuredClone(operational) as any;
  data.condition.data=null;data.context.data=null;
  data.priorities={state:'LAST_CONFIRMED',data:{atRisk:19,alertCounts:{atRisk:3,overdue:0,escalated:0,verificationRequired:0}}};
  const render=()=>renderToStaticMarkup(<OperationalAttention data={data}/>);
  expect(render()).toContain('3 Requirements at risk');expect(render()).toContain('Requirement alert counts are last confirmed.');
  data.priorities.state='UNAVAILABLE';expect(render()).not.toContain('3 Requirements at risk');
  data.priorities.state='RESTRICTED';expect(render()).toBe('');
  data.priorities.data.alertCounts.atRisk=0;data.priorities.state='CURRENT';data.priorities.data.population='INCOMPLETE';
  expect(render()).toContain('partial coverage');expect(render()).not.toContain('No additional operating alerts');
  data.priorities.data.population='COMPLETE';expect(render()).toContain('No additional operating alerts to show.');
 });
 it('keeps linked non-additive operating counts visible and the complete evidence in one disclosure',()=>{
  const data=structuredClone(operational) as any;
  data.condition.data.controls.cloudbedsBlockedBeds=4;data.condition.data.controls.turnover.atRisk=6;data.condition.data.controls.maintenance.active=1;
  data.priorities.data={atRisk:180,verificationRequired:14,escalated:20,overdue:28,alertCounts:{atRisk:172,verificationRequired:2,escalated:12,overdue:20}};
  const html=renderToStaticMarkup(<OperationalAttention data={data}/>),primary=html.slice(0,html.indexOf('<details'));
  for(const fact of ['4 beds blocked in Cloudbeds','1 urgent or critical maintenance items','172 Requirements at risk'])expect(primary).toContain(fact);
  for(const href of ['/operations/rooms','/tools/maintenance','/operations/automation'])expect(primary).toContain(`href="${href}"`);
  expect(primary).not.toContain('6 turnovers at risk');expect(primary).not.toContain('180 Requirements at risk');expect(primary).not.toContain('Related counts may overlap');expect(primary).not.toContain('Owner decisions');expect(primary).not.toContain('handled');
  expect(html.match(/<details[\s>]/g)).toHaveLength(1);expect(html).toContain('<summary>Work &amp; source details</summary>');
  expect(html.slice(html.indexOf('<details'))).toContain('Related counts may overlap');
  expect(html).toContain('2 awaiting verification · 12 escalated · 20 overdue');expect(html).toContain('READY must not be inferred from assignment or routing alone.');
  expect(html).not.toContain('assignment discrepancy');expect(html).not.toContain('Front Desk must');
 });
});
