import {describe,expect,it} from 'vitest';
import {attendanceWeek,canReadAttendance,clockPeople,clockShifts,findShift,localClock,matchingPunch,newPunch,clockLabel,RESERVATION,resolvePunch} from '@/domain/time-clock';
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
 it('uses the exact minute for lateness and never invents a departure',()=>{
  for(const [at,n] of [['07:58',0],['08:00',0],['08:01',1],['08:27',27]] as const){
   const punch=newPunch(day,'station',time(at),'arrive');
   expect(punch.late).toBe(n);
   const report=(t:string)=>attendanceWeek(day.day,[day],[punch],time(t),active).rows[0];
   expect(report('15:59')).toMatchObject({status:n?'Late':'On time',outStatus:'Open'});
   expect(report('16:00').outStatus).toBe('Missing');
   expect(report('17:00').autoOut).toBeUndefined();
   expect(report('17:00').departure).toBeUndefined();
   expect(matchingPunch(punch,day)).toBe(true);
  }
 });
 it('attributes overnight work to the published start week and freezes the shift at arrival',()=>{
  const night=clockShifts([{...shift,start:'20:00',end:'05:00',date:'2026-12-27'}],staff)[0];
  expect(findShift([night],person.id,time('00:10'))).toBe(night);
  const p=newPunch(night,'station',new Date('2026-12-27T20:01:00-06:00'),'arrive');
  expect(localClock(new Date(p.at)).week).toEqual('2026-12-21');
  const report=attendanceWeek('2026-12-21',[{...night,to:'06:00'}],[p],time('05:00'),active);
  expect(report.rows).toHaveLength(1);
  expect(report.rows[0]).toMatchObject({status:'Late',late:1,overnight:true,outStatus:'Missing'});
  expect(resolvePunch([], [p],person.id,time('05:10'),'leave')).toMatchObject({action:'out',punch:p});
 });
 it('labels historical automatic outs and accepts a legacy arrival before its scheduled end',()=>{
  const legacy={...day,at:time('08:00').toISOString(),arrival:'08:00',late:0,device:'station'};
  expect(resolvePunch([day],[legacy],person.id,time('15:58'),'early')).toMatchObject({action:'out'});
  expect(resolvePunch([day],[legacy],person.id,time('16:01'),'late')).toHaveProperty('error');
  const [row]=attendanceWeek(day.day,[day],[legacy],time('16:00'),active).rows;
  expect(row).toMatchObject({status:'On time',outStatus:'Automatic',autoOut:'16:00'});
  expect(row.departure).toBeUndefined();
 });
 it('allows early and late departures and retains late arrivals independently',()=>{
  const p=newPunch(day,'device',time('08:02'),'a');
  for(const t of ['15:13','16:00','16:54','20:00']){
   expect(resolvePunch([day],[p],person.id,time(t),'b')).toMatchObject({action:'out'});
   const out={at:time(t).toISOString(),device:'device',requestId:'b'};
   const closed={...p,out};
   const [row]=attendanceWeek(day.day,[day],[closed],time('21:00'),active).rows;
   expect(row).toMatchObject({arrival:'08:02',status:'Late',late:2,departure:t,departureDay:day.day,end:'16:00',outStatus:'Recorded'});
   expect(row.autoOut).toBeUndefined();
   expect(resolvePunch([day],[closed],person.id,time('21:00'),'a')).toMatchObject({duplicate:'in'});
   expect(resolvePunch([day],[closed],person.id,time('21:00'),'b')).toMatchObject({duplicate:'out'});
  }
  expect(resolvePunch([day],[p],person.id,time('20:01'),'late')).toHaveProperty('error');
  expect(resolvePunch([day],[p],'other',time('15:00'),'a')).toHaveProperty('error');
 });
 it('protects against accidental re-entry without preventing a real early departure',()=>{
  const p=newPunch(day,'device',time('08:00'),'one');
  const after=(s:number)=>new Date(Date.parse(p.at)+s*1000);
  expect(resolvePunch([day],[p],person.id,after(59),'two')).toMatchObject({duplicate:'in'});
  expect(resolvePunch([day],[p],person.id,after(60),'two')).toMatchObject({action:'out'});
  const closed={...p,out:{at:after(60).toISOString(),device:'device',requestId:'two'}};
  expect(resolvePunch([day],[closed],person.id,time('14:30'),'three')).toMatchObject({duplicate:'out'});
 });
 it('does not spend the next shift’s clock-in on a forgotten departure',()=>{
  const p=newPunch(day,'device',time('08:00'),'one');
  const next=clockShifts([{...shift,id:'next',start:'18:00',end:'23:00'}],staff)[0];
  const decide=(at:string,direction?:'in'|'out')=>resolvePunch([day,next],[p],person.id,time(at),'two',direction);
  expect(decide('16:30')).toMatchObject({choice:{outEnd:'16:00',inStart:'18:00'}});
  expect(decide('16:30','out')).toMatchObject({action:'out',punch:p});
  expect(decide('16:30','in')).toMatchObject({action:'in',shift:next});
  expect(decide('18:00')).toMatchObject({action:'in',shift:next});
  expect(decide('18:05','out')).toHaveProperty('error');
  const later=newPunch(next,'device',time('16:30'),'two');
  expect(resolvePunch([day,next],[p,later],person.id,time('17:00'),'three')).toMatchObject({action:'out',punch:later});
  const rows=attendanceWeek(day.day,[day,next],[p,later],time('18:00'),active).rows;
  expect(rows.map(row=>row.outStatus)).toEqual(['Missing','Open']);
 });
 it('lets staff finish the first of two back-to-back shifts before starting the second',()=>{
  const shifts=clockShifts([{...shift,start:'07:00',end:'14:00'},{...shift,id:'pm',start:'14:00',end:'20:00'}],staff);
  const morning=newPunch(shifts[0],'device',time('07:00'),'am');
  for(const at of ['14:00','14:02']){
   expect(resolvePunch(shifts,[morning],person.id,time(at),'end')).toMatchObject({choice:{inStart:'14:00',outEnd:'14:00'}});
   expect(resolvePunch(shifts,[morning],person.id,time(at),'end','out')).toMatchObject({action:'out',punch:morning});
   expect(resolvePunch(shifts,[morning],person.id,time(at),'pm','in')).toMatchObject({action:'in',shift:shifts[1]});
  }
  const closed={...morning,out:{at:time('14:00').toISOString(),device:'device',requestId:'end'}};
  const again=new Date(time('14:00').getTime()+12_000);
  expect(resolvePunch(shifts,[closed],person.id,again,'repeat')).toMatchObject({choice:{inStart:'14:00',outEnd:'14:00',alreadyOut:'14:00'}});
  expect(resolvePunch(shifts,[closed],person.id,again,'repeat','in')).toMatchObject({action:'in',shift:shifts[1]});
  expect(resolvePunch(shifts,[closed],person.id,again,'end','in')).toMatchObject({duplicate:'out'});
  expect(resolvePunch(shifts,[closed],person.id,again,'repeat','out')).toMatchObject({duplicate:'out',waitSeconds:48});
  expect(resolvePunch([shifts[0]],[closed],person.id,again,'repeat','in')).toMatchObject({duplicate:'out',waitSeconds:48});
  const pm=newPunch(shifts[1],'device',again,'repeat');
  expect(pm.late).toBe(0);
  expect(resolvePunch(shifts,[closed,pm],person.id,again,'another')).toMatchObject({duplicate:'in'});
  expect(resolvePunch(shifts,[closed,pm],person.id,again,'end')).toMatchObject({duplicate:'out'});
  expect(resolvePunch(shifts,[closed],person.id,time('14:01'),'new')).toMatchObject({action:'in',shift:shifts[1]});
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
