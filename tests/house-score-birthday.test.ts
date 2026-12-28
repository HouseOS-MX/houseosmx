import {describe,expect,it} from 'vitest';
import {scoreBirthdays} from '@/domain/house-score-birthday';
import {houseDayScore} from '@/domain/house-day-score';
import {normalizeGuestMomentState} from '@/domain/guest-moments';

const date='2026-12-28';
const previous='2026-12-27T16:00:00-06:00';
const cutoff='2026-12-27T18:00:00-06:00';
const noon=date+'T12:00:00-06:00',evening=date+'T20:00:00-06:00';
const overnight='2026-12-29T06:55:00-06:00';
const basic={reservationID:'stay-A',guestID:'guest-A',guestName:'Synthetic personal name',birthdayDate:date};
const booking={...basic,date,birthdayInDays:0,stayStatus:'In house' as const,phase:'CURRENT' as const,
 checkIn:date,checkOut:'2026-12-29',confirmedAt:noon,reservationConfirmedAt:noon};
const record={...basic,createdAt:previous,status:'OBSERVING',sourceFacts:{...basic,checkIn:previous,checkOut:'2026-12-29',status:'checked_in',capturedAt:noon}};
const decision={decidedAt:cutoff,readyBy:evening,plan:'Synthetic preparation',estimatedSpendMxn:0};
const authorized={...record,decision,status:'AUTHORIZED'};
const completion={disposition:'COMPLETED',recognitionRecorded:true,completedAt:evening,preference:'WANTS_ATTENTION',mandatoryPlanActionsComplete:true};
const records=(...rows:unknown[])=>Object.values(normalizeGuestMomentState(Object.fromEntries(rows.map((r,i)=>['row-'+i,r]))));
const score=(r:unknown,at=noon)=>scoreBirthdays(date,new Date(at),[],records(r)).item;
describe('Front Desk birthday preparation and care',()=>{
 it('requires proof that the birthday was known and the guest was available before 18:00',()=>{
  expect(score(record)).toMatchObject({credit:0,units:{missed:1}});
  expect(score({...record,createdAt:cutoff}).credit).toBe('PENDING');
  expect(score({...record,sourceFacts:{...record.sourceFacts,checkIn:'2026-12-27'}}).credit).toBe('PENDING');
  expect(score({...record,sourceFacts:{...record.sourceFacts,checkIn:cutoff}}).credit).toBe('PENDING');
  expect(score({...record,createdAt:noon,contextDueAt:cutoff}).credit).toBe('PENDING');
  expect(score({...record,sourceFacts:{...record.sourceFacts,checkIn:'2026-12-26'},contextDueAt:cutoff}).credit).toBe(0);
 });
 it('honors plan timing even when execution is completed afterwards',()=>{
  expect(score({...authorized,completion},evening)).toMatchObject({credit:1,units:{missed:0}});
  const late={...decision,decidedAt:'2026-12-27T18:00:01-06:00'};
  expect(score({...authorized,decision:late,completion},overnight)).toMatchObject({credit:0,units:{missed:1}});
  expect(score({...authorized,completion:{...completion,completedAt:date+'T20:00:01-06:00'}},overnight).credit).toBe(0);
 });
 it('uses the earliest actionable instant and never infers an exact time from free text or a departure date',()=>{
  expect(score(authorized,evening).credit).toBe('PENDING');
  expect(score(authorized,date+'T20:00:01-06:00').credit).toBe(0);
  const leaving={...authorized,sourceFacts:{...record.sourceFacts,status:'checked_out',checkOut:date+'T11:30:00-06:00'}};
  expect(score(leaving).credit).toBe(0);
  expect(score({...authorized,decision:{...decision,readyBy:'Before celebration'}},date+'T23:59:59-06:00').credit).toBe('PENDING');
  expect(score({...authorized,decision:{...decision,readyBy:'Before celebration'}},overnight).credit).toBe(0);
  expect(score({...authorized,decision:{...decision,readyBy:'2026-12-26T17:00:00-06:00'}}).credit).toBe('PENDING');
 });
 it('excludes late discovery, missing source evidence and unproven attendance',()=>{
  const discovery={guestIdentity:basic.guestID,stayIdentity:basic.reservationID,birthdayDate:date,
   evidenceRef:'test',firstDiscoveryEstablished:true,firstKnownAt:overnight};
  expect(score({...record,sourceFacts:{...record.sourceFacts,birthdayDiscovery:discovery}},overnight).credit).toBe('NA');
  expect(scoreBirthdays(date,new Date(overnight),null,[]).item.credit).toBe('UNCONFIRMED');
  expect(scoreBirthdays(date,new Date(overnight),[booking],null).item.credit).toBe('UNCONFIRMED');
  expect(scoreBirthdays(date,new Date(overnight),[{...booking,phase:'LAST_CONFIRMED'}],[]).item.credit).toBe('NA');
  expect(scoreBirthdays(date,new Date(overnight),[{...booking,stayStatus:'Arriving'}],[]).item.credit).toBe('NA');
 });
 it('uses a single miss per original occurrence and caps multiple misses without changing raw credit',()=>{
  const close=scoreBirthdays(date,new Date(overnight),[booking,booking,{...booking,guestID:'guest-B'}],
   records(record,{...record,celebrationForKey:'row-0'}, {...authorized,guestID:'guest-C',sourceFacts:{...record.sourceFacts,guestID:'guest-C'},completion}));
  expect(close.item).toMatchObject({credit:1/3,units:{missed:2},preflightCount:3});
  expect(houseDayScore(date,overnight,'CLOSED',[close.item],3).items[0].lost).toBe(3.75);
  expect(JSON.stringify(close)).not.toMatch(/Synthetic|stay-A|guest-[ABC]/);
 });
 it('merges continuous reservation segments and withholds a mixed ambiguous result',()=>{
  const other={...booking,reservationID:'stay-B',checkIn:date};
  expect(scoreBirthdays(date,new Date(overnight),[booking,other],[]).item).toMatchObject({credit:0,preflightCount:1,units:{missed:1}});
  const mixed=scoreBirthdays(date,new Date(overnight),[booking,other],records(authorized,authorized,
   {...authorized,guestID:'guest-C',sourceFacts:{...record.sourceFacts,guestID:'guest-C'},completion}));
  expect(mixed.item.credit).toBe('UNCONFIRMED');
  expect(mixed.item.units).toBeUndefined();
  expect(mixed.birthdayClose).toBeUndefined();
 });
 it('keeps already missed preparation separate from still-actionable care when freezing the counts',()=>{
  const live=scoreBirthdays(date,new Date(noon),[booking,{...booking,guestID:'guest-B'}],records(record));
  expect(live).toMatchObject({item:{credit:0,units:{missed:1},preflightCount:2},birthdayClose:{met:0,total:2}});
 });
});
