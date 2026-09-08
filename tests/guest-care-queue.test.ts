import {expect,it} from 'vitest';
import type {GuestCase} from '@/domain/types';
import {guestCareQueueTreatment} from '@/domain/guest-care-queue';
const row={id:'SYNTHETIC-QUEUE',time:'03:27 AM',guest:'SYNTHETIC TEST',category:'Service',severity:'low',detail:'Synthetic only',guestOwner:'Reception',opsOwner:'Reception',status:'RESOLVED'} as GuestCase;
it('resolved and ambiguous history goes to visible review, never inferred clearance',()=>{
 const before=JSON.stringify(row);expect(guestCareQueueTreatment(row).treatment).toBe('NEEDS_OBLIGATION_REVIEW');expect(JSON.stringify(row)).toBe(before);
 expect(guestCareQueueTreatment({...row,guestOutcome:'RECOVERED',operationalOutcome:'RESTORED'}).treatment).toBe('NEEDS_OBLIGATION_REVIEW');
});
it.each(['OPEN','RECOVERY_IN_PROGRESS','WAITING_OPS','FOLLOW_UP_PENDING'] as const)('retains open %s work',status=>expect(guestCareQueueTreatment({...row,status}).treatment).toBe('ACTIVE'));
it.each([{containment:true},{blockedUnitIds:['SYNTHETIC-ROOM']},{guestOutcome:'NOT_RECOVERED'},{followUpStatus:'DUE'},{noShow:{paymentOutcome:'APPROVED_CHARGE_FAILED'}},{noShow:{inventoryOutcome:'HELD'}}])('preserves independently recorded current obligation %j',patch=>expect(guestCareQueueTreatment({...row,...patch} as GuestCase).treatment).toBe('ACTIVE'));
