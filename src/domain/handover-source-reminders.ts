import {HANDOVER_PROPERTY} from './handover-context';
import type {Requirement} from './requirement';
import type {RequirementCurrentContext} from './requirement-current-demand';
import {isHousekeepingAlertPaused} from './housekeeping-alerts';
import {requirementKey} from './requirement';
import {frontDeskGuestFollowUp} from './front-desk-guest-follow-up';
import {commissioningRoomMoveHistory} from './commissioning-room-move';

const routinePolicyKeys=new Set(['source','standardId','standardVersion','standardTitle','checklistId','assignmentCapability','automaticAssignment','evidencePolicy','verificationPolicy','independentVerification','deadlinePolicy','escalationPolicy','creationIssue','deadlineIssue']);

/** Routine work stays in Cleaning and the physical-bed controls. It becomes
 * handoff work immediately when a person, recorded action, link or exception
 * is present. This never changes the Requirement or its safety authority. */
export function routineHousekeepingHandoverReminder(row:Requirement,context:RequirementCurrentContext,acknowledged:boolean|undefined){
 const policy=row.policy;
 const turnover=policy.standardId==='std-cloudbeds-turnover'&&policy.standardVersion===1&&policy.checklistId==='cl-cloudbeds-turnover'
  &&/^turnover-(\d{4}-\d{2}-\d{2})-([^:]+)$/.exec(row.sourceRef);
 const stayover=policy.standardId==='std-stayover-clean'&&policy.standardVersion===2&&policy.checklistId==='cl-stayover-clean-v2'
  &&/^stayover:[^:]+:[^:]+:(\d{4}-\d{2}-\d{2})$/.exec(row.sourceRef);
 const match=turnover||stayover,day=match?new Date(match[1]+'T12:00:00Z'):null;
 const unitId=turnover?turnover[2]:stayover?row.sourceRef.split(':')[2]:null;
 if(!isHousekeepingAlertPaused(row)||!match||!day||!Number.isFinite(day.getTime())||day.toISOString().slice(0,10)!==match[1]
  ||match[1]!==context.operatingDate||row.propertyId!==HANDOVER_PROPERTY||row.source!=='CLOUDBEDS'||row.ownerFunction!=='Cleaning'
  ||row.subjectType!=='ROOM'||!row.roomId||row.subjectId!==(turnover?row.roomId:unitId)||row.status!=='OPEN'
  ||!['NORMAL','HIGH'].includes(row.priority)||row.currentDemand?.physicalExecutionBlocked||row.currentDemand&&row.currentDemand.storedStatus!=='OPEN'
  ||policy.source!=='PUBLISHED_STANDARD'||policy.automaticAssignment!==false||policy.verificationPolicy!=='INDEPENDENT'||policy.independentVerification!==true
  ||policy.deadlinePolicy!==(turnover?'SOURCE':'FIXED_OFFSET')||policy.assignmentCapability||policy.guestOperationalHandoff
  ||Object.keys(policy).some(key=>!routinePolicyKeys.has(key))
  ||policy.evidencePolicy?.length!==1||policy.evidencePolicy[0]!=='INSPECTION'||policy.creationIssue||policy.deadlineIssue
  ||policy.escalationPolicy?.length!==1||policy.escalationPolicy[0].level!=='ATTENTION'||policy.escalationPolicy[0].afterMinutes!==0
  ||policy.escalationPolicy[0].notify?.length!==1||policy.escalationPolicy[0].notify[0]!=='Cleaning')return false;
 if(turnover&&!row.observation.startsWith('TURNOVER · '))return false;
 if(stayover&&(!row.observation.startsWith('STAYOVER CONDITION · ')
  ||/ · (?:DND|SERVICE REFUSED|ROOM BLOCKED)(?: · |$)/.test(row.observation)||row.observation.includes(' · source condition unknown')))return false;
 if(row.key!==requirementKey({...row,standardId:policy.standardId,standardVersion:policy.standardVersion})
  ||acknowledged!==false||!context.controls||typeof context.controls!=='object'||Array.isArray(context.controls)||!Array.isArray(context.tasks)
  ||!Array.isArray(context.guestCases)||!context.rooms||typeof context.rooms!=='object'||Array.isArray(context.rooms)
  ||!(context.recordedWorkSourceRefs instanceof Set)||context.recordedWorkSourceRefs.has(row.sourceRef)
  ||Object.prototype.hasOwnProperty.call(context.controls,row.id)||row.assignedPersonId||row.evidenceIds?.length!==0
  ||row.verification||row.satisfiedAt||row.guestCaseId||row.eventId||row.maintenanceId||row.relatedRequirementIds?.length)return false;
 if(['BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK'].includes(context.rooms[row.roomId])||context.source?.currentTurnovers?.[row.sourceRef]?.blocked)return false;
 const physical=unitId&&context.source?.physicalUnits?.[unitId];
 if(physical&&(physical.mappingConfidence==='UNMAPPED'||physical.houseRoomId!==row.roomId))return false;
 const guestContext={operatingDate:context.operatingDate,source:context.noShowSource,at:context.at};
 if(context.guestCases.some(item=>{
  if(!item||typeof item!=='object')return true;
  if(item.status==='RESOLVED')return false;
  const exactBlock=item.blockedUnitIds?.includes(row.subjectId)||item.blockedUnitIds?.includes(unitId||'');
  if(!exactBlock&&item.roomId!==row.roomId)return false;
  // An exact physical block stays protective even when its automatic guest
  // reminder is not separate handoff work. A room match alone cannot spread
  // that reminder to every unrelated Cleaning bed in the dorm.
  const noShow=item.noShow;
  const noShowRecorded=noShow&&(
   [noShow.contactNote,noShow.paymentNote,noShow.inventoryNote,noShow.resolutionNote,noShow.resolutionSubmittedAt,noShow.resolutionSubmittedBy].some(Boolean)
   ||[noShow.contactOutcome,noShow.paymentOutcome,noShow.inventoryOutcome,noShow.reservationOutcome].some(value=>value&&value!=='NOT_RECORDED')
  );
  const recorded=Boolean(item.cleaningObstruction||item.operationalHandoff||item.caseClosure
   ||Object.keys(item.humanAttribution||{}).length||item.lifecycleVersion||item.lifecycleHistory?.length
   ||item.followUpHistory?.length||item.followUpNote||item.followUpDue||item.operationalOutcomeNote
   ||item.operationalOutcomeAt||item.guestOutcomeAt||item.guestOutcomeBy||item.operationalOutcomeBy||noShowRecorded);
  // Reuse the existing audited history exclusion only while no later work is
  // recorded. Original OPEN/block fields stay stored; this is never Ready proof.
  if(!recorded&&commissioningRoomMoveHistory(item))return false;
  if(exactBlock)return true;
  return recorded||frontDeskGuestFollowUp(item,guestContext);
 }))return false;
 return !context.tasks.some(task=>!task||typeof task!=='object'||task.requirementId===row.id||task.sourceRef===row.id||task.sourceRef===row.sourceRef||task.id?.startsWith(`requirement:${row.id}:`));
}

/** Handover presentation only. These diagnostics remain in their canonical
 * Requirements and physical-unit views, including all bed-release guards. */
export function sourceOnlyHandoverReminder(row:Requirement,context:RequirementCurrentContext,acknowledged:boolean|undefined){
 const match=/^(?:departure|occupancy)-reconcile-(\d{4}-\d{2}-\d{2})-.+$/.exec(row.sourceRef);
 const day=match?new Date(match[1]+'T12:00:00Z'):null;
 const issue=row.policy.deadlineIssue;
 // The source producer uses these fixed relative labels for diagnostics; they
 // are not a recorded staff deadline. Do not repair or renew the stored issue.
 const sourceLabelIssue=issue?.code==='AMBIGUOUS_HISTORICAL_DEADLINE'&&issue.status==='UNRESOLVED'
  &&issue.sourceRef===row.sourceRef&&['Resolve now','Reconcile now'].includes(issue.rawDeadline);
 if(!match||!day||!Number.isFinite(day.getTime())||day.toISOString().slice(0,10)!==match[1]
  ||row.propertyId!==HANDOVER_PROPERTY||row.source!=='CLOUDBEDS'||!['ROOM','RESERVATION'].includes(row.subjectType)
  ||row.ownerFunction!=='Front Desk'||row.status!=='OPEN'||row.priority==='CRITICAL'
  ||row.policy.source!=='SOURCE_TRUTH'||row.policy.deadlinePolicy!=='SOURCE'||row.policy.verificationPolicy!=='HOUSE_OS_VERIFICATION'
  ||row.policy.independentVerification!==false||row.policy.evidencePolicy?.length!==0||row.policy.escalationPolicy?.length!==0
  ||row.policy.standardId||row.policy.checklistId||row.policy.creationIssue||issue&&!sourceLabelIssue)return false;
 // Missing work evidence cannot establish an unattended reminder. An own keyed
 // lifecycle entry remains protective even when its contents are malformed.
 if(acknowledged!==false||!context.controls||typeof context.controls!=='object'||Array.isArray(context.controls)||!Array.isArray(context.tasks)
  ||Object.prototype.hasOwnProperty.call(context.controls,row.id)||row.assignedPersonId||row.evidenceIds?.length!==0
  ||row.verification||row.satisfiedAt||row.guestCaseId||row.eventId||row.maintenanceId||row.relatedRequirementIds?.length)return false;
 return !context.tasks.some(task=>task.requirementId===row.id||task.sourceRef===row.id||task.sourceRef===row.sourceRef||task.id?.startsWith(`requirement:${row.id}:`));
}
