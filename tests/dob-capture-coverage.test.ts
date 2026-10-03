import {describe,expect,it} from 'vitest';
import {projectCurrentDobCoverage} from '@/server/cloudbeds-dob-coverage';
import {evaluateDobThreeS} from '@/server/dob-three-s';
import {calculateGuestDataCoverage,buildGuestDataCompletenessRequirement} from '@/server/guest-data-completeness-control';
import {dobGuest,dobSnapshot,dobToday,at} from './fixtures/dob-population';

const rows=()=>Array.from({length:85},(_,i)=>dobGuest(String(i),i<83?'1990-01-01':null,{checkIn:'2026-10-01'}));
describe('Authoritative PMS DOB capture coverage',()=>{
 it('reports 83/94 while retaining two named gaps and nine unresolved positions',()=>{
  const guests=rows(),snapshot=dobSnapshot(guests,{expected:140,complete:false}),projection=projectCurrentDobCoverage(dobToday(guests,9),snapshot);
  expect(projection.coverage).toMatchObject({expectedGuests:94,dobKnown:83,dobUnknown:11,dobIdentifiedMissing:2,dobUnresolved:9,profileRecords:85,profileMissing:9,populationComplete:false,dobCoverageStatus:'AVAILABLE',birthdayAlertsComplete:false});
  expect(projection.coverage.coveragePct).toBeCloseTo(83/94*100);
  expect(projection.missingGuests.map(g=>g.guestID)).toEqual(['83','84']);
  const audit=evaluateDobThreeS(snapshot,at,projection);
  expect(audit).toMatchObject({eligibleGuests:94,present:83,missing:2,unknown:9,sourceComplete:false,freshness:'INCOMPLETE'});expect(audit.coverage).toBeCloseTo(83/94);
 });
 it('reports zero capture with an authoritative population and no identified profiles',()=>{
  const projection=projectCurrentDobCoverage(dobToday([],4),null);
  expect(projection.coverage).toMatchObject({expectedGuests:4,dobKnown:0,dobUnknown:4,dobUnresolved:4,coveragePct:0,dobCoverageStatus:'AVAILABLE',populationComplete:false});expect(projection.missingGuests).toEqual([]);
 });
 it('never turns absent or estimated PMS population into a numeric percentage',()=>{
  const guests=rows(),snapshot=dobSnapshot(guests),today=dobToday(guests,9);today.inHouse[0].guestCountEstimated=true;
  for(const population of [null,today])expect(projectCurrentDobCoverage(population,snapshot).coverage).toMatchObject({coveragePct:null,dobUnknown:null});
 });
 it('rejects internally inconsistent PMS totals instead of using the profile count as denominator',()=>{
  const guests=rows(),today=dobToday(guests,9);today.counts.inHouseGuests=93;
  expect(projectCurrentDobCoverage(today,dobSnapshot(guests)).coverage).toMatchObject({expectedGuests:93,coveragePct:null,dobUnknown:null,dobCoverageStatus:'PARTIAL'});
 });
 it('retains confirmed current DOBs across failed refreshes without claiming identity completeness',()=>{
  const guests=rows(),snapshot=dobSnapshot(guests,{status:'FAILED',complete:false});snapshot.roster.attemptStatus='FAILED';
  const projection=projectCurrentDobCoverage(dobToday(guests,9),snapshot,guests.slice(0,10).map(g=>({...g,birthDate:null})));
  expect(projection.coverage).toMatchObject({dobKnown:83,dobUnknown:11,sourceStatus:'UNAVAILABLE',dobCoverageStatus:'AVAILABLE',populationComplete:false});
 });
 it('removes checked-out positives and excludes future arrivals while positions remain unresolved',()=>{
  const guests=rows(),snapshot=dobSnapshot([...guests,dobGuest('future',undefined,{checkIn:'2026-10-04'})]);
  const projection=projectCurrentDobCoverage(dobToday(guests.slice(1),9),snapshot,[{...guests[0],status:'checked_out'},dobGuest('future',undefined,{checkIn:'2026-10-04'})]);
  expect(projection.coverage).toMatchObject({expectedGuests:93,dobKnown:82,dobUnknown:11});expect(projection.guests.some(g=>g.guestID==='0'||g.guestID==='future')).toBe(false);
 });
 it('updates partial capture arithmetic on a checkout and check-ins with and without DOB',()=>{
  const guests=rows(),snapshot=dobSnapshot(guests,{complete:false}),after=guests.slice(0,84);
  expect(projectCurrentDobCoverage(dobToday(after,9),snapshot).coverage).toMatchObject({expectedGuests:93,dobKnown:83,dobUnknown:10});
  const captured=dobGuest('new-captured'),uncaptured=dobGuest('new-uncaptured',null);
  expect(projectCurrentDobCoverage(dobToday([...after,captured],9),snapshot,[captured]).coverage).toMatchObject({expectedGuests:94,dobKnown:84,dobUnknown:10});
  expect(projectCurrentDobCoverage(dobToday([...after,uncaptured],9),snapshot,[uncaptured]).coverage).toMatchObject({expectedGuests:94,dobKnown:83,dobUnknown:11});
  expect(projectCurrentDobCoverage(dobToday(after,10),snapshot).coverage).toMatchObject({expectedGuests:94,dobKnown:83,dobUnknown:11});
 });
 it('deduplicates repeated evidence without counting the same DOB twice',()=>{
  const guests=rows(),snapshot=dobSnapshot([...guests,...guests],{complete:false});
  expect(projectCurrentDobCoverage(dobToday(guests,9),snapshot,guests).coverage).toMatchObject({expectedGuests:94,dobKnown:83,dobUnknown:11,profileRecords:85});
 });
 it('does not mark an existing capture control verified merely because partial coverage is now displayed',()=>{
  const guests=rows(),project=(profiles:typeof guests)=>projectCurrentDobCoverage(dobToday(profiles,9),dobSnapshot(profiles,{complete:false}));
  const coverage=(projection:ReturnType<typeof project>)=>calculateGuestDataCoverage({guests:projection.guests,expectedGuests:94,nationalities:{countries:[],representedGuests:94,totalGuests:94,unknownGuests:0},dobCoverage:projection.coverage});
  const existing=buildGuestDataCompletenessRequirement('2026-10-03',coverage(project(guests)))!;
  const captured=coverage(project(guests.map(g=>({...g,birthDate:'1990-01-01'}))));
  expect(captured).toMatchObject({dobKnown:85,dobUnknown:9,dobCoverageStatus:'AVAILABLE',populationComplete:false});
  expect(buildGuestDataCompletenessRequirement('2026-10-03',captured,existing)).toMatchObject({id:existing.id,status:'WAITING_DEPENDENCY'});
  expect(buildGuestDataCompletenessRequirement('2026-10-03',captured)).toBeNull();
 });
});
