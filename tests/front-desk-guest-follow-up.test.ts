import {HOLD_CLEARANCE_MEANING} from '@/domain/room-move-hold-clearance';
import {expect,it} from 'vitest';
import type {GuestCase} from '@/domain/types';
import {frontDeskGuestFollowUp} from '@/domain/front-desk-guest-follow-up';
import {newNoShowCaseControl,noShowObservationDetail} from '@/domain/front-desk-no-show';

const ctx={operatingDate:'2026-12-02',at:'2026-12-02T18:00:00Z',sourceEstablished:true};
const move:GuestCase={
 id:'FD-AUTO-MOVE-ABCD-123-56-2026-09-07',reservationID:'ABCD',immediateAction:'AUTO_DETECTED · Room move turnover',
 category:'Room move turnover',detail:'Cloudbeds assignment moved from 21 - bed 3 to 21 - bed 6. The vacated physical unit is no longer VERIFIED READY and remains blocked until Cleaning completes the published turnover/re-verification outcome.',
 status:'WAITING_OPS',guest:'Synthetic guest',time:'2026-09-07T10:00:00Z',severity:'medium',guestOwner:'Reception',opsOwner:'Cleaning',roomId:'room-21',followUpStatus:'NOT_REQUIRED',guestOutcome:'UNKNOWN',operationalOutcome:'UNCONFIRMED',blockedUnitIds:['123-56']
};
const observation=newNoShowCaseControl({reservationID:'BOOKING',guestName:'Synthetic arrival',detectionKind:'OVERDUE_NON_ARRIVAL',path:'MULTI_NIGHT',nights:5,checkIn:'2026-12-01',checkOut:'2026-12-06',sourceStatus:'confirmed',operatingDate:'2026-12-02',observedAt:'2026-12-02T17:00:00Z'});
const arrival:GuestCase={...move,id:'FD-AUTO-NOSHOW-BOOKING',reservationID:'BOOKING',category:'No-show',detail:noShowObservationDetail(observation),status:'OPEN',immediateAction:'AUTO_DETECTED · No-show',opsOwner:'Reception',blockedUnitIds:[],noShow:observation};
it('omits only the Reception reminder and preserves the same saved records',()=>{
 const cleared:GuestCase={...move,blockedUnitIds:[],roomMoveHoldClearances:[{caseId:move.id,originalBlockedUnitIds:['123-56'],operationId:'OP',auditId:'AUDIT',requestFingerprint:'receipt',propertyId:'8335835769864192',unitId:'123-56',sourceDate:'2026-09-07',originalCaseFingerprint:'record',recordedAt:'2026-09-08T15:00:00Z',actorId:'staff',actorName:'Test staff',note:'Checked bed',ownerPhysicallyConfirmed:true,sourceAt:'2026-09-07T10:00:00Z',sourceRevision:1,meaning:HOLD_CLEARANCE_MEANING}]};
 for(const row of [move,cleared,arrival]){
  const before=JSON.stringify(row);
  expect(frontDeskGuestFollowUp(row,ctx)).toBe(false);expect(JSON.stringify(row)).toBe(before);
 }
});
it.each([move,arrival])('retains a guest promise, active recovery, changed narrative, or safety case',row=>{
 for(const patch of [{followUpNote:'Guest asked for a callback'},{followUpStatus:'DUE'},{guestOutcome:'NOT_RECOVERED'},{category:'Complaint'},{status:'RECOVERY_IN_PROGRESS'},{severity:'high'},{detail:'Guest needs help with their booking.'},{operationalOutcomeNote:'Guest requested contact.'},{containment:true}] as Partial<GuestCase>[]){
  expect(frontDeskGuestFollowUp({...row,...patch},ctx)).toBe(true);
 }
});
it.each([{detectionKind:'EXPLICIT_NO_SHOW'},{contactOutcome:'ATTEMPTED_NO_RESPONSE'},{sourceStatus:'no_show',detectionKind:'EXPLICIT_NO_SHOW',checkIn:'2026-12-02'},{paymentOutcome:'APPROVED_CHARGE_FAILED'},{inventoryOutcome:'HELD'},{resolutionNote:'Review evidence'}] as Partial<typeof observation>[])('keeps a reported no-show and recorded consequence work visible: %j',patch=>{
 expect(frontDeskGuestFollowUp({...arrival,noShow:{...observation,...patch}},ctx)).toBe(true);
});
it('keeps conflicting PMS evidence and unidentified legacy rows visible',()=>{
 const source={fresh:true,serviceDate:'2026-12-02',asOf:'2026-12-02T18:00:00Z',propertyId:'P',stays:[{reservationID:'BOOKING',status:'no_show',checkIn:observation.checkIn,checkOut:observation.checkOut}]};
 expect(frontDeskGuestFollowUp(arrival,{...ctx,source})).toBe(true);
 expect(frontDeskGuestFollowUp({...move,blockedUnitIds:[],roomMoveHoldClearances:undefined},ctx)).toBe(true);
 expect(frontDeskGuestFollowUp({...arrival,id:'manual'},ctx)).toBe(true);
});
