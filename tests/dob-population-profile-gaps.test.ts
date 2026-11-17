import type {GuestSignal} from '@/server/cloudbeds-guest-intelligence';
import {describe,expect,it} from 'vitest';
import {projectCurrentDobCoverage} from '@/server/cloudbeds-dob-coverage';
import {frontDeskDobCoverage} from '@/domain/front-desk-dob-coverage';
import {dobGapSummary} from '@/domain/dob-unresolved-positions';
import {calculateGuestDataCoverage} from '@/server/guest-data-completeness-control';
import {dobGuest,dobSnapshot,dobToday,at,date} from './fixtures/dob-population';

function fixture(){
 const duplicate=dobGuest('repeat'),companion=dobGuest('companion',undefined,{reservationID:'shared'});
 const guests=[duplicate,companion,...Array.from({length:72},(_,i)=>dobGuest(`person-${i}`,i<11?null:'1990-01-01'))];
 const today=dobToday(guests,9);
 today.inHouse.forEach(stay=>Object.assign(stay,{checkIn:date,checkOut:'2026-10-05'}));
 today.inHouse.find(stay=>stay.reservationID==='shared')!.guestCount++;
 today.counts.inHouseGuests++;
 const profiles:GuestSignal[]=[...guests.map(g=>({...g,birthDate:null})),{...duplicate,reservationID:'shared',birthDate:null}];
 // The second booking is the selected segment, just as in the demonstrated fault.
 const snapshot=dobSnapshot(guests,{complete:false});
 return{today,profiles,snapshot};
}

describe('Unique DOB people and missing profile positions',()=>{
 it('reconciles exact duplicate guest IDs and keeps missing profiles distinct from missing DOBs without writes',()=>{
  const f=fixture(),before=JSON.stringify(f),p=projectCurrentDobCoverage(f.today,f.snapshot,f.profiles,at);
  expect(p.coverage).toMatchObject({reservationGuestPositions:84,duplicateGuestPositions:1,expectedGuests:83,dobKnown:63,dobIdentifiedMissing:11,dobUnresolved:9,dobUnknown:20,populationAsOf:at,dobEvidenceAsOf:at,populationComplete:false});
  expect(p.coverage.coveragePct).toBeCloseTo(63/83*100);
  expect(p.guests).toHaveLength(74);expect(p.missingGuests).toHaveLength(11);
  expect(p.unresolvedReservations).toMatchObject({total:9,attributed:9,unattributed:0,reservations:[{reservationID:'unobserved-current-reservation',unresolvedGuests:9,reason:'MISSING_PROFILES'}]});
  expect(dobGapSummary(p.coverage)).toBe('11 missing DOBs · 9 missing guest profiles');
  expect(JSON.stringify(f)).toBe(before);
  expect(frontDeskDobCoverage({date,guestDataCoverage:{dobCoverage:p.coverage}} as never,date,Date.parse(at)).value).toEqual(p.coverage);
 });
 it('keeps counts stable when reconstructing/reopening and reordering duplicate associations',()=>{
  const f=fixture(),a=projectCurrentDobCoverage(f.today,f.snapshot,f.profiles,at),b=projectCurrentDobCoverage(f.today,f.snapshot,[...f.profiles].reverse(),at);
  expect([a.coverage.expectedGuests,b.coverage.expectedGuests]).toEqual([83,83]);
  expect([a.coverage.dobKnown,b.coverage.dobKnown]).toEqual([63,63]);
  expect([a.coverage.dobUnresolved,b.coverage.dobUnresolved]).toEqual([9,9]);
  expect(projectCurrentDobCoverage(f.today,f.snapshot,f.profiles,at)).toEqual(a);
 });
 it('preserves country/context counts while DOB uses its explicit unique-person denominator',()=>{
  const f=fixture(),p=projectCurrentDobCoverage(f.today,f.snapshot,f.profiles,at);
  const coverage=calculateGuestDataCoverage({guests:p.guests,expectedGuests:p.coverage.expectedGuests,nationalities:{countries:[],representedGuests:80,unknownGuests:4,totalGuests:84},dobCoverage:p.coverage});
  expect(coverage).toMatchObject({expectedGuests:84,countryKnown:80,countryUnknown:4,nationalityKnown:80,nationalityUnknown:4,dobKnown:63,dobIdentifiedMissing:11,dobUnresolved:9,dobCoverage:{expectedGuests:83}});
 });
 it.each(['missing-clock','stale','future','no-id','other-date','not-in-house','estimated','conflicting-count','overfull'] as const)('does not deduplicate unsafe membership evidence: %s',kind=>{
  const f=fixture();let clock:string|null=at;
  if(kind==='missing-clock')clock=null;
  if(kind==='stale')clock='2026-10-03T12:00:00Z';
  if(kind==='future')clock='2999-01-01T00:00:00Z';
  if(kind==='no-id')f.profiles[f.profiles.length-1].guestID=null;
  if(kind==='other-date')f.profiles[f.profiles.length-1].checkOut='2026-10-06';
  if(kind==='not-in-house')f.profiles[f.profiles.length-1].status='checked_out';
  if(kind==='estimated')f.today.inHouse[0].guestCountEstimated=true;
  if(kind==='conflicting-count')f.today.counts.inHouseGuests++;
  if(kind==='overfull')f.profiles.push(dobGuest('extra',null,{reservationID:'shared'}));
  const p=projectCurrentDobCoverage(f.today,f.snapshot,f.profiles,clock);
  expect(p.coverage.duplicateGuestPositions).toBe(0);
 });
 it('never turns same-name guests or multiple booked beds into a duplicate identity',()=>{
  const f=fixture();f.profiles[f.profiles.length-1].guestID='different-id';
  expect(projectCurrentDobCoverage(f.today,f.snapshot,f.profiles,at).coverage.duplicateGuestPositions).toBe(0);
 });
 it('leaves missing, failed and expired population evidence unknown',()=>{
  const f=fixture();expect(projectCurrentDobCoverage(null,f.snapshot,f.profiles,at).coverage.dobUnknown).toBeNull();
  const p=projectCurrentDobCoverage(f.today,f.snapshot,f.profiles,at);
  expect(frontDeskDobCoverage({date,guestDataCoverage:{dobCoverage:p.coverage}} as never,date,Date.parse(at)+600001).phase).toBe('EXPIRED');
  expect(dobGapSummary({dobUnknown:20})).toBe('20 coverage gaps · breakdown unavailable');
  expect(dobGapSummary({dobUnknown:null})).toContain('Unknown');
 });
});
