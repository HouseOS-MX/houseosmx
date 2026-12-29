import {describe,expect,it} from 'vitest';
import {repairStage,repairTiming} from '@/domain/maintenance-queue';
import type {MaintenanceTicket} from '@/domain/tools';

const today='2026-12-29';
function ticket(fields:Partial<MaintenanceTicket>={}):MaintenanceTicket{
 return {
  id:'synthetic-repair',title:'Replace switch',area:'Hall',problemClass:'Electrical',severity:'URGENT',
  owner:'Maintenance',status:'OPEN',reportedAt:'2026-12-20',due:'Same day',detail:'Broken switch',evidence:[],
  ...fields
 };
}
const assignment={
 assignedPersonId:'staff-1',assignedPersonName:'Technician',requiredOutcome:'Switch works',
 assignmentDue:'2026-12-23',assignedAt:'2026-12-21T18:00:00Z'
};

describe('Maintenance queue timing',()=>{
 it.each([
  ['2026-12-29',0],
  ['2026-12-28',1],
  ['2026-12-29T05:59:59.999Z',1],
  ['2026-12-29T06:00:00Z',0],
  ['2026-12-30T05:59:59Z',0],
  ['2026-12-28T23:59:59-06:00',1],
  ['2026-01-01T04:30:00Z',363],
 ] as const)('uses the Mexico City calendar date for %s', (reportedAt,daysOpen)=>{
  expect(repairTiming(ticket({reportedAt}),today).daysOpen).toBe(daysOpen);
 });
 it.each([
  '', 'Now', '23-12', '12/28/2026', 'December 28, 2026', '2026-1-2', '2026-02-29',
  '2026-02-29T17:00:00Z','2026-12-28T13:00:00','2026-12-30','2026-12-30T06:00:00Z'
 ])('leaves age unknown for invalid, ambiguous or future report %j',reportedAt=>{
  expect(repairTiming(ticket({reportedAt}),today).daysOpen).toBeNull();
 });
 it('keeps report age independent of the saved assignment and only counts days after its due date',()=>{
  expect(repairTiming(ticket({...assignment,status:'ASSIGNED'}),today)).toMatchObject({daysOpen:9,daysLate:6});
  expect(repairTiming(ticket({...assignment,status:'ASSIGNED',reportedAt:'Unknown'}),today))
   .toMatchObject({daysOpen:null,daysLate:6});
 });
 it('counts calendar days across a leap day',()=>{
  const leap=ticket({...assignment,status:'ASSIGNED',reportedAt:'2024-02-28',assignmentDue:'2024-02-29'});
  expect(repairTiming(leap,'2024-03-01')).toMatchObject({daysOpen:2,daysLate:1});
 });
 it.each([
  undefined,'','23-12','12/23/2026','23/12/2026','Dec 23','Yesterday','Within 3 days',
  '2026-12-1','2026-12-23T00:00:00Z','2026-02-29','2026-11-31','2026-00-23','2026-12-29','2026-12-30'
 ])('never infers overdue days from commitment %j or from the service target',assignmentDue=>{
  const repair=ticket({...assignment,status:'ASSIGNED',assignmentDue,due:'2026-12-21'});
  expect(repairTiming(repair,today)).toMatchObject({daysOpen:9,daysLate:null});
 });
});

describe('Maintenance queue next action',()=>{
 it('distinguishes functional ownership from assignment to a person',()=>{
  expect(repairStage(ticket())).toBe('Unassigned');
  expect(repairStage(ticket({status:'DIAGNOSING',repairRoute:'ESCALATE'}))).toBe('Unassigned');
  expect(repairStage(ticket({...assignment,status:'ASSIGNED'}))).toBe('Assigned');
 });
 it('identifies the first unfinished repair step after a completed prerequisite',()=>{
  const repair=ticket({...assignment,status:'ASSIGNED',workSteps:{revision:3,history:[],steps:[
   {id:'one',action:'Diagnose',personId:'staff-1',personName:'Technician',status:'COMPLETED'},
   {id:'two',action:'Buy part',personId:'staff-2',personName:'Buyer',status:'BLOCKED',note:'Supplier closed'},
   {id:'three',action:'Install',personId:'staff-1',personName:'Technician',status:'PENDING'}
  ]}});
  expect(repairStage(repair)).toBe('Blocked');
 });
 it('separates submission, independent verification, and closure',()=>{
  const submitted=ticket({...assignment,status:'SUBMITTED'});
  expect(repairStage(submitted)).toBe('Needs evidence');
  const ready={...submitted,evidence:['Switch replaced and tested']};
  expect(repairStage(ready)).toBe('Needs verification');
  const verified={...ready,status:'VERIFIED' as const,verification:'Independent check recorded'};
  expect(repairStage(verified)).toBe('Needs closure');
  expect(repairStage({...verified,status:'CLOSED'})).toBe('Verified and closed');
 });
 it('preserves the distinction between an owner archive and subsequent verified closure',()=>{
  const archived=ticket({...assignment,status:'SUBMITTED',ownerClosure:{
   at:'2026-12-28T12:00:00Z',userId:'owner',name:'Owner'
  }});
  expect(repairStage(archived)).toBe('Closed without verification');
  expect(repairStage({...archived,status:'CLOSED',evidence:['Tested'],verification:'Independent check recorded'}))
   .toBe('Verified and closed');
 });
});
