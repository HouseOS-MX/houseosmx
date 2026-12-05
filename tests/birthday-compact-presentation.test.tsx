import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {BookedStayBirthdays} from '@/components/BookedStayBirthdays';
import {TodayBirthdayProgramming} from '@/components/TodayBirthdayProgramming';
import {TomorrowLookAhead} from '@/components/TomorrowLookAheadBridge';
import type {BookedBirthday} from '@/domain/booked-birthdays';
import {bookedBirthdayRows} from '@/domain/booked-birthdays';
import {TodayContextPanel} from '@/components/HouseTodayPanels';

const date='2026-11-06',stamp='2026-11-06T18:00:00.000Z';
const rows:BookedBirthday[]=[['today','2026-11-06',0,'In house'],['tomorrow','2026-11-07',1,'Expected'],['later','2026-11-09',3,'Arriving']].map(([id,day,offset,status])=>({date,reservationID:'SYN-R-'+id,guestID:'SYN-G-'+id,guestName:'Synthetic '+id,birthdayDate:String(day),birthdayInDays:Number(offset),checkIn:date,checkOut:'2026-11-12',stayStatus:status as BookedBirthday['stayStatus'],confirmedAt:stamp,reservationConfirmedAt:stamp}));
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(stamp)});afterEach(()=>vi.useRealTimers());
const markup=(element:React.ReactElement)=>renderToStaticMarkup(element);

for(const state of ['EXPIRED','LAST_CONFIRMED'])for(const count of [0,3])it(`does not present the previous ${count} as current in ${state} Programming`,()=>{
 const html=markup(<TodayBirthdayProgramming date={date} count={count} state={state} confirmedAt={stamp} names={['Synthetic retained name']}/>);
 expect(html).toContain('In-house birthdays today: unknown');expect(html).toContain(`Last confirmed in-house birthdays today: ${count}`);expect(html).toContain('Synthetic retained name');
});

it('uses one compact date and status per guest, including expected arrivals',()=>{
 const html=markup(<BookedStayBirthdays rows={rows} date={date}/>),visible=html.split('<details')[0].replace(/<[^>]*>/g,'');
 expect(visible).toContain('Synthetic today · Today · In house');
 expect(visible).toContain('Tomorrow · Expected');expect(visible).toContain('Nov 9 · Arriving');
 expect(visible).not.toContain('Confirmed');expect(visible).not.toContain('>2026-11-09<');
 expect(html).toContain('<summary>Birthday details</summary>');expect(html).toContain(`dateTime="${stamp}"`);
});
it.each([true,false])('keeps expired/failed names explicitly last confirmed without renewing evidence (failed=%s)',failed=>{
 vi.setSystemTime(Date.parse(stamp)+(failed?300000:600001));const before=structuredClone(rows),html=markup(<BookedStayBirthdays rows={rows} date={date} failed={failed}/>);
 expect(html.split('<details')[0]).toContain('Last confirmed · current status unconfirmed');expect(html).toContain(stamp);expect(html).toContain('Synthetic tomorrow');expect(rows).toEqual(before);expect(bookedBirthdayRows(rows,date,Date.now(),failed).every(r=>r.phase==='LAST_CONFIRMED')).toBe(true);
});
it('deduplicates identical guest/date/status display rows while retaining reservation confirmations',()=>{
 const html=markup(<BookedStayBirthdays rows={[rows[0],{...rows[0],reservationID:'SYN-EXTENSION'}]} date={date}/>);
 expect(html.match(/data-booked-birthday-row=/g)).toHaveLength(1);expect(html.split('data-booked-birthday-confirmations')[1].match(/Synthetic today/g)).toHaveLength(2);
});
it('keeps missing and wrong-date evidence unknown instead of adding a birthday',()=>{
 expect(markup(<BookedStayBirthdays rows={[]} date={date}/>)).toContain('missing or unavailable DOBs remain unknown');expect(markup(<BookedStayBirthdays rows={rows} date='2026-11-07'/>)).not.toContain('Synthetic');
});
it.each(['house','staff','frontdesk'])('keeps names/counts, concise coverage and original evidence in %s Context details',surface=>{
 const evidence={turnovers:null,awaitingVerification:null,birthdays:1,bookedBirthdays:rows,birthdayDate:date,birthdayEvidence:{state:'CURRENT' as const,asOf:stamp,detail:'Partial DOB coverage; confirmed positives only. Canonical saved source explanation.'}};
 const html=markup(<TodayContextPanel compactBirthday canonicalEvidence={surface!=='frontdesk'} operatingDate={date} birthdayCalendarDate={date} pms={null} pmsFailed={false} weather={null} weatherFailed={false} guestIntel={null} guestIntelFailed={false} workQueue={null} workQueueAttempted={false} workState={{}} blockedUnitIDs={new Set()} evidence={evidence}/>);
 const visible=html.split('<details')[0].replace(/<[^>]*>/g,'');expect(visible).not.toContain('In-house birthdays today: 1');expect(html).toContain('In-house birthdays today: 1');expect(visible).toContain('Synthetic tomorrow');expect(visible).not.toContain('Partial DOB coverage');expect(visible).not.toContain('confirmed Nov');expect(html.indexOf('data-birthday-freshness')).toBeGreaterThan(html.indexOf('<summary>Birthday details</summary>'));expect(visible).not.toContain('Canonical saved source explanation');expect(visible).not.toContain('unidentified guest positions');expect(html).toContain('Canonical saved source explanation');expect(html.match(/data-birthday-freshness=/g)).toHaveLength(1);expect(html).toContain(stamp);
});
it('shows each Programming birthday once when tomorrow look-ahead has the same guest',()=>{
 const guest={guestName:rows[1].guestName,guestID:rows[1].guestID,reservationID:rows[1].reservationID,checkIn:date,checkOut:rows[1].checkOut,birthdayDate:rows[1].birthdayDate,birthdayInDays:1};
 const html=markup(<><TodayBirthdayProgramming date={date} count={1} state='CURRENT' confirmedAt={stamp} bookedBirthdays={rows}/><TomorrowLookAhead birthdayEntriesShownElsewhere baseDate={date} guestFailed={false} guestIntel={{ok:true,date,upcomingBirthdays:[guest]}} projection={{date:'2026-11-07',items:[],birthdays:1,birthdayNames:[guest.guestName]}}/></>);
 const visible=html.replace(/<details[\s\S]*?<\/details>/g,'').replace(/<[^>]*>/g,'');expect(visible.match(/Synthetic tomorrow/g)).toHaveLength(1);expect(visible).toContain('Tomorrow · Expected');expect(visible).not.toContain('no birthday');expect(html).toContain('In-house birthdays today: 1');
});
it('retains the standalone look-ahead birthday presentation when no shared list exists',()=>{
 const html=markup(<TomorrowLookAhead baseDate={date} guestFailed={false} guestIntel={null} projection={{date:'2026-11-07',items:[],birthdays:1,birthdayNames:['Synthetic tomorrow']}}/>);expect(html).toContain('Synthetic tomorrow');
});
