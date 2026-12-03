import type {GuestCase} from './types';
import {automaticRoomMoveIdentity} from './commissioning-room-move';
import {automaticRoomMoveDetail,roomMoveGuestHistory} from './room-move-presentation';
import {noShowCurrentAssessment,retainedNoShowFollowUp,type NoShowCurrentContext} from './no-show-current';
import {noShowObservationDetail} from './front-desk-no-show';

export function automaticReminderWithoutGuestWork(row:GuestCase,context:NoShowCurrentContext){
 if(row.guestOwner!=='Reception'||row.severity!=='medium'||row.followUpStatus!=='NOT_REQUIRED'||row.guestOutcome!=='UNKNOWN'
  ||row.followUpDue||row.followUpNote||row.followUpHistory?.length||row.guestOutcomeAt||row.guestOutcomeBy
  ||row.operationalOutcomeNote||row.lifecycleHistory?.length||row.conduct||row.conductResolution||row.containment||row.cleaningObstruction)return false;

 if(row.category==='Room move turnover'){
  if(row.status!=='WAITING_OPS'||row.opsOwner!=='Cleaning'||!automaticRoomMoveDetail.test(row.detail))return false;
  // A recorded physical clearance can remove the original bed reference. It has no guest outcome.
  const clearance=row.roomMoveHoldClearances?.[0];
  const original=!row.blockedUnitIds?.length&&clearance?.caseId===row.id
    ?{...row,blockedUnitIds:clearance.originalBlockedUnitIds}:row;
  return Boolean(automaticRoomMoveIdentity(original));
 }

 const arrival=row.noShow;
 if(row.category!=='No-show'||row.status!=='OPEN'||row.blockedUnitIds?.length||row.opsOwner!=='Reception'
  ||row.immediateAction!=='AUTO_DETECTED · No-show'||!row.reservationID||row.id!==`FD-AUTO-NOSHOW-${row.reservationID}`
  ||arrival?.reservationID!==row.reservationID||arrival.detectionKind!=='OVERDUE_NON_ARRIVAL'
  ||typeof arrival.sourceStatus!=='string'||arrival.sourceStatus.trim().toLowerCase()!=='confirmed'||row.detail!==noShowObservationDetail(arrival))return false;
 return arrival.contactOutcome==='NOT_RECORDED'&&arrival.paymentOutcome==='NOT_RECORDED'
  &&arrival.inventoryOutcome==='NOT_RECORDED'&&arrival.reservationOutcome==='NOT_RECORDED'
  &&!arrival.contactNote&&!arrival.paymentNote&&!arrival.inventoryNote&&!arrival.resolutionNote
  &&!arrival.resolutionSubmittedAt&&!arrival.resolutionSubmittedBy&&!noShowCurrentAssessment(row,context).sourceConflict;
}

/** Hide only the original automatic departure observation, never recorded guest work. */
export function automaticDepartureReminderWithoutGuestWork(row:GuestCase){
 const identity=/^FD-AUTO-LATE-\d{4}-\d{2}-\d{2}-(.+)$/.exec(row.id);
 return row.category==='Late checkout'&&row.status==='OPEN'&&row.severity==='medium'
  &&row.guestOwner==='Reception'&&row.opsOwner==='Reception'&&Boolean(row.reservationID)
  &&Boolean(identity?.[1].startsWith(`${row.reservationID}:`))
  &&row.immediateAction==='AUTO_DETECTED · Late checkout'
  &&row.detail==='Cloudbeds shows the scheduled departure still checked in after the effective checkout time. Confirm extension/override truth, contact the guest, and protect physical turnover before release.'
  &&row.followUpStatus==='NOT_REQUIRED'&&row.guestOutcome==='UNKNOWN'
  &&!row.followUpDue&&!row.followUpNote&&!row.followUpHistory?.length&&!row.guestOutcomeAt&&!row.guestOutcomeBy
  &&!row.operationalHandoff&&!row.operationalOutcomeNote&&!row.operationalOutcomeAt&&!row.operationalOutcomeBy
  &&(!row.operationalOutcome||row.operationalOutcome==='UNCONFIRMED')
  &&!row.lifecycleVersion&&!row.lifecycleHistory?.length&&!row.containment&&!row.blockedUnitIds?.length
  &&!row.conduct&&!row.conductResolution&&!row.noShow&&!row.cleaningObstruction;
}

/** Front Desk guest follow-ups only. Bed/arrival workflows use the original records. */
export function frontDeskGuestFollowUp(row:GuestCase,context:NoShowCurrentContext){
 return row.status!=='RESOLVED'&&!row.cleaningObstruction&&!roomMoveGuestHistory(row)
  &&!retainedNoShowFollowUp(row,context)&&!automaticReminderWithoutGuestWork(row,context)&&!automaticDepartureReminderWithoutGuestWork(row);
}
