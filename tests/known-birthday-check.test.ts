import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {dobGuest,dobSnapshot,date,at} from './fixtures/dob-population';
import {checkKnownBirthdays,publishedBirthdaySource} from '@/server/known-birthday-check';
import {projectBookedBirthdays} from '@/server/booked-birthday-projection';
import {bookedBirthdayRows} from '@/domain/booked-birthdays';
const fields=vi.hoisted(()=>vi.fn());
vi.mock('@/server/house-store',()=>({readSharedDocumentFieldsMany:fields}));
const savedAt=date+'T12:15:00Z',property='8335835769864192',tomorrow='2026-10-04';
const guest=dobGuest('arrival',null,{status:'confirmed'});
const published={...guest,birthDate:'1999-10-04',birthdayDate:tomorrow};
const brief={rows:[published],at:savedAt};
const profile=vi.fn();
function setup(){
 const snap=dobSnapshot([dobGuest('local','1995-10-04')]);
 snap.roster.verifiedMembershipGuestKeys=[JSON.stringify(['r-local','g:local'])];
 snap.roster.membershipObservedAt=at;
 snap.roster.observedAtByGuest={'g:local':at};
 Object.assign(snap.birthdays,{membershipObservedAt:at,guests:[{...guest}],evidence:{'g:arrival':'UNCONFIRMED'}});
 return snap;
}
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(at);
 vi.stubEnv('CLOUDBEDS_API_KEY','synthetic');vi.stubGlobal('fetch',profile);profile.mockReset();
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();vi.unstubAllGlobals()});
it('reads only the matching published day and property',async()=>{
 const state={version:1,date,generatedAt:savedAt,'data.today.property.id':property,'data.guests.date':date,'data.guests.upcomingBirthdays':brief.rows};
 fields.mockResolvedValue(new Map([['published-daily-house-brief:'+date,{state}]]));
 expect(await publishedBirthdaySource(date,property)).toEqual(brief);
 expect(await publishedBirthdaySource(date,'different')).toBeNull();
 state.date='2026-10-02';expect(await publishedBirthdaySource(date,property)).toBeNull();
});
it('rechecks a missed arrival before a new brief exists and preserves the exact prior observation during an outage',async()=>{
 const yesterday='2026-10-02',stamp='2026-10-03T05:56:00Z';
 const row={...published,checkIn:yesterday,birthDate:'1999-10-03',birthdayDate:date};
 const archive={schemaVersion:1,date:yesterday,'birthdays.upcomingBirthdays':[row],
  'birthdays.observedAtByGuest':{'g:arrival':stamp},'birthdays.evidence':{'g:arrival':'DOB_PRESENT'}};
 fields.mockResolvedValue(new Map([['canonical:'+property+':guest-dob-birthdays-'+yesterday+'-v1',{state:archive}]]));
 const previous=await publishedBirthdaySource(date,property);
 expect(await publishedBirthdaySource(date,'different')).toBeNull();
 profile.mockImplementation(async()=>Response.json({data:{guestID:'arrival'}}));
 for(const change of ['none','timestamp','reservation','checkout','withdrawal','cancellation','missing']){
  const s=setup();
  s.birthdays.observedAtByGuest={'g:arrival':change==='timestamp'?savedAt:stamp};
  s.birthdays.guests=change==='missing'?[]:[{...guest,checkIn:yesterday,reservationID:change==='reservation'?'different':row.reservationID,
   checkOut:change==='checkout'?tomorrow:row.checkOut,status:change==='cancellation'?'cancelled':'confirmed'}];
  if(change==='withdrawal')s.birthdays.evidence={'g:arrival':'DOB_ABSENT_CONFIRMED'};
  s.birthdays=await checkKnownBirthdays(date,s.horizonEnd,s.birthdays,s.roster,previous);
  const rows=bookedBirthdayRows(projectBookedBirthdays(s),date).filter(r=>r.guestID==='arrival');
  if(change==='none'){
   expect(rows).toHaveLength(1);
   expect(rows[0]).toMatchObject({phase:'LAST_CONFIRMED',stayStatus:'Arrival unconfirmed',confirmedAt:stamp,birthdayDate:date});
  }else expect(rows).toHaveLength(0);
 }
 expect(profile.mock.calls.map(([url])=>new URL(String(url)).pathname.split('/').pop())).toEqual(['getGuest','getReservation']);
 expect(archive['birthdays.upcomingBirthdays'][0].birthDate).toBe('1999-10-03');
});
it('rechecks the exact linked profile while keeping attendance separate',async()=>{
 const s=setup();
 profile.mockResolvedValueOnce(Response.json({data:{guestID:guest.guestID,birthDate:published.birthDate}}));
 s.birthdays=await checkKnownBirthdays(date,s.horizonEnd,s.birthdays,s.roster,brief);
 expect(profile).toHaveBeenCalledTimes(1);
 expect(bookedBirthdayRows(projectBookedBirthdays(s),date).map(r=>[r.stayStatus,r.phase])).toEqual([['Arriving','CURRENT'],['In house','CURRENT']]);
 expect(s.roster.guests).toHaveLength(1);
 expect(s.birthdays.quality.status).toBe('PARTIAL');
});
it('retains the original confirmation when both profile and reservation omit DOB',async()=>{
 const s=setup();
 profile.mockImplementation(async()=>Response.json({data:{guestID:'arrival'}}));
 s.birthdays=await checkKnownBirthdays(date,s.horizonEnd,s.birthdays,s.roster,brief);
 const rows=bookedBirthdayRows(projectBookedBirthdays(s),date);
 expect(rows).toHaveLength(2);
 expect(rows[0]).toMatchObject({phase:'LAST_CONFIRMED',confirmedAt:savedAt,birthdayDate:tomorrow});
 expect(rows[1].phase).toBe('CURRENT');
});
it.each([null,'1999-03-04'])('prefers a new explicit correction %s to the brief',async birthDate=>{
 const s=setup();
 profile.mockResolvedValueOnce(Response.json({data:{guestID:guest.guestID,birthDate}}));
 s.birthdays=await checkKnownBirthdays(date,s.horizonEnd,s.birthdays,s.roster,brief);
 expect(projectBookedBirthdays(s).map(g=>g.guestID)).toEqual(['local']);
});
it('does not recover other guests, other bookings, early departures, withdrawals or cancellations',async()=>{
 for(const patch of [{guestID:'other'},{reservationID:'other'},{checkOut:date},{status:'cancelled'},{status:'no_show'},{status:'checked_out'},{}]){
  const s=setup();Object.assign(s.birthdays.guests[0],patch);
  if(!Object.keys(patch).length)s.birthdays.evidence={'g:arrival':'DOB_ABSENT_CONFIRMED'};
  s.birthdays=await checkKnownBirthdays(date,s.horizonEnd,s.birthdays,s.roster,brief);
  expect(projectBookedBirthdays(s)).toHaveLength(1);
 }
 expect(profile).not.toHaveBeenCalled();
});

it('drops an old arrival birthday when the checked-in profile has since been corrected',()=>{
 const s=setup();
 s.birthdays.guests=[{...published,guestID:'local',reservationID:'r-local',birthDate:'1999-10-03'}];
 s.birthdays.evidence={'g:local':'DOB_PRESENT'};
 s.birthdays.observedAtByGuest={'g:local':savedAt};
 expect(projectBookedBirthdays(s).map(g=>g.birthdayDate)).toEqual([tomorrow]);
});
