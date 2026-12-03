import {HANDOVER_PROPERTY} from './handover-context';
import type {Requirement} from './requirement';
import type {RequirementCurrentContext} from './requirement-current-demand';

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
