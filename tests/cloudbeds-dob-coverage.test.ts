import {describe,expect,it} from 'vitest';
import {projectCurrentDobCoverage} from '@/server/cloudbeds-dob-coverage';
import {reconcileDobGuests} from '@/server/cloudbeds-dob-snapshot';
import {calculateGuestDataCoverage,buildGuestDataCompletenessRequirement} from '@/server/guest-data-completeness-control';
import {evaluateDobThreeS,buildDobCaptureRequirement} from '@/server/dob-three-s';
import {chooseDobCoverage} from '@/lib/overview-guest-intelligence-client';
import {dobGuest,dobSnapshot,dobToday,date,at} from './fixtures/dob-population';

describe('One reconciled current DOB population',()=>{
 it('allows exact math only for complete, identifiable current population',()=>{
  const rows=[dobGuest('a'),dobGuest('b',null)],projection=projectCurrentDobCoverage(dobToday(rows),dobSnapshot(rows));
  expect(projection.coverage).toMatchObject({expectedGuests:2,dobKnown:1,dobUnknown:1,dobIdentifiedMissing:1,dobUnresolved:0,coveragePct:50,dobCoverageStatus:'AVAILABLE'});
  expect(projection.missingGuests.map(row=>row.guestID)).toEqual(['b']);
 });
 it('retains confirmed positives on partial omission and never subtracts unresolved slots as missing',()=>{
  const rows=[dobGuest('a'),dobGuest('b')],snapshot=dobSnapshot(rows,{complete:false,observed:1});
  const projection=projectCurrentDobCoverage(dobToday(rows,1),snapshot,[dobGuest('a',null)]);
  expect(projection.coverage).toMatchObject({expectedGuests:3,dobKnown:2,dobIdentifiedMissing:0,dobUnresolved:1,dobUnknown:null,coveragePct:null,dobCoverageStatus:'PARTIAL'});
 });
 it('converges from stale 103 to current 102 across coverage and governed audit consumers',()=>{
  const old=Array.from({length:103},(_,i)=>dobGuest(String(i))),snapshot=dobSnapshot(old,{expected:103,complete:false});
  const current=old.slice(0,102),projection=projectCurrentDobCoverage(dobToday(current),snapshot);
  const coverage=calculateGuestDataCoverage({guests:projection.guests,expectedGuests:102,nationalities:{countries:[],representedGuests:102,unknownGuests:0,totalGuests:102},dobCoverage:projection.coverage});
  const audit=evaluateDobThreeS(snapshot,at,projection);
  expect([projection.coverage.expectedGuests,coverage.expectedGuests,audit.eligibleGuests]).toEqual([102,102,102]);
  expect(coverage).toMatchObject({dobKnown:102,dobUnknown:null,dobCoverageStatus:'PARTIAL'});
 });
 it('excludes departed retained positives without rewriting historical evidence',()=>{
  const retained=[dobGuest('departed'),dobGuest('current')],snapshot=dobSnapshot(retained,{complete:false});
  const original=JSON.stringify(snapshot),projection=projectCurrentDobCoverage(dobToday([retained[1]]),snapshot);
  expect(projection.coverage.dobKnown).toBe(1);expect(projection.guests.map(row=>row.guestID)).toEqual(['current']);expect(JSON.stringify(snapshot)).toBe(original);
 });
 it('adds a missing check-in only from authoritative current membership and explicit absent evidence',()=>{
  const known=dobGuest('known'),arrival=dobGuest('arrival',null);
  const snapshot=dobSnapshot([known,arrival],{complete:false,evidence:{'g:known':'DOB_PRESENT','g:arrival':'DOB_ABSENT_CONFIRMED'}});
  expect(projectCurrentDobCoverage(dobToday([known]),snapshot).missingGuests).toEqual([]);
  const current=projectCurrentDobCoverage(dobToday([known,arrival]),snapshot);
  expect(current.coverage).toMatchObject({dobKnown:1,dobIdentifiedMissing:1,dobUnknown:null,dobUnresolved:0});
  expect(current.missingGuests[0].guestID).toBe('arrival');
 });
 it('leaves a blank newly observed profile unresolved without confirmed absence',()=>{
  const rows=[dobGuest('known'),dobGuest('new',null)];
  const projection=projectCurrentDobCoverage(dobToday(rows),dobSnapshot(rows,{complete:false}));
  expect(projection.coverage).toMatchObject({dobKnown:1,dobIdentifiedMissing:0,dobUnresolved:1});
 });
 it('increases the confirmed numerator for a new current guest with positive DOB evidence',()=>{
  const rows=[dobGuest('known'),dobGuest('new')];
  expect(projectCurrentDobCoverage(dobToday(rows),dobSnapshot(rows,{complete:false})).coverage.dobKnown).toBe(2);
 });
 it('preserves unambiguous same-name same-day extension continuity',()=>{
  const old=dobGuest('old',undefined,{guestName:'Synthetic Extension',checkIn:'2026-10-01',checkOut:date}),next=dobGuest('new',null,{guestName:old.guestName});
  const projection=projectCurrentDobCoverage(dobToday([next]),dobSnapshot([old],{complete:false}),[next]);
  expect(projection.guests).toMatchObject([{guestID:'new',reservationID:'r-new',birthDate:old.birthDate}]);expect(projection.coverage.dobKnown).toBe(1);
 });
 it('does not transfer a same-name DOB across ambiguous extension identities',()=>{
  const old=[dobGuest('old-1',undefined,{guestName:'Same Name',checkOut:date}),dobGuest('old-2',undefined,{guestName:'Same Name',checkOut:date})],next=dobGuest('new',null,{guestName:'Same Name'});
  const projection=projectCurrentDobCoverage(dobToday([next]),dobSnapshot(old,{complete:false}),[next]);
  expect(projection.coverage).toMatchObject({dobKnown:0,dobIdentifiedMissing:0,dobUnresolved:1});
 });
 it('does not create a Front Desk obligation from unresolved source positions',()=>{
  const rows=[dobGuest('known')],snapshot=dobSnapshot(rows,{complete:false}),projection=projectCurrentDobCoverage(dobToday(rows,2),snapshot);
  const coverage=calculateGuestDataCoverage({guests:projection.guests,expectedGuests:3,nationalities:{countries:[],representedGuests:3,unknownGuests:0,totalGuests:3},dobCoverage:projection.coverage});
  expect(buildGuestDataCompletenessRequirement(date,coverage)).toBeNull();
  const requirement=buildDobCaptureRequirement(evaluateDobThreeS(snapshot,at,projection));
  expect(requirement).toMatchObject({status:'WAITING_DEPENDENCY',policy:{exceptionSubjects:[],unknownPopulation:2}});
  expect(requirement.observation).toContain('not Front Desk capture work');
 });
 it('preserves legitimate Front Desk exceptions while source incompleteness remains separate',()=>{
  const rows=[dobGuest('known'),dobGuest('missing',null)],snapshot=dobSnapshot(rows,{complete:false,evidence:{'g:missing':'DOB_ABSENT_CONFIRMED'}}),projection=projectCurrentDobCoverage(dobToday(rows,2),snapshot);
  const coverage=calculateGuestDataCoverage({guests:projection.guests,expectedGuests:4,nationalities:{countries:[],representedGuests:4,unknownGuests:0,totalGuests:4},dobCoverage:projection.coverage});
  const requirement=buildGuestDataCompletenessRequirement(date,coverage);
  expect(requirement).toMatchObject({status:'OPEN',ownerFunction:'Front Desk'});expect(requirement?.observation).toContain('1 identified missing DOB');expect(requirement?.observation).toContain('2 unresolved DOB state');
  expect(requirement?.requiredOutcome).toContain('not a Front Desk capture failure');
 });
 it('rejects older population or evidence pairs rather than fluctuating on refresh races',()=>{
  const rows=Array.from({length:70},(_,i)=>dobGuest(String(i))),population=dobToday(rows);
  const current={dobCoverage:projectCurrentDobCoverage(population,dobSnapshot(rows,{complete:false,stamp:'2026-10-03T13:10:00Z'})).coverage};
  const older={dobCoverage:projectCurrentDobCoverage(population,dobSnapshot(rows.slice(0,33),{complete:false,stamp:at})).coverage};
  expect(chooseDobCoverage(current,older)).toBe(current);
  expect(chooseDobCoverage(current,{dobCoverage:{...current.dobCoverage,populationAsOf:'2026-10-03T12:50:00Z'}})).toBe(current);
  const initial=dobSnapshot(rows.slice(0,42),{complete:false});
  const merged=reconcileDobGuests({prior:rows,current:initial.roster.guests,evidence:initial.roster.evidence!,populationComplete:false,date,horizonEnd:initial.horizonEnd,mode:'ROSTER'});
  expect(projectCurrentDobCoverage(population,{...initial,roster:{...initial.roster,guests:merged}}).coverage.dobKnown).toBe(70);
 });
 it('exposes both source vintages and forbids exact metrics from a partial provider snapshot',()=>{
  const rows=[dobGuest('known')],projection=projectCurrentDobCoverage(dobToday(rows,1,'2026-10-03T13:20:00Z'),dobSnapshot(rows,{complete:false,stamp:at}));
  expect(projection.coverage).toMatchObject({populationAsOf:'2026-10-03T13:20:00Z',dobEvidenceAsOf:at,dobAttemptAsOf:at,reconciliation:'CURRENT_PMS_MEMBERSHIP_WITH_RETAINED_DOB_EVIDENCE',dobUnknown:null,coveragePct:null});
 });
 it('fails closed when current PMS population is unavailable rather than adopting stale snapshot counts',()=>{
  const projection=projectCurrentDobCoverage(null,dobSnapshot([dobGuest('known')],{expected:103}));
  expect(projection.coverage).toMatchObject({populationAvailable:false,dobCoverageStatus:'UNAVAILABLE',dobUnresolved:null,dobUnknown:null,coveragePct:null});
 });
 it('keeps overfull reservation identities unresolved rather than selecting or clamping retained positives',()=>{
  const a=dobGuest('a'),b=dobGuest('b',undefined,{reservationID:a.reservationID});
  const projection=projectCurrentDobCoverage(dobToday([a]),dobSnapshot([a,b],{complete:false}));
  expect(projection.coverage).toMatchObject({dobKnown:0,dobIdentifiedMissing:0,dobUnresolved:1,coveragePct:null});
 });
 it('does not resurrect an authoritative DOB removal from an older general guest response',()=>{
  const blank=dobGuest('corrected',null),snapshot=dobSnapshot([blank],{stamp:'2026-10-03T13:10:00Z'});
  const projection=projectCurrentDobCoverage(dobToday([blank]),snapshot,[dobGuest('corrected')],at);
  expect(projection.coverage).toMatchObject({dobKnown:0,dobIdentifiedMissing:1});
 });
 it('treats failed roster lookup as unavailable while retaining positives and last observed timestamp',()=>{
  const rows=[dobGuest('known')],snapshot=dobSnapshot(rows);snapshot.status='PARTIAL';snapshot.lastAttemptAt='2026-10-03T13:10:00Z';snapshot.roster.attemptStatus='FAILED';
  const projection=projectCurrentDobCoverage(dobToday(rows),snapshot);
  expect(projection.coverage).toMatchObject({dobKnown:1,dobCoverageStatus:'PARTIAL',sourceStatus:'UNAVAILABLE',dobUnknown:null,dobEvidenceAsOf:at,dobAttemptAsOf:'2026-10-03T13:10:00Z',sourceObservedPopulation:null});
 });
 it('uses the accepted projection freshness when another refresh has superseded the requesting snapshot',()=>{
  const rows=[dobGuest('known')],older=dobSnapshot(rows,{status:'FAILED'}),latest=dobSnapshot(rows,{stamp:'2026-10-03T13:10:00Z'});
  const projection=projectCurrentDobCoverage(dobToday(rows),latest);
  expect(evaluateDobThreeS(older,at,projection)).toMatchObject({sourceTimestamp:latest.lastAttemptAt,freshness:'CURRENT',sourceComplete:true,auditResult:'COMPLIANT'});
 });
});
