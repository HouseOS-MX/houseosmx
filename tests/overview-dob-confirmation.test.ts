import {describe,it,expect} from 'vitest';
import {overviewOperationalFixture} from './helpers/overview-operational-fixture';
import {withConfirmedOverviewDob,type OverviewDobConfirmation} from '@/domain/overview-dob-confirmation';
import {currentOverviewGuestFacts} from '@/domain/overview-guest-date';
import type {CurrentDobCoverage} from '@/server/cloudbeds-dob-population';
const date='2026-11-26',now=Date.parse(date+'T18:00:00Z'),identity='synthetic-actor-and-effective-property-scope';
const coverage=(expectedGuests=103,at='17:58:00'):CurrentDobCoverage=>({expectedGuests,populationAvailable:true,populationComplete:true,profileRecords:expectedGuests,profileMissing:0,dobKnown:86,dobUnknown:expectedGuests-86,dobIdentifiedMissing:expectedGuests-86,dobUnresolved:0,dobCoverageStatus:'AVAILABLE',coveragePct:86/expectedGuests*100,birthdayAlertsComplete:false,sourceStatus:'PARTIAL',populationAsOf:date+'T'+at+'Z',dobEvidenceAsOf:date+'T'+at+'Z',dobAttemptAsOf:date+'T'+at+'Z',sourceObservedPopulation:expectedGuests,reconciliation:'CURRENT_PMS_MEMBERSHIP_WITH_RETAINED_DOB_EVIDENCE'});
const source=()=>{const value=overviewOperationalFixture({date,asOf:date+'T17:58:00Z'});value.calendarDate=date;value.context={...value.context,state:'INCOMPLETE',data:{...value.context.data!,birthdayDate:date,dobCoverage:coverage()}};return value;};
const confirmation=():OverviewDobConfirmation=>({identity,propertyId:'8335835769864192',date,coverage:coverage(102,'17:59:00')});
describe('accepted DOB detail and canonical Overview stay coherent',()=>{
 it('uses only the newer accepted aggregate while preserving every other section, qualification and original clock',()=>{
  const before=source(),raw=JSON.stringify(before),incoming=confirmation();const result=withConfirmedOverviewDob(before,incoming,identity,date,now)!;
  expect(result.context.data!.dobCoverage).toEqual(incoming.coverage);expect(result.context.data!.dobCoverage!.expectedGuests).toBe(102);expect(result.context.data!.dobCoverage!.dobKnown).toBe(86);
  expect(result.context.state).toBe('INCOMPLETE');expect(result.context.asOf).toBe(before.context.asOf);expect(result.asOf).toBe(before.asOf);
  for(const key of Object.keys(before).filter(key=>key!=='context') as Array<keyof typeof before>)expect(result[key]).toBe(before[key]);
  expect(JSON.stringify(before)).toBe(raw);
 });
 it.each(['actor','property','date','unknown-status','counts','future','expired','missing-clock'] as const)('keeps %s confirmation out of the existing projection',kind=>{
  const before=source(),incoming=confirmation();
  if(kind==='actor')incoming.identity='other-account';if(kind==='property')incoming.propertyId='foreign';if(kind==='date')incoming.date='2026-11-25';
  if(kind==='unknown-status')incoming.coverage.sourceStatus='unknown' as never;if(kind==='counts')incoming.coverage.dobUnknown=99;
  if(kind==='future')incoming.coverage.populationAsOf=date+'T18:00:01Z';if(kind==='expired')incoming.coverage.populationAsOf=date+'T17:49:59Z';if(kind==='missing-clock')incoming.coverage.populationAsOf=null;
  expect(withConfirmedOverviewDob(before,incoming,identity,date,now)).toBe(before);
 });
 it('lets either newer canonical source clock supersede a detail confirmation',()=>{
  for(const clock of ['populationAsOf','dobEvidenceAsOf'] as const){const before=source();before.context.data!.dobCoverage![clock]=date+'T18:00:00Z';expect(withConfirmedOverviewDob(before,confirmation(),identity,date,now)).toBe(before);}
 });
 it('does not create a context, cross a restricted view or carry data to another calendar date',()=>{
  const restricted=source();restricted.context.state='RESTRICTED';expect(withConfirmedOverviewDob(restricted,confirmation(),identity,date,now)).toBe(restricted);
  const absent=source();absent.context.data=null;expect(withConfirmedOverviewDob(absent,confirmation(),identity,date,now)).toBe(absent);expect(withConfirmedOverviewDob(null,confirmation(),identity,date,now)).toBeNull();
  expect(withConfirmedOverviewDob(source(),confirmation(),identity,'2026-11-27',now)?.context.data?.dobCoverage?.expectedGuests).toBe(103);
 });
 it('expires the accepted denominator under the same original ten-minute policy, never to a false zero',()=>{
  const before=source(),at=Date.parse(confirmation().coverage.populationAsOf!)+600001;
  const result=currentOverviewGuestFacts(withConfirmedOverviewDob(before,confirmation(),identity,date,at)!,date,at);
  expect(result.context.data!.dobCoverage).toBeUndefined();expect(result.context.state).not.toBe('CURRENT');
 });
});
