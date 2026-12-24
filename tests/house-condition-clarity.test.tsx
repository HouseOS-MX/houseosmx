import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,it,expect,vi,afterEach} from 'vitest';
import {HouseConditionCard} from '@/components/HouseConditionCard';
import {OperationalAttention} from '@/components/OverviewOperationalSurface';
import {presentHouseControls} from '@/components/house-condition-presentation';
import {measureHouseControl,type HouseControlInput} from '@/domain/house-control';
import {CanonicalBirthdayCoverage} from '@/components/CanonicalBirthdayCoverage';
import {DobCoverageRate} from '@/components/BirthdayCoverageBridge';
import type {StaffDobCoverage} from '@/domain/staff-overview';
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-overview-reader',role:'Reception',active:true},verification:'AUTHENTICATED',profile:{permissions:'ALL',properties:['8335835769864192']}})}));
vi.mock('next/navigation',()=>({usePathname:()=>'/operations/overview'}));
vi.mock('next/link',()=>({default:({children,prefetch,...p}:React.ComponentProps<'a'>&{prefetch?:boolean})=><a {...p}>{children}</a>}));
const clear:HouseControlInput={pmsStatus:'LIVE',exceptions:{active:0,critical:0},maintenance:{active:0,critical:0},blockedBeds:0,event:{recorded:0,required:15,atRisk:0,blockers:0},turnover:{total:0,atRisk:0,inspectionDue:0}};
const mixed:HouseControlInput={...clear,blockedBeds:3,unconfirmedBeds:4,maintenance:{active:1,critical:0},turnover:{total:26,atRisk:19,inspectionDue:0}};
const card=(controls:HouseControlInput=mixed,asOf=new Date().toISOString(),state:'CURRENT'|'LAST_CONFIRMED'|'UNAVAILABLE'='CURRENT')=>renderToStaticMarkup(<HouseConditionCard condition={{state,asOf,source:'Synthetic saved evidence',data:{condition:'INCOMPLETE',dataHealth:'INCOMPLETE',reason:'Coverage incomplete',controls,tone:'INCOMPLETE'}}} showUnconfirmedInstrument/>);
afterEach(()=>vi.useRealTimers());
describe('House Condition meanings preserve recorded warnings and evidence uncertainty',()=>{
 it.each([1,7,51])('keeps %s retired commissioning units in Details without a current alert or score deduction',count=>{
  const input={...clear,commissioningHistoryBeds:count,maintenance:{active:1,critical:0},turnover:{total:8,atRisk:0,inspectionDue:0}},before=structuredClone(input),html=card(input),at=html.indexOf('data-house-condition-details'),closed=html.slice(0,at),details=html.slice(at);
  expect(closed).toContain('1 urgent repair');expect(closed).toContain('90 percent');expect(closed).not.toContain(`${count} beds`);expect(closed).not.toContain('Commissioning history');expect(details).toContain(`${count} units with retired commissioning flags`);expect(details).toContain('Excluded from today');expect(details).toContain('does not verify a bed');expect(details).toContain('Guest Care');expect(input).toEqual(before);
  expect(presentHouseControls(input).reasons).toEqual(presentHouseControls({...input,commissioningHistoryBeds:undefined}).reasons);
  const attention=renderToStaticMarkup(<OperationalAttention data={{condition:{data:{controls:input}},priorities:{data:null},context:{data:null}} as any}/>);expect(attention).not.toContain('units with unconfirmed readiness');expect(attention).toContain('urgent or critical maintenance');
 });
 it.each([{unconfirmedBeds:2},{pmsStatus:'FAILED' as const},{maintenance:{active:1,critical:1}},{exceptions:{active:1,critical:1}},{event:{recorded:15,required:15,atRisk:0,blockers:1}},{turnover:{total:3,atRisk:2,inspectionDue:0}},{turnover:{total:3,atRisk:0,inspectionDue:1}}])('preserves each real current control deduction with historical flags: %j',patch=>{
  const current={...clear,...patch},withHistory={...current,commissioningHistoryBeds:51};expect(measureHouseControl(withHistory)).toEqual(measureHouseControl(current));expect(presentHouseControls(withHistory).reasons).toEqual(presentHouseControls(current).reasons);expect(measureHouseControl(withHistory).score).toBeLessThan(100);
 });
 it('keeps compact counts above the ring and the complete explanations inside Details',()=>{
  const html=card(),at=html.indexOf('data-house-condition-details'),closed=html.slice(0,at),details=html.slice(at);
  for(const value of ['NEEDS ATTENTION','1 urgent repair','UNCONFIRMED','19/26 turnovers','4 beds','source coverage'])expect(closed).toContain(value);
  expect(closed).not.toContain('3 bed blocks');expect(closed).not.toContain('BLOCKED');
  for(const value of ['House health unconfirmed','3 recorded bed assignment blocks','readiness requires confirmation','Operational controls only']){expect(closed).not.toContain(value);expect(details).toContain(value)}
  expect(closed).toContain('60 percent');expect(details).toContain('3/5 points = 60%');
 });
 it('omits only the compact bed-hold alert while preserving other blocks, detailed holds and scoring',()=>{
  const input={...mixed,event:{recorded:15,required:15,atRisk:0,blockers:1}},before=structuredClone(input),html=card(input),at=html.indexOf('data-house-condition-details'),closed=html.slice(0,at),details=html.slice(at);
  expect(closed).not.toContain('3 bed blocks');expect(closed).toContain('BLOCKED');expect(closed).toContain('1 event block');expect(closed).toContain('1 urgent repair');
  expect(details).toContain('3 recorded bed assignment blocks');expect(details).toContain('House health unconfirmed');expect(html).toContain(`House controls ${measureHouseControl(input).score} percent`);expect(input).toEqual(before);
 });
 it('shows a mixed case without turning missing completion evidence into a proven staff failure',()=>{
  const html=card();expect(html).toContain('BLOCKED');expect(html).toContain('3 recorded bed assignment blocks');expect(html).toContain('NEEDS ATTENTION');expect(html).toContain('1 urgent maintenance issue open');expect(html).toContain('UNCONFIRMED');expect(html).toContain('19/26 turnover items at risk / blocked');expect(html).toContain('does not prove work was not done');expect(html).toContain('60 percent');expect(html).toContain('3/5 points = 60%');expect(html).toContain('Revenue is not included');
 });
 it('never labels the ambiguous turnover aggregate as a known physical block',()=>{
  const model=presentHouseControls({...clear,turnover:{total:3,atRisk:2,inspectionDue:0}});
  expect(model.checks.find(c=>c.id==='turnover-readiness')).toMatchObject({meaning:'UNCONFIRMED',level:'FAILED',points:0});expect(model.reasons.some(r=>r.meaning==='BLOCKED')).toBe(false);expect(model.score).toBe(measureHouseControl({...clear,turnover:{total:3,atRisk:2,inspectionDue:0}}).score);
 });
 it.each(['exceptions','maintenance','event'] as const)('preserves the critical %s score without inferring a physical block from severity alone',kind=>{
  const input={...clear,...(kind==='event'?{event:{recorded:15,required:15,atRisk:0,blockers:1}}:{[kind]:{active:1,critical:1}})};
  const model=presentHouseControls(input);expect(model.reasons.some(r=>r.meaning==='BLOCKED')).toBe(kind==='event');expect(model.checks.some(c=>c.level==='FAILED'&&c.points===0)).toBe(true);expect(model.score).toBe(measureHouseControl(input).score);
 });
 it('separates absent PMS, incomplete event checks and bed readiness from recorded blocks',()=>{
  const model=presentHouseControls({...clear,pmsStatus:'FAILED',unconfirmedBeds:2,event:{recorded:3,required:15,atRisk:0,blockers:0}});expect(model.reasons.every(r=>r.meaning==='UNCONFIRMED')).toBe(true);expect(model.checks.find(c=>c.id==='pms')?.label).toBe('PMS data availability');
 });
 it('qualifies last-confirmed reasons and preserves the original expiry',()=>{
  vi.useFakeTimers();vi.setSystemTime('2026-11-17T21:00:00Z');const at=new Date().toISOString();expect(card(mixed,at,'LAST_CONFIRMED')).toContain('Last-confirmed evidence');vi.advanceTimersByTime(15*60_000+1);const html=card(mixed,at);expect(html).not.toContain('3 recorded bed assignment blocks');expect(html).toContain('Control score unavailable');expect(html).toContain('House controls --.');
 });
 it('does not expose unestablished supplied blocks as current facts',()=>{const html=card(mixed,new Date().toISOString(),'UNAVAILABLE');expect(html).not.toContain('3 recorded bed assignment blocks');expect(html).toContain('Current control evidence unavailable')});
});
describe('DOB rate uses the displayed count population and unrounded thresholds',()=>{
 it.each([[60,81,'74.1%','LOW'],[89999,100000,'90.0%','LOW'],[90,100,'90.0%','ATTENTION'],[95,100,'95.0%','ATTENTION'],[95001,100000,'95.0%','GOOD'],[100,100,'100.0%','GOOD']] as const)('%s/%s displays %s in %s band',(known,expected,text,band)=>{
  const html=renderToStaticMarkup(<DobCoverageRate known={known} expected={expected} available/>);expect(html).toContain(text);expect(html).toContain(`data-dob-coverage-band="${band}"`);
 });
 it.each([[0,0,true],[0,10,false],[NaN,10,true],[11,10,true],[-1,10,true]] as const)('keeps unknown/invalid %s/%s unavailable',(known,expected,available)=>{const html=renderToStaticMarkup(<DobCoverageRate {...{known,expected,available}}/>);expect(html).toContain('Rate unavailable');expect(html).toContain('UNAVAILABLE');expect(html).not.toContain('%')});
 it.each([true,false])('keeps count, exact rate and accessible status together in concise=%s',concise=>{
  const coverage={dobCoverageStatus:'AVAILABLE',expectedGuests:81,dobKnown:60,dobUnknown:21,coveragePct:99,populationComplete:true} as StaffDobCoverage;
  const html=renderToStaticMarkup(<CanonicalBirthdayCoverage coverage={coverage} concise={concise}/>),text=html.replace(/<[^>]*>/g,'');expect(text).toContain('60/81 DOBs');expect(text).toContain('74.1%');expect(text).toContain('Below 90%');expect(text).not.toContain('99%');
 });
});
