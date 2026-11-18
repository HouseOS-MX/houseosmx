import {describe,expect,it} from 'vitest';
import {reconcileCurrentDobCoverage} from '@/server/cloudbeds-dob-population';
import {buildDobReservationContexts,readDobReservationContext} from '@/domain/dob-reservation-context';
import {dobGuest,at,date} from './fixtures/dob-population';
const source={status:'PARTIAL' as const,populationComplete:false,observedPopulation:2,lastAttemptAt:at,evidenceAsOf:at};
const guest=(id:string,reservationID:string,dob:string|null=null)=>dobGuest(id,dob,{reservationID});
describe('reservation size is independent from DOB and profile status',()=>{
 it('accounts once for named single/shared gaps and unresolved shared positions using saved party counts',()=>{
  const input={population:{date,asOf:at,expectedGuests:4,authoritative:true,stays:[{reservationID:'SINGLE',guestCount:1},{reservationID:'SHARED',guestCount:3}]},guests:[guest('solo','SINGLE'),guest('a','SHARED'),guest('b','SHARED','1990-01-01')],source};
  const before=JSON.stringify(input),p=reconcileCurrentDobCoverage(input);
  expect(p.coverage).toMatchObject({expectedGuests:4,dobKnown:1,dobIdentifiedMissing:2,dobUnresolved:1,dobUnknown:3});
  expect(p.reservationContexts).toMatchObject({SINGLE:{type:'SINGLE',expectedGuests:1,matchedGuests:1,unresolvedGuests:0},SHARED:{type:'SHARED',expectedGuests:3,matchedGuests:2,unresolvedGuests:1}});
  expect(p.unresolvedReservations?.reservations).toHaveLength(1);expect(p.missingGuests).toHaveLength(2);
  expect(p.missingGuests.length+p.coverage.dobUnresolved!).toBe(p.coverage.dobUnknown);expect(JSON.stringify(input)).toBe(before);
 });
 it('recognizes a fully identified shared reservation even when absent from the unresolved-only list',()=>{
  const p=reconcileCurrentDobCoverage({population:{date,asOf:at,expectedGuests:2,authoritative:true,stays:[{reservationID:'SHARED',guestCount:2}]},guests:[guest('a','SHARED'),guest('b','SHARED')],source});
  expect(p.unresolvedReservations?.reservations).toEqual([]);expect(p.reservationContexts?.SHARED).toMatchObject({type:'SHARED',expectedGuests:2,matchedGuests:2,unresolvedGuests:0});expect(p.missingGuests).toHaveLength(2);
 });
 it('does not call an unlinked single-person position a companion or invent a guest',()=>{
  const p=reconcileCurrentDobCoverage({population:{date,asOf:at,expectedGuests:1,authoritative:true,stays:[{reservationID:'SINGLE',guestCount:1}]},guests:[],source});
  expect(p.reservationContexts?.SINGLE).toMatchObject({type:'SINGLE',expectedGuests:1,matchedGuests:0,unresolvedGuests:1});expect(p.missingGuests).toEqual([]);expect(p.coverage.dobUnresolved).toBe(1);
 });
 it('deduplicates retained profiles without merging distinct same-name guests or inflating coverage',()=>{
  const a=guest('a','SHARED'),b={...guest('b','SHARED'),guestName:a.guestName};
  const p=reconcileCurrentDobCoverage({population:{date,asOf:at,expectedGuests:4,authoritative:true,stays:[{reservationID:'SHARED',guestCount:4}]},guests:[a,a,b,guest('known','SHARED','1990-01-01'),{...guest('unnamed','SHARED'),guestName:'Guest'}],source});
  expect(p.missingGuests).toHaveLength(2);expect(p.reservationContexts?.SHARED).toMatchObject({expectedGuests:4,matchedGuests:3,unresolvedGuests:1});expect(p.coverage).toMatchObject({dobKnown:1,dobUnknown:3,dobUnresolved:1});
 });
 it('keeps reliable party size when identity records conflict, leaving the identities unresolved',()=>{
  const p=reconcileCurrentDobCoverage({population:{date,asOf:at,expectedGuests:2,authoritative:true,stays:[{reservationID:'SHARED',guestCount:2}]},guests:[guest('a','SHARED'),guest('b','SHARED'),guest('c','SHARED')],source});
  expect(p.reservationContexts?.SHARED).toMatchObject({type:'SHARED',expectedGuests:2,matchedGuests:0,unresolvedGuests:2});expect(p.unresolvedReservations?.reservations[0].reason).toBe('CONFLICTING_RECORDS');expect(p.missingGuests).toEqual([]);
 });
 it.each(['estimated','duplicate','conflicting-total'] as const)('retains an honest unknown size for %s membership evidence',kind=>{
  const row={reservationID:'R',guestCount:2,...(kind==='estimated'?{guestCountEstimated:true}:{})};
  const contexts=buildDobReservationContexts({expectedGuests:kind==='conflicting-total'?1:2,stays:kind==='duplicate'?[row,row]:[row],accepted:[{reservationID:'R',state:'MISSING'}]});
  expect(contexts.R).toMatchObject({type:'UNKNOWN',expectedGuests:null,matchedGuests:1,unresolvedGuests:null});
 });
 it('does not require complete identity evidence to classify a reliably saved reservation',()=>{
  const p=reconcileCurrentDobCoverage({population:{date,asOf:at,expectedGuests:3,authoritative:true,stays:[{reservationID:'R',guestCount:3}]},guests:[],source:{...source,status:'UNAVAILABLE'}});
  expect(p.reservationContexts?.R).toMatchObject({type:'SHARED',expectedGuests:3,matchedGuests:0,unresolvedGuests:3});expect(p.unresolvedReservations?.reservations[0].reason).toBe('EVIDENCE_UNAVAILABLE');
 });
 it('keeps unknown wire metadata unknown instead of assuming a single booking',()=>{
  for(const value of [undefined,{type:'SINGLE',expectedGuests:3,matchedGuests:1,unresolvedGuests:2,explanation:'Incompatible'} as const])expect(readDobReservationContext(value).type).toBe('UNKNOWN');
 });
 it.each(['unknown','   '])('does not classify an invalid reservation reference (%s)',reservationID=>{
  const contexts=buildDobReservationContexts({expectedGuests:1,stays:[{reservationID,guestCount:1}],accepted:[]});
  expect(readDobReservationContext(contexts[reservationID]).type).toBe('UNKNOWN');
 });
});
