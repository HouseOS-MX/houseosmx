import {afterEach,expect,it,vi} from 'vitest';
import {birthdayPlanningCurrent,guestMomentList} from '@/domain/guest-moment-list';
import type {BirthdaySnapshot} from '@/domain/front-desk-birthdays';
import type {GuestMomentRecord} from '@/domain/guest-moments';
const date='2026-11-04';
const guest=(id='CURRENT',days=0)=>({reservationID:'SYN-R-'+id,guestID:'SYN-G-'+id,guestName:'Synthetic '+id,status:'checked_in',checkIn:'2026-11-01',checkOut:'2026-11-10',birthdayDate:days===0?date:`2026-11-${String(4+days).padStart(2,'0')}`,birthdayInDays:days});
const saved=(g=guest()):GuestMomentRecord=>({...g,key:g.reservationID+':'+g.guestID,kind:'BIRTHDAY',operatingDate:date,createdAt:date+'T12:00:00Z',status:'OBSERVING',observations:[],personalizationRetention:'ALLOWED'});
const source=(rows=[guest()])=>({ok:true,date,birthdays:rows.filter(g=>g.birthdayInDays===0),upcomingBirthdays:rows,birthdayHorizonDays:7}) as BirthdaySnapshot;
it('shows the existing seven-day planning horizon without widening the Bar list',()=>{const s=source([guest('DAY4',4),guest('DAY7',7),guest('DAY8',8)]);expect(guestMomentList(s,[],date,'FRONT_DESK').current.map(g=>g.birthdayInDays)).toEqual([4,7]);expect(guestMomentList(s,[],date,'BAR').current).toEqual([])});
it('uses per-guest booked evidence without stamping a retained future birthday current from a new today check',()=>{
 vi.useFakeTimers();vi.setSystemTime(date+'T18:01:00Z');const g=guest('DAY4',4),s={...source([]),dobSync:{status:'COMPLETE' as const,lastConfirmedAt:date+'T18:00:00Z'},bookedBirthdays:[{...g,date,guestID:g.guestID!,birthdayDate:g.birthdayDate!,stayStatus:'In house' as const,confirmedAt:date+'T17:00:00Z',reservationConfirmedAt:date+'T18:00:00Z'}]};
 expect(guestMomentList(s,[],date,'FRONT_DESK').current).toHaveLength(1);expect(birthdayPlanningCurrent(s,g)).toBe(false);s.bookedBirthdays[0].confirmedAt=date+'T18:00:00Z';expect(birthdayPlanningCurrent(s,g)).toBe(true);expect(birthdayPlanningCurrent(s,{...g,guestID:'OTHER'})).toBe(false);
});
afterEach(()=>vi.useRealTimers());
it('does not promote an old unfinished saved record despite its previously checked-in source facts',()=>{
 const old={...saved(guest('OLD')),birthdayDate:'2026-10-29',sourceFacts:{...guest('OLD'),source:'CLOUDBEDS',capturedAt:'2026-10-28T12:00:00Z',birthdayDate:'2026-10-29',birthdayInDays:1}} as GuestMomentRecord;
 const bytes=JSON.stringify(old),r=guestMomentList(source(),[old],date,'FRONT_DESK');expect(r.current.map(g=>g.guestID)).toEqual(['SYN-G-CURRENT']);expect(r.history).toEqual([old]);expect(JSON.stringify(old)).toBe(bytes);expect(old.completion).toBeUndefined();
});
it('keeps a matching current birthday and unfinished canonical record out of historical-only membership',()=>{
 const r=saved();expect(guestMomentList(source(),[r],date,'FRONT_DESK')).toEqual({current:[guest()],history:[]});
});
it('retains a completed disposition even when the birthday remains in the current source',()=>{
 const r={...saved(),completion:{disposition:'COMPLETED',completedAt:date+'T13:00:00Z',completedBy:'Synthetic'},status:'COMPLETED'} as GuestMomentRecord;
 const list=guestMomentList(source(),[r],date,'FRONT_DESK');expect(list.current).toHaveLength(1);expect(list.history).toEqual([r]);
});
it.each(['checked_out','cancelled','canceled','no_show'])('excludes explicit %s membership without changing a saved disposition',status=>{
 const r=saved();const list=guestMomentList(source([{...guest(),status}]),[r],date,'FRONT_DESK');expect(list.current).toEqual([]);expect(list.history).toEqual([r]);expect(r.status).toBe('OBSERVING');
});
it('uses an already-saved newer membership exclusion and preserves its history',()=>{
 vi.useFakeTimers();vi.setSystemTime(Date.parse(date+'T14:00:00Z'));const s=source();s.birthdayPresence={date,asOf:date+'T13:59:00Z',stays:[{reservationID:guest().reservationID,status:'checked_out',checkIn:guest().checkIn,checkOut:date}]};
 const r=saved(),before=JSON.stringify(s);expect(guestMomentList(s,[r],date,'FRONT_DESK').current).toEqual([]);expect(guestMomentList(s,[r],date,'FRONT_DESK').history).toEqual([r]);expect(JSON.stringify(s)).toBe(before);
});
it('keeps source-confirmed arrivals, tomorrow and day-three Front Desk birthdays visible',()=>{
 const rows=[guest('DAY3',3),guest('TOMORROW',1),{...guest('ARRIVAL'),status:'confirmed',checkIn:date}];expect(guestMomentList(source(rows),[],date,'FRONT_DESK').current.map(g=>g.guestID)).toEqual(['SYN-G-ARRIVAL','SYN-G-TOMORROW','SYN-G-DAY3']);
});
it('preserves the Bar in-house today/tomorrow restriction without losing saved history',()=>{
 const rows=[guest('TODAY'),guest('TOMORROW',1),guest('DAY3',3),{...guest('ARRIVAL'),status:'confirmed'}],records=rows.map(saved);
 const list=guestMomentList(source(rows),records,date,'BAR');expect(list.current.map(g=>g.guestID)).toEqual(['SYN-G-TODAY','SYN-G-TOMORROW']);expect(list.history.map(r=>r.guestID).sort()).toEqual(['SYN-G-ARRIVAL','SYN-G-DAY3']);
});
it.each([null,undefined])('keeps saved records in history when source is %s, never as current fallback',s=>{const r=saved();expect(guestMomentList(s,[r],date,'FRONT_DESK')).toEqual({current:[],history:[r]})});
it('does not call a prior-calendar-date row current or reuse its stale relative day',()=>{
 const s=source(),r=saved();s.date='2026-11-03';expect(guestMomentList(s,[r],date,'FRONT_DESK').current).toEqual([]);
 const g={...guest(),birthdayDate:'2026-10-29',birthdayInDays:0};expect(guestMomentList(source([g]),[saved(g)],date,'FRONT_DESK').current).toEqual([]);
});
it('does not match a retained past birthday to this year by record key alone',()=>{
 const r={...saved(),birthdayDate:'2025-11-04'};expect(guestMomentList(source(),[r],date,'FRONT_DESK').history).toEqual([r]);
});
it('uses existing exact-ID stay continuity rather than matching names',()=>{
 const g=guest(),r={...saved(),reservationID:'SYN-ADJACENT',key:'SYN-ADJACENT:'+g.guestID,sourceFacts:{...g,source:'CLOUDBEDS',capturedAt:date+'T12:00:00Z'}} as GuestMomentRecord;
 expect(guestMomentList(source(),[r],date,'FRONT_DESK').history).toEqual([]);
 const other={...r,guestID:'DIFFERENT-ID'};expect(guestMomentList(source(),[other],date,'FRONT_DESK').history).toEqual([other]);
});
