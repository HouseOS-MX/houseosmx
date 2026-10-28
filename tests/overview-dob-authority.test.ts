import {describe,expect,it} from 'vitest';
import {currentOverviewGuestFacts} from '@/domain/overview-guest-date';
import {overviewOperationalFixture} from './helpers/overview-operational-fixture';
import {operatingDateFor} from '@/domain/operating-day';
import {birthdayCalendarDate} from '@/domain/birthday-activation';
import type {StaffDobCoverage} from '@/domain/staff-overview';

const instant=Date.parse('2026-10-28T21:07:29Z'),date='2026-10-28';
function source(birthdayAge=0,populationAge=0){
 const v=overviewOperationalFixture({date,asOf:new Date(instant).toISOString()});v.calendarDate=date;
 v.context.data={...v.context.data!,birthdayDate:date,birthdays:1,birthdaysTomorrow:2,laterBirthdays:3,birthdayActive:true,birthdayEvidence:{state:'INCOMPLETE',asOf:new Date(instant-birthdayAge).toISOString(),detail:'Partial confirmed positives; incomplete profiles'},dobCoverage:{expectedGuests:87,dobKnown:69,dobUnknown:18,dobCoverageStatus:'AVAILABLE',coveragePct:69/87*100,populationComplete:false,populationAsOf:new Date(instant-populationAge).toISOString(),dobEvidenceAsOf:'2026-10-28T20:48:24Z'}};
 v.tomorrow={state:'CURRENT',asOf:v.asOf,source:'Synthetic Calendar',data:{date:'2026-10-29',birthdayDate:'2026-10-29',items:[],birthdays:2}};
 return v;
}

it('retains authoritative current DOB coverage when only birthday confirmation has expired',()=>{
 const now=Date.parse('2026-10-28T21:07:29Z');
 const v=overviewOperationalFixture({date:'2026-10-28',asOf:new Date(now).toISOString()});
 v.calendarDate='2026-10-28';
 const coverage={expectedGuests:87,dobKnown:69,dobUnknown:18,dobCoverageStatus:'AVAILABLE' as const,coveragePct:69/87*100,populationComplete:false,populationAsOf:new Date(now).toISOString(),dobEvidenceAsOf:'2026-10-28T20:48:24Z'};
 v.context.data={...v.context.data!,birthdayDate:'2026-10-28',birthdays:1,birthdayActive:true,dobCoverage:coverage,birthdayEvidence:{state:'INCOMPLETE',asOf:'2026-10-28T20:48:24Z',detail:'Confirmed birthday list; incomplete profiles'}};
 const result=currentOverviewGuestFacts(v,'2026-10-28',now);
 expect(result.context.data?.birthdays).toBeNull();
 expect(result.context.data?.birthdayActive).toBe(false);
 expect(result.context.data?.dobCoverage).toEqual(coverage);
});

describe('independent birthday and current-population authority',()=>{
 it('keeps a confirmed birthday and candle when only population has expired',()=>{const result=currentOverviewGuestFacts(source(0,600001),date,instant);expect(result.context.data).toMatchObject({birthdays:1,birthdaysTomorrow:2,birthdayActive:true});expect(result.context.data?.dobCoverage).toBeUndefined();expect(result.tomorrow?.data?.birthdays).toBe(2);expect(result.context.state).toBe('INCOMPLETE')});
 it('preserves both current authorities and original source identity',()=>{const v=source();expect(currentOverviewGuestFacts(v,date,instant)).toBe(v)});
 it('expires both authorities without manufacturing birthday or coverage zeros',()=>{const result=currentOverviewGuestFacts(source(600001,600001),date,instant);expect(result.context.data).toMatchObject({birthdays:null,birthdaysTomorrow:null,laterBirthdays:null,birthdayActive:false});expect(result.context.data?.dobCoverage).toBeUndefined();expect(result.tomorrow?.data?.birthdays).toBeNull()});
 it.each([600000,600001])('applies the independent birthday ten-minute boundary at %ims',age=>{const result=currentOverviewGuestFacts(source(age,0),date,instant);expect(result.context.data?.birthdays).toBe(age===600000?1:null);expect(result.context.data?.dobCoverage?.dobKnown).toBe(69)});
 it.each([600000,600001])('applies the independent population ten-minute boundary at %ims',age=>{const result=currentOverviewGuestFacts(source(0,age),date,instant);expect(result.context.data?.birthdays).toBe(1);expect(result.context.data?.dobCoverage?.dobKnown).toBe(age===600000?69:undefined)});
 it('preserves incomplete-profile coverage and partial positive birthday evidence',()=>{const result=currentOverviewGuestFacts(source(),date,instant);expect(result.context.data?.dobCoverage).toMatchObject({dobKnown:69,expectedGuests:87,dobUnknown:18,populationComplete:false});expect(result.context.data?.birthdayEvidence?.state).toBe('INCOMPLETE')});
 it('never manufactures a birthday zero from incomplete birthday evidence',()=>{const v=source();v.context.data!.birthdays=null;v.context.data!.birthdayActive=false;v.context.data!.birthdayEvidence!.state='UNAVAILABLE';const result=currentOverviewGuestFacts(v,date,instant);expect(result.context.data?.birthdays).toBeNull();expect(result.context.data?.dobCoverage?.dobKnown).toBe(69)});
 it('preserves an authoritative population with genuinely zero missing DOBs',()=>{const v=source();Object.assign(v.context.data!.dobCoverage!,{dobKnown:87,dobUnknown:0,coveragePct:100,populationComplete:true});expect(currentOverviewGuestFacts(v,date,instant).context.data?.dobCoverage).toMatchObject({expectedGuests:87,dobKnown:87,dobUnknown:0,coveragePct:100})});
 it('preserves a canonical empty population without inventing guests or gaps',()=>{const v=source();Object.assign(v.context.data!.dobCoverage!,{expectedGuests:0,dobKnown:0,dobUnknown:0,coveragePct:0,populationComplete:true});expect(currentOverviewGuestFacts(v,date,instant).context.data?.dobCoverage).toMatchObject({expectedGuests:0,dobKnown:0,dobUnknown:0})});
 const invalid:Array<[string,(c:StaffDobCoverage)=>void]>=[
  ['unavailable',c=>{c.dobCoverageStatus='UNAVAILABLE'}],['partial population',c=>{c.dobCoverageStatus='PARTIAL'}],
  ['missing count',c=>{c.dobUnknown=null}],['incorrect arithmetic',c=>{c.dobUnknown=17}],['negative count',c=>{c.dobKnown=-1}],['fractional count',c=>{c.expectedGuests=87.5}],['nonfinite count',c=>{c.dobKnown=NaN}],
  ['incorrect percent',c=>{c.coveragePct=99}],['nonfinite percent',c=>{c.coveragePct=Infinity}],['missing percent',c=>{c.coveragePct=null}],
  ['missing confirmation',c=>{c.populationAsOf=null}],['invalid confirmation',c=>{c.populationAsOf='invalid'}],['future confirmation',c=>{c.populationAsOf=new Date(instant+1).toISOString()}]
 ];
 it.each(invalid)('rejects %s population while preserving the valid birthday',(_label,change)=>{const v=source();change(v.context.data!.dobCoverage!);const result=currentOverviewGuestFacts(v,date,instant);expect(result.context.data?.dobCoverage).toBeUndefined();expect(result.context.data?.birthdays).toBe(1);expect(v.context.data!.dobCoverage).toBeDefined()});
 it.each(['property','calendar','scope','missing-scope','restricted'] as const)('denies %s population scope',kind=>{const v=source();if(kind==='property')v.propertyId='OTHER';if(kind==='calendar')v.calendarDate='2026-10-27';if(kind==='scope')v.context.data!.birthdayDate='2026-10-27';if(kind==='missing-scope'){delete v.calendarDate;delete v.context.data!.birthdayDate}if(kind==='restricted')v.context.data!.birthdayEvidence!.state='RESTRICTED';expect(currentOverviewGuestFacts(v,date,instant).context.data?.dobCoverage).toBeUndefined()});
 it('retains authorized failed-refresh coverage only within its own lifetime',()=>{const v=source();v.context.state='LAST_CONFIRMED';v.context.data!.birthdayEvidence!.state='LAST_CONFIRMED';expect(currentOverviewGuestFacts(v,date,instant+600000).context.data?.dobCoverage?.dobKnown).toBe(69);const expired=currentOverviewGuestFacts(v,date,instant+600001);expect(expired.context.data?.dobCoverage).toBeUndefined();expect(expired.context.data?.birthdays).toBeNull()});
 it('a delayed older response cannot revive expired population under a newer birthday',()=>{const v=source(0,600001);expect(currentOverviewGuestFacts(v,date,instant).context.data?.dobCoverage).toBeUndefined();expect(currentOverviewGuestFacts(v,date,instant+60000).context.data?.dobCoverage).toBeUndefined()});
 it('calendar rollover rejects old facts while the operating date waits for 07:00',()=>{const v=source();v.calendarDate='2026-10-27';v.operatingDate='2026-10-27';v.context.data!.birthdayDate='2026-10-27';v.context.data!.birthdayEvidence!.asOf='2026-10-28T05:59:00Z';v.context.data!.dobCoverage!.populationAsOf='2026-10-28T05:59:00Z';const now=Date.parse('2026-10-28T06:01:00Z'),calendar=birthdayCalendarDate(new Date(now).toISOString()),result=currentOverviewGuestFacts(v,calendar,now);expect(calendar).toBe(date);expect(result.operatingDate).toBe('2026-10-27');expect(operatingDateFor(new Date(now))).toBe('2026-10-27');expect(operatingDateFor(new Date('2026-10-28T13:00:00Z'))).toBe(date);expect(result.context.data?.birthdays).toBeNull();expect(result.context.data?.dobCoverage).toBeUndefined()});
});
