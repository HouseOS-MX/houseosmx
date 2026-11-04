import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,it,expect} from 'vitest';
import {assessBirthdaySource} from '@/domain/birthday-source';
import {birthdayView,newerBirthday,type BirthdaySnapshot} from '@/domain/front-desk-birthdays';
import {TodayContextPanel} from '@/components/HouseTodayPanels';
import {retainOverviewDisplay} from '@/domain/overview-display-continuity';
import {currentOverviewGuestFacts} from '@/domain/overview-guest-date';
import {overviewOperationalFixture} from './helpers/overview-operational-fixture';
import {chooseBirthdayProjection} from '@/lib/overview-guest-intelligence-client';
const date='2026-11-03',at=date+'T18:00:00Z',now=Date.parse(at),name='Synthetic retained birthday';
const snapshot=():BirthdaySnapshot=>({ok:true,date,birthdays:[{reservationID:'R',guestID:'A',guestName:name,birthdayDate:date,birthdayInDays:0,birthdayToday:true}],upcomingBirthdays:[{reservationID:'R',guestID:'A',guestName:name,birthdayDate:date,birthdayInDays:0,birthdayToday:true}],birthdayHorizonDays:7,dobSync:{status:'PARTIAL',lastConfirmedAt:at,todayCheck:{date,lastAttemptAt:at,confirmedAt:at,status:'COMPLETE',partialCoverage:true},horizonConfirmedAt:at,quality:{birthdays:{status:'PARTIAL',populationComplete:true,unresolved:2}}}} as BirthdaySnapshot);
const props={operatingDate:date,pms:null,pmsFailed:true,weather:null,weatherFailed:true,guestIntel:null,guestIntelFailed:true,workQueue:null,workQueueAttempted:true,workState:{},blockedUnitIDs:new Set<string>(),compactBirthday:true};
describe('confirmed positive failure continuity',()=>{
 it.each(['screen','producer'] as const)('%s failure keeps original positive evidence with unknown current counts',path=>{
  const s=snapshot();if(path==='producer')s.dobSync!.todayCheck={...s.dobSync!.todayCheck!,status:'FAILED',lastAttemptAt:new Date(now+300000).toISOString()};
  const a=assessBirthdaySource(s,date,now+300000,path==='screen'),v=birthdayView(s,date,now+300000,path==='screen'?'FAILED':'SUCCESS');
  expect(a).toMatchObject({phase:'LAST_CONFIRMED',asOf:at,counts:{today:null},lastConfirmed:{today:1,asOf:at}});expect(a.message).toContain('unknown');expect(a.message).toContain('Partial DOB coverage');expect(v.value).toBeNull();expect(v.lastConfirmed?.birthdays[0].guestName).toBe(name);
  for(const surface of ['frontdesk','house','staff']){const html=renderToStaticMarkup(<TodayContextPanel {...props} {...(surface==='frontdesk'?{birthdayAssessment:a,birthdayNames:v.lastConfirmed!.birthdays.map(g=>g.guestName),birthdayNamesRetained:true}:{canonicalEvidence:true,evidence:{birthdayDate:date,turnovers:null,awaitingVerification:null,birthdays:null,birthdayLastConfirmed:a.lastConfirmed!,birthdayLastConfirmedNames:[name],birthdayEvidence:{state:a.phase==='EXPIRED'?'LAST_CONFIRMED':a.phase,asOf:a.asOf,detail:a.message}}})}/>);expect(html).toContain(name);expect(html).toContain('LAST CONFIRMED');expect(html).toContain(at);expect(html).toContain('unknown');expect(html).not.toContain('No birthday alert');}
  expect(assessBirthdaySource(s,date,now+600001,true).phase).toBe('EXPIRED');
 });
 it('failure cannot manufacture zero or retain an explicit removal, departure, different date, or invalid time',()=>{
  const s=snapshot();s.birthdays=[];s.upcomingBirthdays=[];expect(assessBirthdaySource(s,date,now+300000,true)).toMatchObject({phase:'UNAVAILABLE',counts:{today:null},lastConfirmed:null});
  expect(birthdayView(s,date,now+300000,'FAILED').lastConfirmed).toBeNull();expect(assessBirthdaySource(snapshot(),'2026-11-04',now+300000,true).lastConfirmed).toBeNull();
  for(const stamp of ['invalid',new Date(now+900000).toISOString()]){s.dobSync!.todayCheck!.confirmedAt=stamp;s.birthdays=snapshot().birthdays;expect(assessBirthdaySource(s,date,now,true).lastConfirmed).toBeNull();}
  const before=snapshot(),after=snapshot();after.birthdays=[];after.upcomingBirthdays=[];after.retained=true;after.dobSync!.todayCheck!.status='FAILED';after.dobSync!.todayCheck!.lastAttemptAt=new Date(now+300000).toISOString();expect(newerBirthday(before,after,date)?.birthdays).toEqual([]);expect(newerBirthday(after,before,date)?.birthdays).toEqual([]);expect(chooseBirthdayProjection(before,after).birthdays).toEqual([]);expect(chooseBirthdayProjection(after,before).birthdays).toEqual([]);
 });
 it.each(['house','staff'])('%s screen failure marks retained names and counts independently, and a new canonical withdrawal wins',()=>{
  const before=overviewOperationalFixture({date,asOf:at});before.calendarDate=date;before.context.data={...before.context.data!,birthdayDate:date,birthdays:1,birthdayNames:[name],birthdayActive:true,birthdayEvidence:{state:'CURRENT',asOf:at,detail:'Confirmed'}};
  const retained=retainOverviewDisplay(before,before,date,now+300000,true);expect(retained.context.data).toMatchObject({birthdays:null,birthdayActive:true,birthdayLastConfirmed:{today:1,asOf:at},birthdayLastConfirmedNames:[name],birthdayEvidence:{state:'LAST_CONFIRMED',asOf:at}});
  const expired=currentOverviewGuestFacts(retained,date,now+600001);expect(expired.context.data?.birthdayActive).toBe(false);expect(expired.context.data?.birthdays).toBeNull();expect(expired.context.data?.birthdayEvidence?.detail).toContain('expired');
  const withdrawn=structuredClone(retained);withdrawn.context.data!.birthdayLastConfirmed=undefined;withdrawn.context.data!.birthdayLastConfirmedNames=[];withdrawn.context.data!.birthdayNames=[];withdrawn.context.data!.birthdayActive=false;Object.assign(withdrawn.context.data!,{birthdayCheckAttemptAt:new Date(now+300000).toISOString()});expect(retainOverviewDisplay(before,withdrawn,date,now+300000).context.data?.birthdayLastConfirmedNames).toEqual([]);
 });
});
