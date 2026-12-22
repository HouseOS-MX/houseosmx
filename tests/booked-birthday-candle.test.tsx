import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {TodayContextPanel} from '@/components/HouseTodayPanels';
import {FrontDeskDobCoverage} from '@/components/FrontDeskDobCoverage';
import {birthdayView,type BirthdaySnapshot} from '@/domain/front-desk-birthdays';
import {assessBirthdaySource} from '@/domain/birthday-source';
import {projectBirthdayPresence} from '@/domain/birthday-presence';
import type {BookedBirthday} from '@/domain/booked-birthdays';
import flameStyles from '@/components/BirthdayCoverageBridge.module.css';

const access=vi.hoisted(()=>({verification:'AUTHENTICATED',permissions:'ALL' as 'ALL'|string[],properties:['8335835769864192']}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'SYN-OWNER',role:'Owner'},profile:{permissions:access.permissions,properties:access.properties},verification:access.verification})}));
const date='2026-11-09',stamp='2026-11-09T18:00:00.000Z';
const coverage={expectedGuests:99,dobKnown:82,dobUnknown:17,dobCoverageStatus:'AVAILABLE' as const,coveragePct:83,populationComplete:false,populationAsOf:stamp,dobEvidenceAsOf:stamp};
const row=(stayStatus:BookedBirthday['stayStatus']='Expected'):BookedBirthday=>({date,reservationID:'SYN-R',guestID:'SYN-G',guestName:'Synthetic Today Guest',birthdayDate:date,birthdayInDays:0,checkIn:date,checkOut:'2026-11-12',stayStatus,confirmedAt:stamp,reservationConfirmedAt:stamp});
const snapshot=(rows:BookedBirthday[]):BirthdaySnapshot=>({ok:true,date,birthdays:[],upcomingBirthdays:[],bookedBirthdays:rows,birthdayHorizonDays:7,dobSync:{status:'PARTIAL',lastConfirmedAt:stamp,todayCheck:{date,status:'COMPLETE',scope:'VERIFIED_CURRENT_GUESTS',lastAttemptAt:stamp,confirmedAt:stamp,partialCoverage:true,birthdays:[]}}});
const base={operatingDate:date,pms:null,pmsFailed:false,weather:null,weatherFailed:false,guestIntel:null,guestIntelFailed:false,workQueue:null,workQueueAttempted:false,workState:{},blockedUnitIDs:new Set<string>()};
function render(surface:string,rows:BookedBirthday[],{failed=false,calendarDate=date,allowed=true,legacyActive=false,verificationNames=[]}:{verificationNames?:string[];failed?:boolean;calendarDate?:string;allowed?:boolean;legacyActive?:boolean}={}){
 const value={...snapshot(rows),birthdayVerification:verificationNames},assessment=assessBirthdaySource(value,calendarDate,Date.now(),failed);
 const source={...birthdayView(value,calendarDate,Date.now(),failed?'FAILED':'SUCCESS'),refreshFailed:failed,coverage:{phase:'INCOMPLETE',value:coverage,message:'Partial DOB coverage'}};
 return renderToStaticMarkup(<TodayContextPanel {...base} compactBirthday canonicalEvidence={surface!=='frontdesk'} birthdayCalendarDate={calendarDate} birthdayAllowed={allowed} birthdayVerification={verificationNames} bookedBirthdayFailed={failed} birthdayAssessment={surface==='frontdesk'?assessment:undefined} birthdayPhase={failed?'LAST_CONFIRMED':undefined} evidence={{birthdays:0,birthdayActive:legacyActive,bookedBirthdays:rows,birthdayDate:calendarDate,turnovers:0,awaitingVerification:0,birthdayEvidence:{state:failed?'LAST_CONFIRMED':'CURRENT',asOf:stamp,detail:'Partial DOB coverage'},dobCoverage:coverage}} frontDeskBirthdayCoverage={surface==='frontdesk'?renderer=><FrontDeskDobCoverage compact source={source as never} calendarDate={calendarDate} render={renderer}/>:undefined}/>);
}
const flames=(html:string)=>html.split(`class="${flameStyles.flame}"`).length-1;
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(stamp);access.verification='AUTHENTICATED';access.permissions='ALL';access.properties=['8335835769864192'];vi.stubGlobal('fetch',vi.fn())});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()});

for(const surface of ['house','staff','frontdesk']){
 for(const status of ['Expected','Arriving','In house'] as const)it(`${surface}: lights today's ${status} booked birthday with zero verified in-house birthdays`,()=>{
  const rows=[row(status)],before=structuredClone(rows),html=render(surface,rows);
  expect(html).toContain('data-dob-coverage-band="LOW"');expect(html).toContain('82.8%');
  expect(html).toContain('Synthetic Today Guest');expect(html).toContain(status==='Arriving'?'birthday today</time>':'Today</time>');expect(html).toContain('In-house birthdays today: 0');expect(html).toContain(status);expect(flames(html)).toBe(1);expect(rows).toEqual(before);expect(fetch).not.toHaveBeenCalled();
 });
 it.each(['Expected','Arriving','In house'] as const)(`${surface}: lights an upcoming booked birthday for %s`,status=>{
  const tomorrow={...row(status),birthdayDate:'2026-11-10',birthdayInDays:1};
  const html=render(surface,[tomorrow]);
  expect(html).toContain(status==='Arriving'?'birthday tomorrow</time>':'Tomorrow</time>');expect(html).toContain('In-house birthdays today: 0');expect(flames(html)).toBe(1);
 });
 it(`${surface}: includes the departure day and excludes a birthday after the stay`,()=>{
  expect(flames(render(surface,[{...row(),birthdayDate:'2026-11-12',birthdayInDays:3}]))).toBe(1);
  expect(flames(render(surface,[{...row(),birthdayDate:'2026-11-13',birthdayInDays:4}]))).toBe(0);
 });
 it.each(['failed','retained','expired'])(`${surface}: keeps %s names Last confirmed and honors the original candle expiry`,mode=>{
  if(mode==='expired')vi.setSystemTime(Date.parse(stamp)+600001);
  const html=render(surface,[{...row(),retained:mode==='retained'}],{failed:mode==='failed'});expect(html).toContain('Synthetic Today Guest');expect(html).toContain('Last confirmed · current status unconfirmed');expect(flames(html)).toBe(mode==='expired'?0:1);
 });
 it(`${surface}: honors the original ten-minute boundary`,()=>{vi.setSystemTime(Date.parse(stamp)+600000);expect(flames(render(surface,[row()]))).toBe(1);vi.setSystemTime(Date.parse(stamp)+600001);expect(flames(render(surface,[row()]))).toBe(0)});
 it('counts booked birthdays once and distinguishes an earlier confirmation on '+surface,()=>{
  const arrived={...row('In house'),birthdayDate:'2026-11-10',birthdayInDays:1};
  const due={...row('Arriving'),guestID:'second',guestName:'Synthetic arrival',birthdayDate:'2026-11-10',birthdayInDays:1,confirmedAt:'2026-11-09T14:00:00Z'};
  const html=render(surface,[arrived,due]);
  expect(html).toContain('2 birthdays during booked stays');
  expect(html).toContain('Last confirmed · current status unconfirmed');
  expect(html).toContain('Arrives today');
  expect(html).toContain('In-house birthdays today: 0');
 });
 it('lights the verification reminder on '+surface+' while the upcoming stay needs reconfirmation',()=>{
  vi.setSystemTime(Date.parse(stamp)+600001);
  const html=render(surface,[{...row('Arriving'),birthdayDate:'2026-11-10',birthdayInDays:1}],{verificationNames:['Synthetic Brief Guest']});
  expect(html).toContain('Birthday today to verify');expect(html).toContain('Verify guest profile');
  expect(html).toContain('Arrives today');expect(html).toContain('Last confirmed · current status unconfirmed');expect(flames(html)).toBe(1);
 });
 it.each(['checked_out','cancelled','no_show'])(`${surface}: preserves %s exclusion`,status=>{
  const projected=projectBirthdayPresence(snapshot([row()]),{date,asOf:stamp,stays:[{reservationID:'SYN-R',status,checkIn:date,checkOut:'2026-11-12'}]});const html=render(surface,projected.bookedBirthdays??[]);expect(html).not.toContain('Synthetic Today Guest');expect(flames(html)).toBe(0);
 });
 it(`${surface}: empty/withdrawn eligible evidence cannot be restored by a previous count signal`,()=>{const html=render(surface,[],{legacyActive:true});expect(html).not.toContain('Synthetic Today Guest');expect(flames(html)).toBe(0)});
 it(`${surface}: wrong date and future-dated confirmation cannot light`,()=>{expect(flames(render(surface,[row()],{calendarDate:'2026-11-10'}))).toBe(0);expect(flames(render(surface,[{...row(),confirmedAt:'2026-11-09T18:00:01.000Z'}]))).toBe(0)});
 it(`${surface}: duplicate source rows produce one candle`,()=>{const html=render(surface,[row(),{...row(),reservationID:'SYN-EXTENSION'}]);expect(flames(html)).toBe(1);expect(html.match(/data-booked-birthday-row=/g)).toHaveLength(1)});
 it(`${surface}: restricted birthday presentation has no candle`,()=>{if(surface==='frontdesk')access.permissions=[];expect(flames(render(surface,[row()],{allowed:false}))).toBe(0)});
}
it.each(['property','permissions','session'])('Front Desk rejects stale authorized birthday props after %s loss',loss=>{if(loss==='property')access.properties=['OTHER'];if(loss==='permissions')access.permissions=[];if(loss==='session')access.verification='UNAVAILABLE';expect(flames(render('frontdesk',[row()]))).toBe(0);expect(fetch).not.toHaveBeenCalled()});
