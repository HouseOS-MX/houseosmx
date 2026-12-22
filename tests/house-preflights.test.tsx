import {it,expect,vi} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {programPreflights,birthdayReady,birthdayPreflights} from '@/domain/house-preflights';
import {programmingCheckKeys} from '@/domain/frontdesk-programming';
import type {GuestMomentRecord} from '@/domain/guest-moments';
import {HousePreflights} from '@/components/HousePreflights';

const date='2026-12-22',at=date+'T20:00:00Z',now=Date.parse(at);
const guest={date,guestID:'A',guestName:'Guest A',reservationID:'r',birthdayDate:date,birthdayInDays:0,stayStatus:'In house' as const,checkIn:date,checkOut:date,confirmedAt:at,reservationConfirmedAt:at};
const plan={key:'r:A',kind:'BIRTHDAY',birthdayDate:date,reservationID:'r',guestID:'A',status:'AUTHORIZED',executionRequirementId:'execution',
 decision:{generatedTaskIds:['one','two'],work:[{},{}]}} as GuestMomentRecord;
const verified=['one','two'].map(id=>({id,status:'VERIFIED' as const,verifier:'Verifier'}));
const activity={id:'a',title:'Activity A',type:'ACTIVITY'},event={id:'b',title:'Event B',type:'EVENT'};
const checks=Object.fromEntries(programmingCheckKeys.map(key=>['a:'+key,true]));

it('requires every saved check independently and respects blockers and reopened work',()=>{
 expect(programPreflights([event,activity],checks).map(row=>row.ready)).toEqual([true,false]);
 for(const key of programmingCheckKeys)for(const value of [false,null,undefined,'true'])
  expect(programPreflights([activity],{...checks,['a:'+key]:value})[0].ready).toBe(false);
 for(const readiness of ['BLOCKER','AT_RISK'])expect(programPreflights([{...activity,readiness}],checks)[0].ready).toBe(false);
 expect(programPreflights([{...event,readiness:'READY'}],null)[0].ready).toBe(false);
});
it('keeps birthdays on the same booking separate and rejects incomplete or unrelated work',()=>{
 expect(birthdayReady(guest,plan,verified)).toBe(true);
 for(const patch of [{guestID:'B'},{birthdayDate:'2026-12-21'},{reservationID:'other'}])
  expect(birthdayReady({...guest,...patch},plan,verified)).toBe(false);
 for(const tasks of [[],verified.slice(1),[...verified,verified[0]],verified.map(t=>({...t,verifier:''})),verified.map(t=>({...t,status:'SUBMITTED' as const}))])
  expect(birthdayReady(guest,plan,tasks)).toBe(false);
 expect(birthdayReady(guest,{...plan,status:'OBSERVING'},verified)).toBe(false);
});
it('requires recorded recognition and the matching final preference',()=>{
 const completion={disposition:'COMPLETED' as const,completedAt:at,completedBy:'Reception',recognitionRecorded:true,preference:'WANTS_ATTENTION' as const,mandatoryPlanActionsComplete:true};
 const done={...plan,status:'COMPLETED' as const,completion};
 expect(birthdayReady(guest,done,[])).toBe(true);
 expect(birthdayReady(guest,{...done,completion:{...completion,mandatoryPlanActionsComplete:false}},[])).toBe(false);
 expect(birthdayReady(guest,{...done,status:'PREFERS_NO_ATTENTION',completion:{...completion,disposition:'PREFERS_NO_ATTENTION',preference:'NO_ATTENTION'}},[])).toBe(true);
});
it('shows only today and does not keep green after expiry, failed refresh or rollover',()=>{
 vi.useFakeTimers();
 try{
  vi.setSystemTime(now);
  const rows=[guest,{...guest,guestID:'B',guestName:'Guest B',preflightReady:true},{...guest,birthdayDate:'2026-12-23'}];
  const items=[...programPreflights([activity,event],checks),...birthdayPreflights(rows,date,false,now)];
  expect(items.map(i=>i.ready)).toEqual([true,false,false,true]);
  expect(birthdayPreflights(rows,date,true,now).every(i=>!i.ready)).toBe(true);
  const list={operatingDate:date,calendarDate:date,items,partial:false};
  const html=(failed=false)=>renderToStaticMarkup(<HousePreflights list={list} failed={failed}/>);
  expect(html()).toContain('2 / 4 ready');
  expect(html(true)).toContain('0 / 4 ready');
  vi.setSystemTime(now+600001);expect(html()).toContain('1 / 4 ready');
  vi.setSystemTime(now+86400000);expect(html()).not.toContain('Guest B');
 }finally{vi.useRealTimers()}
});
