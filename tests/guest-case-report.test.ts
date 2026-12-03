import {describe,expect,it} from 'vitest';
import {caseReportCloser,caseReportCsv,caseReportSelection,guestCasesReport} from '@/domain/guest-case-report';
import type {CaseHistory} from '@/domain/guest-case-lifecycle';
import type {GuestCase} from '@/domain/types';

const property='8335835769864192',day='2026-12-02',filter=caseReportSelection(day,day,'ALL',day);
const opened='2026-12-01T22:00:00Z',closed='2026-12-03T05:59:59Z',reopened='2026-12-03T06:00:00Z';
const make=(id:string,fields:Partial<GuestCase>={}):GuestCase=>({id,time:opened,guest:'Synthetic guest',category:'Complaint',severity:'low',detail:'Window sticks',status:'OPEN',guestOwner:'Named assignee',opsOwner:'Maintenance',...fields});
function event(before:GuestCase['status'],after:GuestCase['status'],at:string,name:string){
 const state={category:'Complaint',level:null,offense:null,outcome:null};
 return {from:{...state,status:before},to:{...state,status:after},at,actorId:'staff-'+name,actorName:name,reason:'Synthetic',operationId:at,request:'',action:after==='RESOLVED'?'COMPLETE_FOLLOW_UP':'REOPEN_CASE'} satisfies CaseHistory;
}
describe('Guest cases and complaints report',()=>{
 it('attributes the exact persisted closer across roles and counts each case once',()=>{
  const cases=[make('complaint-1',{time:day,status:'RESOLVED',lifecycleHistory:[event('OPEN','RESOLVED',closed,'Reception closer')]}),make('complaint-2',{status:'RESOLVED',lifecycleHistory:[event('OPEN','RESOLVED',closed,'Night manager')]}),make('open-outside')];
  const report=guestCasesReport(cases,filter,property);
  expect(report.rows.map(r=>r.id)).toEqual(['complaint-1','complaint-2']);
  expect(report.rows[0].activity.map(a=>a.kind)).toEqual(['Opened','Closed']);
  expect(report.rows.map(caseReportCloser)).toEqual(['Reception closer','Night manager']);
  expect(report.rows[0].closed?.userId).toBe('staff-Reception closer');
  expect(caseReportCsv(report)).toContain('"Closed by","Closing user ID"');
  expect(caseReportCsv(report)).not.toContain('Named assignee');
 });
 it('keeps earlier closures visible on their original date while distinguishing reopened/current status',()=>{
  const rows=[make('reopened',{status:'OPEN',lifecycleHistory:[event('OPEN','RESOLVED',closed,'Initial closer'),event('RESOLVED','OPEN',reopened,'Review manager')]})];
  const report=guestCasesReport(rows,{...filter,status:'OPEN'},property);
  expect(report.rows[0].closed).toBeNull();expect(caseReportCloser(report.rows[0])).toBe('—');
  expect(report.rows[0].activity).toMatchObject([{kind:'Closed',by:'Initial closer'}]);
  expect(guestCasesReport(rows,{...filter,status:'CLOSED'},property).rows).toEqual([]);
  const next=guestCasesReport(rows,{startDate:'2026-12-03',endDate:'2026-12-03',status:'ALL'},property);
  expect(next.rows[0].activity).toMatchObject([{kind:'Reopened',by:'Review manager'}]);
 });
 it('honors reclosure and does not lose an authenticated legacy actor without a timestamp',()=>{
  const rows=[make('reclosed',{time:day,status:'RESOLVED',lifecycleHistory:[event('OPEN','RESOLVED',opened,'Old closer'),event('RESOLVED','OPEN',opened,'Manager'),event('OPEN','RESOLVED','14:00','New closer')]})];
  const report=guestCasesReport(rows,filter,property);
  expect(report.rows[0].closed).toMatchObject({at:null,by:'New closer',userId:'staff-New closer'});
  expect(report.undatedClosures).toBe(1);
 });
 it('does not invent closure dates, closers or calendar dates from bare clocks',()=>{
  const report=guestCasesReport([make('opened-in-range',{time:day,status:'RESOLVED'}),make('only-clock',{time:'11:00',status:'RESOLVED'})],filter,property);
  expect(report.rows).toHaveLength(1);expect(caseReportCloser(report.rows[0])).toBe('Not recorded');expect(report.unplaced).toBe(1);expect(report.undatedClosures).toBe(2);
 });
 it('accepts dated source-specific receipts with original actor rather than owner',()=>{
  const full=(name:string)=>({actorUserId:'id-'+name,actorName:name,actorRole:'Reception',actorUserCode:'11'});
  const report=guestCasesReport([make('followup',{status:'RESOLVED',guestOutcome:'RECOVERED',followUpStatus:'COMPLETED',guestOutcomeAt:closed,guestOutcomeBy:'Old display',humanAttribution:{guestOutcomeBy:full('Saved user')}}),make('conduct',{status:'RESOLVED',conductResolution:{at:closed,actorId:'cid',actorName:'Policy user',note:'Restricted'}}),make('no-show',{status:'RESOLVED',noShow:{resolutionSubmittedAt:closed,resolutionSubmittedBy:'Arrival user'} as GuestCase['noShow']})],filter,property);
  expect(report.rows.map(caseReportCloser)).toEqual(['Policy user','Saved user','Arrival user']);
  expect(report.rows[1].closed?.userId).toBe('id-Saved user');
 });
 it('omits unrelated properties, internal request/identity secrets and protected narrative',()=>{
  const cases=[make('allowed',{time:day,category:'Safety',detail:'Private medical detail',reservationID:'private-res-id'}),{...make('foreign',{time:day}),propertyId:'other'}];
  const report=guestCasesReport(cases,filter,property);
  expect(JSON.stringify(report)).not.toMatch(/Private medical|private-res-id|foreign/);
  expect(guestCasesReport(cases,filter,property,true).rows[0].description).toBe('Private medical detail');
 });
 it('escapes spreadsheet formula prefixes, commas and newlines without modifying stored text',()=>{
  const rows=[make('a',{time:day,guest:'=1+1',detail:'Good, "quoted"\nline'})];
  const report=guestCasesReport(rows,filter,property);
  expect(caseReportCsv(report)).toContain('"\'=1+1"');expect(caseReportCsv(report)).toContain('"Good, ""quoted""\nline"');
  expect(report.rows[0].guest).toBe('=1+1');
 });
 it('fails on duplicate canonical IDs without deduplicating distinct case IDs with similar text',()=>{
  expect(()=>guestCasesReport([make('same'),make('same')],filter,property)).toThrow('uniquely');
 });
 it.each([['2026-02-31',day,'ALL'],[day,'2026-12-01','ALL'],[day,'2026-12-03','ALL'],['2024-01-01',day,'ALL'],[day,day,'INVALID']])('rejects invalid date or status %s %s %s',(from,to,status)=>{expect(()=>caseReportSelection(from,to,status,day)).toThrow();});
});
 it('preserves an earlier legacy conduct closure after its first recorded reopening',()=>{
  const row=make('historic',{status:'OPEN',conductResolution:{at:closed,actorId:'earlier-id',actorName:'Earlier user',note:'Resolved'},lifecycleHistory:[event('RESOLVED','OPEN',reopened,'Later user')]});
  const report=guestCasesReport([row],filter,property);
  expect(report.rows[0]).toMatchObject({closed:null,activity:[{kind:'Closed',userId:'earlier-id',by:'Earlier user'}]});
 });
 it('labels direct desk handling without claiming guest recovery and uses its matching closure actor',()=>{
  const direct={...make('direct',{status:'RESOLVED',guestOutcome:'UNKNOWN',lifecycleHistory:[event('OPEN','RESOLVED',closed,'Desk officer')]}),caseClosure:{at:closed,actorId:'staff-Desk officer',actorName:'Desk officer',note:'Synthetic',outcome:'HANDLED_AT_DESK'}} satisfies GuestCase;
  const report=guestCasesReport([direct],filter,property);
  expect(report.rows[0]).toMatchObject({outcome:'UNKNOWN',disposition:'HANDLED_AT_DESK',closed:{note:'Synthetic'}});
  expect(caseReportCsv(report)).toContain('"HANDLED_AT_DESK","Synthetic"');
  const mismatched={...direct,caseClosure:{...direct.caseClosure,actorId:'someone-else'}};
  expect(guestCasesReport([mismatched],filter,property).rows[0].disposition).toBeNull();
 });
