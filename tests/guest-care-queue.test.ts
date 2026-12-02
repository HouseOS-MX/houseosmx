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

it('classifies only untouched recorded moves as history while retaining actual linked execution and guest promises',()=>{
 const move:any={id:'FD-AUTO-MOVE-R1-100-1-2026-12-01',reservationID:'R1',category:'Room move turnover',immediateAction:'AUTO_DETECTED · Room move turnover',guest:'Synthetic guest',time:'2026-12-01T19:00:00Z',severity:'medium',detail:'Cloudbeds assignment moved from Room 02 Bed 1 to Room 04 Bed 2. The vacated physical unit is no longer VERIFIED READY and remains blocked until Cleaning completes the published turnover/re-verification outcome.',guestOwner:'Reception',opsOwner:'Cleaning',status:'OPEN',roomId:'room-2',location:'Room 02 · Bed 1',blockedUnitIds:['100-1'],followUpStatus:'NOT_REQUIRED',guestOutcome:'UNKNOWN'};
 const before=JSON.stringify(move);expect(guestCareQueueTreatment(move).treatment).toBe('ROOM_MOVE_HISTORY');expect(guestCareQueueTreatment(move,[{status:'OPEN',evidenceIds:[]} as any]).treatment).toBe('ROOM_MOVE_HISTORY');
 for(const linked of [{status:'IN_PROGRESS',evidenceIds:[]},{status:'OPEN',assignedPersonId:'actual-person',evidenceIds:[]},{status:'OPEN',evidenceIds:['actual-evidence']},{status:'OPEN',evidenceIds:[],relatedRequirementIds:['actual-promise']}])expect(guestCareQueueTreatment(move,[linked as any]).treatment).toBe('ACTIVE');
 for(const patch of [{followUpStatus:'DUE',followUpNote:'Real guest promise'},{status:'WAITING_OPS'},{containment:true},{category:'Complaint'},{detail:'Guest reported a problem during the move'}])expect(guestCareQueueTreatment({...move,...patch}).treatment).toBe('ACTIVE');expect(JSON.stringify(move)).toBe(before);
});
