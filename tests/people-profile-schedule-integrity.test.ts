import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {AccessProfile} from '@/config/access/permissions';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';
import {profilePerson as person,profileAssignment as assignment,profileFixture,renamedProfile} from './helpers/people-profile-fixture';

const property='8335835769864192',actor={id:'synthetic-owner',displayName:'Synthetic Owner',userCode:'21'};
const profile:AccessProfile={id:'synthetic-owner',label:'Owner',mode:'USER',permissions:'ALL',properties:[property]};
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime('2026-11-18T14:00:00Z');});
afterEach(()=>vi.useRealTimers());

describe('People profile Save does not republish unchanged historical weeks',()=>{
 it('allows the actual profile payload and exact canonical name propagation despite unrelated old eligibility/coverage errors',()=>{
  const before=profileFixture(),snapshot=structuredClone(before),next=renamedProfile(before);
  expect(sharedToolsDenial(before,next,profile,actor)).toBeNull();
  expect(before).toEqual(snapshot);expect(next.scheduleAssignments.filter(row=>row.personId===person.id)).toHaveLength(16);
  expect(next.scheduleAssignments.map(({person:_,...row})=>row)).toEqual(before.scheduleAssignments.map(({person:_,...row})=>row));
  expect(next.scheduleAssignments.filter(row=>row.personId!==person.id)).toEqual(before.scheduleAssignments.filter(row=>row.personId!==person.id));
  expect(next.schedulePublications).toEqual(before.schedulePublications);
 });
 it('still requires profile and existing published-assignment permissions',()=>{
  const before=profileFixture(),next=renamedProfile(before);
  expect(sharedToolsDenial(before,next,{...profile,permissions:['SHIFT_EDIT','SHIFT_ASSIGN','SCHEDULE_PUBLISH']},actor)).toMatch(/USER_EDIT/);
  expect(sharedToolsDenial(before,next,{...profile,permissions:['USER_EDIT']},actor)).toMatch(/SCHEDULE_PUBLISH|SHIFT_ASSIGN/);
 });
 it.each(['active','functions','primaryFunction','staffType','availability','capabilities'] as const)('does not exempt a simultaneous %s change',field=>{
  const before=profileFixture(),next=renamedProfile(before),target=next.people[0];
  if(field==='active')target.active=false;
  if(field==='functions')target.functions=['Bar'];
  if(field==='primaryFunction')target.primaryFunction='Bar';
  if(field==='staffType')target.staffType='VOLUNTEER';
  if(field==='availability')target.availability='Changed operating constraints';
  if(field==='capabilities')target.capabilities=['NEW_CAPABILITY'];
  expect(sharedToolsDenial(before,next,profile,actor)).not.toBeNull();
 });
 it.each(['authUserId','userCode','photo'] as const)('preserves the server-owned %s boundary',field=>{
  const before=profileFixture(),next=renamedProfile(before);next.people[0][field]='different';expect(sharedToolsDenial(before,next,profile,actor)).not.toBeNull();
 });
 it('does not exempt changes to another Person’s eligibility or removal',()=>{
  const before=profileFixture(),next=renamedProfile(before);next.people[1]={...next.people[1],functions:[]};expect(sharedToolsDenial(before,next,profile,actor)).toMatch(/Schedule integrity/);
  const removed=renamedProfile(before);removed.people.pop();expect(sharedToolsDenial(before,removed,profile,actor)).toMatch(/removal/);
 });
 it('does not allow a fabricated row label, different Person ID, or new shift to borrow the profile correction',()=>{
  const before=profileFixture();for(const patch of [{person:'Invented'}, {personId:before.people[1].id}]){const next=renamedProfile(before);next.scheduleAssignments[0]={...next.scheduleAssignments[0],...patch};expect(sharedToolsDenial(before,next,profile,actor)).not.toBeNull();}
  const next=renamedProfile(before);next.scheduleAssignments.push(assignment('new','2026-10-29'));expect(sharedToolsDenial(before,next,profile,actor)).not.toBeNull();
 });
 it.each(['2026-11-18','2026-11-25'])('still denies an invalid actual shift edit on %s',date=>{
  const before=profileFixture();before.scheduleAssignments.push(assignment('current-or-future',date));const next=renamedProfile(before);const index=next.scheduleAssignments.findIndex(row=>row.id==='current-or-future');next.scheduleAssignments[index]={...next.scheduleAssignments[index],end:'11:00'};expect(sharedToolsDenial(before,next,profile,actor)).toMatch(/Schedule integrity/);
 });
 it('still validates publication metadata and refuses an unrelated collection change bundled into this exemption',()=>{
  const before=profileFixture(),next=renamedProfile(before);next.schedulePublications={...next.schedulePublications,'2026-10-26':{...next.schedulePublications!['2026-10-26'],publishedBy:'New publisher'}};expect(sharedToolsDenial(before,next,profile,actor)).toMatch(/Schedule integrity/);
  const bundled=renamedProfile(before);bundled.messageTemplates=[{id:'new'} as never];expect(sharedToolsDenial(before,bundled,profile,actor)).toMatch(/Schedule integrity/);
 });
 it('does not exempt a schedule collection reorder bundled with the profile name',()=>{
  const before=profileFixture(),next=renamedProfile(before);next.scheduleAssignments.reverse();expect(sharedToolsDenial(before,next,profile,actor)).toMatch(/Schedule integrity/);
 });
});
