import {describe,expect,it} from 'vitest';
import {attendanceWeek,canReadAttendance,clockPeople,clockShifts,findShift,localClock,matchingPunch,newPunch,clockLabel,RESERVATION} from '@/domain/time-clock';
import type {RosterPerson,ScheduleAssignment} from '@/domain/tools';
import {rolePermissions} from '@/config/access/permissions';

const person={id:'a',name:'Test',active:true,staffType:'STAFF',authUserId:'login',userCode:'03'} as RosterPerson;
const user={id:'login',role:'Reception',displayName:'Test',userCode:'03',active:true};
const staff=clockPeople([person],[user]);
const shift={id:'day',personId:'a',status:'PUBLISHED',start:'08:00',end:'16:00',date:'2026-12-28'} as ScheduleAssignment;
const day=clockShifts([shift],staff)[0];
const time=(at:string)=>new Date('2026-12-28T'+at+':00-06:00');
const active=time('06:00').toISOString();
describe('Time Clock',()=>{
 it('excludes volunteers, noncurrent people, stale bindings and conflicting codes',()=>{
  expect(staff[0].code).toBe('03');
  expect(clockPeople([{...person,staffType:'VOLUNTEER'},{...person,active:false}],[user])).toHaveLength(0);
  expect(clockPeople([person],[{...user,role:'Volunteer'}])).toHaveLength(0);
  for(const users of [[user,{...user,id:'other'}],[{...user,active:false}],[{...user,userCode:'04'}],[{...user,id:'other'}]])expect(clockPeople([person],users)[0].code).toBe('');
  expect(clockPeople([person,{...person,id:'other'}],[user]).every(p=>!p.code)).toBe(true);
 });
 it('resolves a reservation by person identifier and ignores it once real access exists',()=>{
  const only={...user,role:RESERVATION,displayName:clockLabel('a'),id:'reserved',userCode:'05',active:false};
  const p={...person,authUserId:undefined,userCode:undefined};
  expect(clockPeople([p],[only])[0]).toMatchObject({code:'05',kind:'Clock only'});
  expect(clockPeople([person],[only,user])[0].code).toBe('03');
  expect(clockPeople([{...p,id:'b'}],[only])[0].code).toBe('');
 });
 it('does not use unpublished shifts, missing identities, or ambiguous overlapping times',()=>{
  expect(clockShifts([{...shift,status:'DRAFT'},{...shift,personId:undefined},{...shift,end:'bad'}],staff)).toEqual([]);
  expect(findShift([day,{...day,start:day.start+10}],person.id,time('09:00'))).toBeNull();
  expect(findShift([day],person.id,time('07:52'))).toBe(day);
  expect(findShift([day],person.id,time('16:00'))).toBeNull();
 });
 it('uses the exact minute, no grace, and ends attendance automatically',()=>{
  for(const [at,n] of [['07:58',0],['08:00',0],['08:01',1],['08:27',27]] as const){
   const punch=newPunch(day,'station',time(at));
   expect(punch.late).toBe(n);
   const report=(t:string)=>attendanceWeek(day.day,[day],[punch],time(t),active).rows[0];
   expect(report('15:59')).toMatchObject({status:n?'Late':'On time',autoOut:undefined});
   expect(report('16:00').autoOut).toBe('16:00');
   expect(matchingPunch(punch,day)).toBe(true);
  }
 });
 it('attributes overnight work to the published start week and freezes the shift at arrival',()=>{
  const night=clockShifts([{...shift,start:'20:00',end:'05:00',date:'2026-12-27'}],staff)[0];
  expect(findShift([night],person.id,time('00:10'))).toBe(night);
  const p=newPunch(night,'station',new Date('2026-12-27T20:01:00-06:00'));
  expect(localClock(new Date(p.at)).week).toEqual('2026-12-21');
  const report=attendanceWeek('2026-12-21',[{...night,to:'06:00'}],[p],time('05:00'),active);
  expect(report.rows).toHaveLength(1);
  expect(report.rows[0]).toMatchObject({status:'Late',late:1,overnight:true,autoOut:'05:00'});
 });
 it('distinguishes missing from upcoming and excludes shifts before activation',()=>{
  const status=(at:string,start=active)=>attendanceWeek(day.day,[day],[],time(at),start).rows[0].status;
  expect(status('07:56')).toBe('Upcoming');
  expect(status('08:00')).toBe('Due now');
  expect(status('08:01')).toBe('Missing');
  expect(status('09:01',time('09:00').toISOString())).toBe('Not tracked');
 });
 it('only shows employee attendance to authorized management',()=>{
  const profile={id:'demo',label:'demo',mode:'ROLE' as const,permissions:rolePermissions.Owner,properties:['demo']};
  expect(canReadAttendance('Owner',profile)).toBe(true);
  expect(canReadAttendance('General Manager',profile)).toBe(true);
  expect(canReadAttendance('Reception',profile)).toBe(false);
  expect(canReadAttendance('General Manager',{...profile,permissions:[]})).toBe(false);
 });
});
