import {beforeEach,expect,it,vi} from 'vitest';
import type {CloudbedsDobSnapshot} from '@/server/cloudbeds-dob-snapshot';
const {read}=vi.hoisted(()=>({read:vi.fn()}));
vi.mock('@/server/house-store',()=>({readSharedDocumentFields:read}));
import {readBirthdayDeskVerification} from '@/server/birthday-desk-verification';
const day='2026-12-05',name='Example Guest',field='data.guests.upcomingBirthdays';
const prior={guestName:name,reservationID:'old-stay',guestID:'old-profile',birthDate:'1999-12-05',birthdayDate:day,birthdayToday:true,checkOut:day};
const current={guestName:name,reservationID:'new-stay',guestID:'new-profile',birthDate:null,checkIn:day,checkOut:'2026-12-06',status:'checked_in'};
const snapshot=(change={})=>({date:day,roster:{guests:[{...current,...change}]}} as unknown as CloudbedsDobSnapshot);
beforeEach(()=>{read.mockReset().mockResolvedValue({state:{date:day,[field]:[prior]}})});
it('returns only the earlier name for desk verification',async()=>{
 expect(await readBirthdayDeskVerification(snapshot())).toEqual([name]);
 expect(read).toHaveBeenCalledWith('published-daily-house-brief:'+day,['date',field]);
});
it.each([{guestID:prior.guestID},{reservationID:prior.reservationID},{status:'checked_out'},{birthDate:'1999-01-03'},{guestName:'Different Guest'},{checkIn:'2026-12-04'}])('requires an unresolved same-day profile transition %o',async change=>{
 expect(await readBirthdayDeskVerification(snapshot(change))).toEqual([]);
});
it('marks a failed Brief read unavailable',async()=>{read.mockRejectedValue(Error());expect(await readBirthdayDeskVerification(snapshot())).toBeNull()});
it('never carries an old Brief into the next date',async()=>{read.mockResolvedValue({state:{date:'2026-12-04',[field]:[prior]}});expect(await readBirthdayDeskVerification(snapshot())).toBeNull()});
