import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {BookedStayBirthdays,BookedBirthdayConfirmations} from '@/components/BookedStayBirthdays';
import {TodayContextPanel} from '@/components/HouseTodayPanels';
import {TodayBirthdayProgramming} from '@/components/TodayBirthdayProgramming';
import {FrontDeskDobCoverage} from '@/components/FrontDeskDobCoverage';
import {birthdayView} from '@/domain/front-desk-birthdays';
import {assessBirthdaySource} from '@/domain/birthday-source';
import type {BookedBirthday} from '@/domain/booked-birthdays';

const access=vi.hoisted(()=>({allowed:true}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'SYN-OWNER',role:'Owner'},profile:{permissions:access.allowed?'ALL':[],properties:['8335835769864192']},verification:'AUTHENTICATED'})}));
const date='2026-11-09',stamp='2026-11-09T18:00:00.000Z';
const row=(extra:Partial<BookedBirthday>={}):BookedBirthday=>({date,reservationID:'SYN-R',guestID:'SYN-G',guestName:'Synthetic Expected Guest',birthdayDate:date,birthdayInDays:0,checkIn:'2026-11-08',checkOut:'2026-11-12',stayStatus:'Expected',confirmedAt:stamp,reservationConfirmedAt:stamp,...extra});
const html=(rows:BookedBirthday[],failed=false)=>renderToStaticMarkup(<BookedBirthdayConfirmations rows={rows} date={date} failed={failed}/>);
const table=(markup:string)=>markup.match(/<table[\s\S]*?<\/table>/)?.[0]??'';
beforeEach(()=>{access.allowed=true;vi.useFakeTimers();vi.setSystemTime(stamp);vi.stubGlobal('fetch',vi.fn())});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()});

it('shows the four requested columns with exact saved dates and original confirmation',()=>{
 const rows=[row()],before=structuredClone(rows),markup=html(rows),shown=table(markup);
 expect(shown.match(/<th\b[^>]*>[\s\S]*?<\/th>/g)?.map(s=>s.replace(/<[^>]*>/g,''))).toEqual(['Guest name','Birthday date','Check-in date','Check-out date']);
 for(const value of ['Synthetic Expected Guest',date,'2026-11-08','2026-11-12',stamp])expect(shown).toContain(value);
 expect(shown).toContain('Expected');expect(shown).toContain('scope="col"');expect(rows).toEqual(before);expect(fetch).not.toHaveBeenCalled();
});
it.each(['checkIn','checkOut'] as const)('does not substitute another date for missing %s',field=>{
 const shown=table(html([row({[field]:''})]));expect(shown).toContain('Unavailable');expect(shown.match(new RegExp(`dateTime="${date}"`,'g'))).toHaveLength(1);
});
it.each(['',null,undefined,'not-a-date','2026-02-30','2026-13-01','2026-11-08T18:00:00Z'])('marks unavailable or noncanonical saved stay dates as Unavailable (%s)',value=>{
 const shown=table(html([row({checkIn:value as string,checkOut:value as string})]));expect(shown.match(/Unavailable/g)).toHaveLength(2);
});
it.each(['failed','retained','expired'])('preserves %s labels and original evidence in the table',state=>{
 if(state==='expired')vi.setSystemTime(Date.parse(stamp)+600001);
 const shown=table(html([row({retained:state==='retained'})],state==='failed'));expect(shown).toContain('Last confirmed; current status unconfirmed');expect(shown).toContain(`dateTime="${stamp}"`);expect(shown).toContain('2026-11-08');
});
it('preserves separate reservation rows and dates for the same guest',()=>{
 const shown=table(html([row(),row({reservationID:'SYN-EXT',checkIn:'2026-11-09',checkOut:'2026-11-15'})]));expect(shown.match(/Synthetic Expected Guest/g)).toHaveLength(2);expect(shown).toContain('2026-11-15');
});
it('keeps empty/withdrawn, wrong-date and future-confirmation evidence excluded',()=>{
 expect(table(html([]))).toBe('');expect(table(html([row({date:'2026-11-08'})]))).toBe('');expect(table(html([row({confirmedAt:'2026-11-09T18:01:00Z'})]))).toBe('');
});
it.each(['checked_out','cancelled','no_show'])('keeps %s presence out of the table',status=>{
 const shown=renderToStaticMarkup(<BookedBirthdayConfirmations rows={[row()]} date={date} presence={{date,asOf:stamp,stays:[{reservationID:'SYN-R',status,checkIn:'2026-11-08',checkOut:'2026-11-12'}]}}/>);expect(shown).not.toContain('Synthetic Expected Guest');expect(table(shown)).toBe('');
});
it('keeps the default list compact and the new table inside its existing Details only',()=>{
 const markup=renderToStaticMarkup(<BookedStayBirthdays rows={[row()]} date={date}/>),compact=markup.split('<details')[0];expect(compact).toContain('Synthetic Expected Guest');expect(compact).not.toContain('Check-in date');expect(compact).not.toContain('2026-11-08');expect(table(markup)).toContain('2026-11-08');
});
for(const surface of ['house','staff','frontdesk','programming'])it(`${surface} caller exposes saved table only through Birthday details and honors access`,()=>{
 const rows=[row()],snap={ok:true,date,birthdays:[],upcomingBirthdays:[],bookedBirthdays:rows,birthdayHorizonDays:7,dobSync:{status:'PARTIAL' as const,lastConfirmedAt:stamp,todayCheck:{date,status:'COMPLETE' as const,confirmedAt:stamp,lastAttemptAt:stamp,partialCoverage:true}}};
 const source={...birthdayView(snap,date,Date.now()),refreshFailed:false,coverage:{phase:'UNAVAILABLE',value:null,message:'Unavailable'}},assessment=assessBirthdaySource(snap,date,Date.now());
 const render=(allowed:boolean)=>renderToStaticMarkup(surface==='programming'?<TodayBirthdayProgramming date={date} count={0} state='CURRENT' confirmedAt={stamp} bookedBirthdays={allowed?rows:undefined}/>:<TodayContextPanel compactBirthday canonicalEvidence={surface!=='frontdesk'} birthdayAllowed={allowed} operatingDate={date} birthdayCalendarDate={date} pms={null} pmsFailed={false} weather={null} weatherFailed={false} guestIntel={null} guestIntelFailed={false} workQueue={null} workQueueAttempted={false} workState={{}} blockedUnitIDs={new Set()} birthdayAssessment={assessment} evidence={{birthdays:0,bookedBirthdays:rows,birthdayDate:date,turnovers:0,awaitingVerification:0,birthdayEvidence:{state:'CURRENT',asOf:stamp,detail:'Partial DOB coverage'}}} frontDeskBirthdayCoverage={surface==='frontdesk'?renderer=><FrontDeskDobCoverage compact source={source} calendarDate={date} render={renderer}/>:undefined}/>);
 const markup=render(true);expect(markup.split('<details')[0]).not.toContain('<table');expect(table(markup)).toContain('Check-out date');expect(table(markup)).toContain('2026-11-12');
 access.allowed=false;expect(render(false)).not.toContain('Synthetic Expected Guest');expect(table(render(false))).toBe('');expect(fetch).not.toHaveBeenCalled();
});
