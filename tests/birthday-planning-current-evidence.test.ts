import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {birthdayPlanningCurrent,birthdayPlanningEvidence} from '@/domain/guest-moment-list';
import type {BirthdaySnapshot} from '@/domain/front-desk-birthdays';
const date='2026-11-16',at=date+'T18:00:00Z',old=date+'T17:00:00Z';
const guest=(days=0)=>({reservationID:'SYN-R-'+days,guestID:'SYN-G-'+days,guestName:'Synthetic '+days,status:'checked_in',checkIn:'2026-11-14',checkOut:'2026-11-25',birthDate:'1990-11-'+String(16+days),birthdayToday:days===0,birthdayDate:'2026-11-'+String(16+days),birthdayInDays:days,balance:null,currency:null,stayCount:null,returning:null,lastStayDate:null,nationalityCode:null,nationalityName:null});
function source():BirthdaySnapshot {const rows=[guest(),guest(1)];return{ok:true,date,birthdayHorizonDays:7,birthdays:[guest()],upcomingBirthdays:rows,retained:true,dobSync:{status:'PARTIAL',lastConfirmedAt:at,horizonConfirmedAt:old,todayCheck:{date,lastAttemptAt:at,confirmedAt:at,status:'COMPLETE',partialCoverage:true,scope:'VERIFIED_CURRENT_GUESTS'}},bookedBirthdays:[...rows,guest(4)].map(g=>({...g,date,stayStatus:'In house' as const,confirmedAt:old,reservationConfirmedAt:old,retained:true}))};}
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(date+'T18:01:00Z')});afterEach(()=>vi.useRealTimers());
it('qualifies exact verified current guests despite older booked evidence and retained transport delivery',()=>{const s=source(),before=JSON.stringify(s);expect([guest(),guest(1)].map(g=>birthdayPlanningCurrent(s,g))).toEqual([true,true]);expect(birthdayPlanningCurrent(s,guest(4))).toBe(false);expect(JSON.stringify(s)).toBe(before)});
it('qualifies a future row only with its own fresh DOB and confirmed checked-in stay',()=>{const s=source(),row=s.bookedBirthdays![2];row.retained=false;row.confirmedAt=at;row.reservationConfirmedAt=at;expect(birthdayPlanningCurrent(s,guest(4))).toBe(true);row.reservationConfirmedAt=old;expect(birthdayPlanningCurrent(s,guest(4))).toBe(false)});
it.each(['expired','failed','incomplete','wrong-date','wrong-identity','checked-out','not-in-horizon'])('rejects %s current evidence without renewing it from another row',scenario=>{const s=source();let g=guest();if(scenario==='expired')s.dobSync!.todayCheck!.confirmedAt=old;if(scenario==='failed')s.dobSync!.todayCheck!.status='FAILED';if(scenario==='incomplete')s.dobSync!.todayCheck!.status='INCOMPLETE';if(scenario==='wrong-date')s.date='2026-11-15';if(scenario==='wrong-identity')g={...g,guestID:'SYN-OTHER'};if(scenario==='checked-out')s.birthdayPresence={date,asOf:at,stays:[{reservationID:g.reservationID,status:'checked_out',checkIn:g.checkIn,checkOut:g.checkOut}]};if(scenario==='not-in-horizon')s.birthdayHorizonDays=-1;expect(birthdayPlanningCurrent(s,g)).toBe(false)});
it('accepts a confirmed arrival for drafting only and rejects cancellation or an expired booking',()=>{
 const s=source(),g={...guest(1),checkIn:date,status:'confirmed'};
 s.upcomingBirthdays=[g];s.bookedBirthdays=[];
 expect(birthdayPlanningEvidence(s,g,Date.now(),'pre-arrival')?.guest.status).toBe('confirmed');
 expect(birthdayPlanningCurrent(s,g)).toBe(false);
 s.birthdayPresence={date,asOf:at,stays:[{reservationID:g.reservationID,status:'cancelled',checkIn:date,checkOut:g.checkOut}]};
 expect(birthdayPlanningEvidence(s,g,Date.now(),'pre-arrival')).toBeNull();
 delete s.birthdayPresence;s.dobSync!.todayCheck!.confirmedAt=old;
 expect(birthdayPlanningEvidence(s,g,Date.now(),'pre-arrival')).toBeNull();
 s.bookedBirthdays=[{...g,guestID:g.guestID!,date,stayStatus:'Arriving',reservationStatus:'confirmed',confirmedAt:old,reservationConfirmedAt:at}];
 expect(birthdayPlanningEvidence(s,g,Date.now(),'pre-arrival')?.observedAt).toBe(old);
 expect(birthdayPlanningCurrent(s,g)).toBe(false);
 s.bookedBirthdays[0].reservationStatus='not_confirmed';
 expect(birthdayPlanningEvidence(s,g,Date.now(),'pre-arrival')).toBeNull();
});
it('blocks a forged identity even on a fresh legacy horizon snapshot',()=>{const s={...source(),retained:false,bookedBirthdays:undefined,dobSync:{status:'COMPLETE' as const,lastConfirmedAt:at}};expect(birthdayPlanningCurrent(s,{...guest(),guestID:'SYN-OTHER'})).toBe(false)});
