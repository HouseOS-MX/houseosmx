import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {HouseConditionCard,type HouseConditionSnapshot} from '@/components/HouseConditionCard';
import {FrontDeskGuestExperience} from '@/components/FrontDeskGuestExperience';
import {houseControlScoreClass} from '@/components/HouseControlInstrument';
import styles from '@/components/HouseControlInstrument.module.css';
import {measureHouseControl,type HouseControlInput} from '@/domain/house-control';
import {CONTROL_CONFIRMATION_MAX_MS,retainHouseCondition} from '@/domain/overview-display-continuity';
import {positions,rolePermissions,type AccessProfile} from '@/config/access/permissions';
import {staffOverviewAccess} from '@/domain/staff-overview';
import {useOperationalOverview} from '@/components/OverviewOperationalSurface';
import {overviewOperationalFixture} from './helpers/overview-operational-fixture';

const auth=vi.hoisted(()=>({id:'synthetic-owner',body:null as ReturnType<typeof overviewOperationalFixture>|null,profile:{permissions:'ALL',properties:['8335835769864192']} as AccessProfile}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:auth.profile,verification:'AUTHENTICATED',user:{id:auth.id,role:'Owner'}})}));
vi.mock('@/lib/use-overview-source',async original=>({...await original<typeof import('@/lib/use-overview-source')>(),useOverviewSource:(o:{url:string})=>({state:'CURRENT',value:o.url.includes('staff-overview')?auth.body:null,latestAttempt:'SUCCESS',error:''})}));
vi.mock('next/link',()=>({default:({children,prefetch,...props}:React.ComponentProps<'a'>&{prefetch?:boolean})=><a {...props}>{children}</a>}));
const at='2026-11-03T18:00:00Z',now=Date.parse(at);
const clear:HouseControlInput={pmsStatus:'LIVE',exceptions:{active:0,critical:0},maintenance:{active:0,critical:0},blockedBeds:0,event:{recorded:15,required:15,atRisk:0,blockers:0},turnover:{total:2,atRisk:0,inspectionDue:0}};
function snapshot(controls:HouseControlInput=clear):HouseConditionSnapshot{return{
 condition:{state:'CURRENT',asOf:at,source:'Synthetic permitted controls',data:{condition:'INCOMPLETE',dataHealth:'INCOMPLETE',reason:'Required coverage is incomplete.',tone:'INCOMPLETE',signalCount:3,controls}},
 priorities:{state:'UNAVAILABLE',asOf:null,source:'Synthetic unavailable population',data:null},
}}
const render=(s:HouseConditionSnapshot|null)=>renderToStaticMarkup(<HouseConditionCard {...s} showUnconfirmedInstrument/>);
const failed={...clear,blockedBeds:1,exceptions:{active:1,critical:1}},watch={...clear,maintenance:{active:1,critical:0}};
const assertTone=(html:string,tone:'CRITICAL'|'WATCH'|'INCOMPLETE',ring:string)=>{
 expect(html).toContain(ring);
 expect(html).toContain(`control state ${tone}`);
};
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(now);auth.id='synthetic-owner';auth.profile={id:'synthetic',label:'Synthetic',mode:'ROLE',permissions:'ALL',properties:['8335835769864192']}});
afterEach(()=>vi.useRealTimers());

describe('shared ring, ECG and Details preserve valid warnings during incomplete coverage',()=>{
 it.each([[100,styles.ringClear],[90,styles.ringClear],[89,styles.ringWatch],[80,styles.ringWatch],[79,styles.ringCritical],[0,styles.ringCritical],[null,styles.ringUnknown]] as const)('colors the displayed score %s', (score,color)=>{
  expect(houseControlScoreClass(score)).toBe(color);
 });
 it.each(['CURRENT','LAST_CONFIRMED'] as const)('shows a failed control for %s evidence, keeping coverage and score qualified',state=>{
  const s=snapshot(failed);s.condition.state=state;
  const html=render(s);assertTone(html,'CRITICAL',styles.ringWatch);
  expect(html).toContain('House health unconfirmed');expect(html).toContain('UNCONFIRMED');expect(html).toContain('source coverage');
  expect(html).toContain(`${measureHouseControl(failed).score} percent`);expect(html).toContain('Physical bed truth: CLEAR');
  expect(html).toContain('3 recorded operating signals');expect(html).toContain('Required coverage is incomplete.');
  expect(s.condition.asOf).toBe(at);expect(s.condition.data?.tone).toBe('INCOMPLETE');
 });
 it.each(['CURRENT','LAST_CONFIRMED'] as const)('shows an established WATCH without forcing critical for %s evidence',state=>{
  const s=snapshot(watch);s.condition.state=state;const html=render(s);assertTone(html,'WATCH',styles.ringClear);
  expect(html).not.toContain(styles.ringCritical);expect(html).toContain('Maintenance: NEEDS ATTENTION');expect(html).toContain('92 percent as of 12:00');
 });
 it('lets FAILED outrank WATCH using the existing checks',()=>assertTone(render(snapshot({...watch,exceptions:{active:1,critical:1}})),'CRITICAL',styles.ringCritical));
 it.each([
  ['exceptions',{...clear,exceptions:{active:1,critical:1}}],
  ['maintenance',{...clear,maintenance:{active:1,critical:1}}],
  ['event',{...clear,event:{...clear.event,blockers:1}}],
  ['turnover',{...clear,turnover:{...clear.turnover,atRisk:1}}],
 ] as const)('uses the existing %s FAILED rule',(_name,input)=>assertTone(render(snapshot(input)),'CRITICAL',styles.ringWatch));
 it.each([
  ['exceptions',{...clear,exceptions:{active:1,critical:0}}],
  ['event',{...clear,event:{...clear.event,atRisk:1}}],
  ['inspection',{...clear,turnover:{...clear.turnover,inspectionDue:1}}],
 ] as const)('uses the existing %s WATCH rule',(_name,input)=>assertTone(render(snapshot(input)),'WATCH',styles.ringClear));
 it('qualifies a full control score while overall coverage is incomplete',()=>{
  const s=snapshot();s.condition.data!.tone='CLEAR';const html=render(s);assertTone(html,'INCOMPLETE',styles.ringClear);
  expect(html).not.toContain(styles.ringUnknown);expect(html).toContain('House controls 100 percent as of 12:00');expect(html).not.toContain('House stable');
 });
 it('does not present a retained perfect score as current on Front Desk',()=>{
  const s=snapshot();s.condition.state='LAST_CONFIRMED';
  Object.assign(s.condition.data!,{condition:'STABLE',tone:'CLEAR',dataHealth:'COMPLETE'});
  const html=renderToStaticMarkup(<FrontDeskGuestExperience snapshot={s}/>);
  expect(html).toContain('House controls 100 percent as of 12:00');
  expect(html).toContain('LAST CONFIRMED');
  expect(html).toContain('>100%</text>');
  expect(html).not.toContain(styles.ringUnknown);
 });
 it('shows the saved five-control percentage at the original local time on both screens until expiry, then restores a fresh score',()=>{
  const s=snapshot({...clear,event:{...clear.event,recorded:0}});
  s.condition.state='LAST_CONFIRMED';
  s.condition.asOf='2026-12-23T02:40:28.065Z';
  const stamp=Date.parse(s.condition.asOf);
  for(const draw of [()=>render(s),()=>renderToStaticMarkup(<FrontDeskGuestExperience snapshot={s}/>)]) {
   vi.setSystemTime(stamp+CONTROL_CONFIRMATION_MAX_MS);
   const html=draw();
   expect(html).toContain(styles.ringClear);
   expect(html).toContain('>100%</text>');
   expect(html).toContain('>AS OF</tspan>');
   expect(html).toContain('>20:40</tspan>');
   expect(html).not.toContain('Controls unavailable');
   expect(html).not.toContain(styles.ringUnknown);
   vi.advanceTimersByTime(1);
   expect(draw()).toContain('House controls --.');
   expect(draw()).toContain(styles.ringUnknown);
   expect(draw()).not.toContain(styles.ringClear);
   expect(draw()).not.toContain('20:40');
  }
  s.condition.state='CURRENT';s.condition.asOf=new Date().toISOString();
  Object.assign(s.condition.data!,{condition:'STABLE',tone:'CLEAR',dataHealth:'COMPLETE'});
  const live=render(s);
  expect(live).toContain('House controls 100 percent');
  expect(live).toContain(styles.ringClear);
  expect(live).not.toContain('AS OF');
 });
 it.each(['UNAVAILABLE','INCOMPLETE'] as const)('does not promote unestablished %s facts to a warning',state=>{
  const s=snapshot(failed);s.condition.state=state;assertTone(render(s),'INCOMPLETE',styles.ringUnknown);
 });
 it.each([null,'not-a-date','2026-11-03T18:00:01Z'])('does not color facts without a valid original confirmation (%s)',asOf=>{
  const s=snapshot(failed);s.condition.asOf=asOf;assertTone(render(s),'INCOMPLETE',styles.ringUnknown);
 });
 it('keeps the original expiry boundary without renewing it',()=>{
  const s=snapshot(failed);vi.setSystemTime(now+CONTROL_CONFIRMATION_MAX_MS);assertTone(render(s),'CRITICAL',styles.ringWatch);
  vi.setSystemTime(now+CONTROL_CONFIRMATION_MAX_MS+1);assertTone(render(s),'INCOMPLETE',styles.ringUnknown);expect(s.condition.asOf).toBe(at);
 });
 it('keeps genuinely loading/unknown controls grey with an unavailable score',()=>{
  const html=render(snapshot({...clear,pmsStatus:'LOADING'}));assertTone(html,'INCOMPLETE',styles.ringUnknown);expect(html).toContain('House controls --.');
 });
 it('preserves complete CLEAR assessment when supported',()=>{
  const s=snapshot();s.condition.data={...s.condition.data!,condition:'STABLE',tone:'CLEAR',dataHealth:'COMPLETE'};
  const html=render(s);expect(html).toContain(styles.ringClear);expect(html).toContain('House stable');expect(html).toContain('100 percent');expect(html).toContain('control state CLEAR');
 });
 it('retains a warning through a weak or older refresh, then removes it at the original expiry',()=>{
  const before=snapshot(failed),old=snapshot();old.condition.asOf=new Date(now-30*60_000).toISOString();
  let retained=retainHouseCondition(before,old,now+1000)!;assertTone(render(retained),'CRITICAL',styles.ringWatch);
  expect(retained.condition.state).toBe('LAST_CONFIRMED');expect(retained.condition.asOf).toBe(at);
  retained=retainHouseCondition(retained,old,now+CONTROL_CONFIRMATION_MAX_MS)!;vi.setSystemTime(now+CONTROL_CONFIRMATION_MAX_MS);assertTone(render(retained),'CRITICAL',styles.ringWatch);
  vi.setSystemTime(now+CONTROL_CONFIRMATION_MAX_MS+1);const expired=render(retainHouseCondition(retained,old,Date.now()));
  expect(expired).toContain(styles.ringUnknown);expect(expired).toContain('Control score unavailable');expect(expired).not.toContain('Physical bed truth: CLEAR');
 });
 it('honors newer authoritative warning, incomplete and complete-clear changes',()=>{
  const before=snapshot(failed),next=snapshot(watch);next.condition.asOf=new Date(now+2000).toISOString();vi.setSystemTime(now+2000);
  assertTone(render(retainHouseCondition(before,next,Date.now())),'WATCH',styles.ringClear);
  next.condition.data!.controls=clear;assertTone(render(retainHouseCondition(before,next,Date.now())),'INCOMPLETE',styles.ringClear);
  Object.assign(next.condition.data!,{condition:'STABLE',tone:'CLEAR',dataHealth:'COMPLETE'});
  expect(render(retainHouseCondition(before,next,Date.now()))).toContain(styles.ringClear);
 });
 it('renders the same warning in Front Desk through the existing shared presenter',()=>{
  const s=snapshot(failed),html=renderToStaticMarkup(<FrontDeskGuestExperience snapshot={s}/>);
  assertTone(html,'CRITICAL',styles.ringWatch);expect(html).toContain('House health unconfirmed');
 });
 it.each(positions)('%s retains its existing condition permission boundary',role=>{
  auth.profile={...auth.profile,permissions:rolePermissions[role]};const html=render(snapshot(failed));
  if(staffOverviewAccess(auth.profile).condition)assertTone(html,'CRITICAL',styles.ringWatch);else expect(html).not.toContain('data-control-instrument');
  expect(html).not.toContain('MX$');
 });
 it.each(['restricted','property','permission'] as const)('does not disclose warnings after %s revocation',reason=>{
  const s=snapshot(failed);
  if(reason==='restricted')s.condition.state='RESTRICTED';
  if(reason==='property')auth.profile={...auth.profile,properties:['other']};
  if(reason==='permission')auth.profile={...auth.profile,permissions:[]};
  const html=render(s);expect(html).not.toContain('data-control-instrument');expect(html).not.toContain('Physical bed truth');
 });
});

describe.each(['house','staff'] as const)('%s warning continuity through the existing shared reader',surface=>{
 let view:ReactTestRenderer|undefined;
 const body=(s:HouseConditionSnapshot)=>({...overviewOperationalFixture({date:'2026-11-03',asOf:at}),calendarDate:'2026-11-03',...s});
 function Probe(){const d=useOperationalOverview(surface).source.value;return <HouseConditionCard condition={d?.condition} priorities={d?.priorities} showUnconfirmedInstrument/>}
 const mount=async()=>act(async()=>{view=create(<Probe/>)});
 const update=async()=>act(async()=>view!.update(<Probe/>));
 const text=()=>JSON.stringify(view!.toJSON());
 beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{addEventListener:vi.fn(),removeEventListener:vi.fn()});auth.body=body(snapshot(failed))});
 afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals()});
 it('keeps the warning and waveform through a weak refresh and tab-style rerender without extending expiry',async()=>{
  await mount();expect(text()).toContain(styles.ringWatch);
  const wave=view!.root.findByProps({'data-control-wave':true});
  auth.body=body(snapshot());auth.body.condition={...auth.body.condition,state:'UNAVAILABLE',asOf:null,data:null};
  await update();expect(text()).toContain(styles.ringWatch);expect(text()).toContain('LAST CONFIRMED');expect(view!.root.findByProps({'data-control-wave':true})).toBe(wave);
  await update();expect(text()).toContain(styles.ringWatch);expect(view!.root.findByProps({'data-control-wave':true})).toBe(wave);expect(text()).toContain(at);
  await act(async()=>{await vi.advanceTimersByTimeAsync(CONTROL_CONFIRMATION_MAX_MS+1)});
  expect(text()).toContain(styles.ringUnknown);expect(text()).not.toContain('control state CRITICAL');
 });
 it('accepts newer authoritative clear/incomplete changes and isolates a new account',async()=>{
  await mount();auth.body=body(snapshot(watch));auth.body.condition.asOf=new Date(now+1000).toISOString();vi.setSystemTime(now+1000);
  await update();expect(text()).toContain(styles.ringClear);expect(text()).toContain('92 percent');
  auth.body=body(snapshot());auth.body.condition.asOf=new Date(now+2000).toISOString();vi.setSystemTime(now+2000);
  await update();expect(text()).toContain(styles.ringClear);expect(text()).toContain('100 percent as of');
  auth.body=body(snapshot(failed));auth.body.condition.asOf=new Date(now+2000).toISOString();await update();expect(text()).toContain(styles.ringWatch);
  auth.id='synthetic-new-account';auth.body.condition={...auth.body.condition,state:'UNAVAILABLE',asOf:null,data:null};await update();
  expect(text()).toContain(styles.ringUnknown);expect(text()).not.toContain('Physical bed truth');
 });
});
